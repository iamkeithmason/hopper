-- Search by looks (8 Dec 2026): one CLIP vector per picture, made by the Vercel app's /api/embed through the
-- hopper-look edge function. Words and pictures share CLIP's space, so search text finds pictures by what they show.
-- Vectors are made only for pictures on unlocked notes (read through notes_for_ai); locking a note deletes them.
create table if not exists hopper.look_vectors (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  model text not null,
  embedding extensions.vector(512) not null,
  made_at timestamptz not null default now()
);
create index if not exists look_vectors_note on hopper.look_vectors (note_id);
create index if not exists look_vectors_hnsw on hopper.look_vectors using hnsw (embedding extensions.vector_ip_ops);
alter table hopper.look_vectors enable row level security;
-- Pictures the model couldn't read (an odd format, a fetch error), so the sweep doesn't retry them forever.
create table if not exists hopper.look_failures (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  error text, failed_at timestamptz not null default now()
);
alter table hopper.look_failures enable row level security;

-- Pictures still waiting for a look vector: own pictures, page figures and desktop first screens.
create or replace function hopper.looks_waiting(p_limit int)
returns table (attachment_id uuid, note_id uuid, storage_path text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.note_id, a.storage_path
  from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
  where a.storage_path is not null and n.tagged_at is not null
    and (a.image_role is null or a.image_role in ('figure', 'first-screen-1440'))
    and coalesce(a.mime, 'image/jpeg') in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
    and not exists (select 1 from hopper.look_vectors v where v.attachment_id = a.id)
    and not exists (select 1 from hopper.look_failures f where f.attachment_id = a.id)
  order by n.created_at desc, a.id
  limit p_limit
$$;

-- The sweep: when auto_look is on and pictures wait, ask hopper-look for the next few.
create or replace function hopper.look_sweep()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value from hopper.settings where key = 'auto_look'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.looks_waiting(1)) then return null; end if;
  return hopper.call_fn('hopper-look', jsonb_build_object('next', 8), 150000);
end $$;

insert into hopper.settings (key, value) values ('auto_look', 'off') on conflict (key) do nothing;

-- Locking a note, by Keith or by the safety check, deletes its look vectors at once, whichever path locks it.
create or replace function hopper.drop_looks_on_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_locked and not coalesce(old.is_locked, false) then
    delete from hopper.look_vectors where note_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists notes_drop_looks_on_lock on hopper.notes;
create trigger notes_drop_looks_on_lock after update of is_locked on hopper.notes
  for each row execute function hopper.drop_looks_on_lock();

-- Turn it on: the sweep reads 8 pictures every 2 minutes (about 240 an hour, ~1,100 waiting on 8 Dec). No model cost:
-- CLIP runs in the Vercel app. Once caught up it only finds new pictures, so it can stay on.
update hopper.settings set value = 'on' where key = 'auto_look';
select cron.schedule('hopper-look-sweep', '1-59/2 * * * *', 'select hopper.look_sweep()');
