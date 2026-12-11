-- Grid thumbnails and reusable signed addresses (11 Dec 2026), to cut Storage egress.
-- The boards, feeds and covers loaded each picture's full-size original through a signed address made fresh on every
-- call, so neither the browser nor the CDN could cache it (about 350 MB a day). Now each picture gets a small WebP
-- copy (attachments.thumbnail_path, `thumbs/<storage_path>.webp`, cached for a year) that the grids show, the note view
-- keeps the original, and hopper-api reuses a signed address for days instead of signing it again on every call.
-- Thumbnails are made by the hopper-thumb edge function with the Vercel app's /api/shrink (sharp); no model sees them.

-- Signed addresses hopper-api has handed out, so the same picture keeps the same address (and stays in the browser's
-- cache) until it nears expiry. Only the edge functions read this table.
create table if not exists hopper.signed_urls (
  path text primary key,
  url text not null,
  expires_at timestamptz not null
);
alter table hopper.signed_urls enable row level security;

-- Pictures a thumbnail couldn't be made for. A passing fault (a timeout) counts one try, a picture that can't be read
-- counts three; at three the sweep stops asking, so no picture is fetched every run for ever (the 11 Dec design sweep
-- fetched one 5.8 MB picture 66 times a day this way).
create table if not exists hopper.thumb_failures (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  error text, tries int not null default 1, failed_at timestamptz not null default now()
);
alter table hopper.thumb_failures enable row level security;

-- Pictures still waiting for a thumbnail, newest first, with the original's size in bytes.
create or replace function hopper.thumbs_waiting(p_limit int)
returns table (attachment_id uuid, storage_path text, mime text, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select a.id, a.storage_path, a.mime, (o.metadata->>'size')::bigint
  from hopper.attachments a
  join storage.objects o on o.bucket_id = 'hopper-images' and o.name = a.storage_path
  where a.storage_path is not null and a.thumbnail_path is null
    and coalesce(a.mime, 'image/jpeg') in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
    and not exists (select 1 from hopper.thumb_failures f where f.attachment_id = a.id and f.tries >= 3)
  order by o.created_at desc
  limit p_limit
$$;

-- Thumbnails no attachment points at any more (the note was erased, or the picture replaced).
create or replace function hopper.thumbs_orphaned(p_limit int)
returns table (name text)
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'hopper-images' and o.name like 'thumbs/%'
    and not exists (select 1 from hopper.attachments a where a.thumbnail_path = o.name)
    and o.created_at < now() - interval '10 minutes'
  limit p_limit
$$;

-- The sweep: when auto_thumbs is on and pictures wait (or old thumbnails need clearing), ask hopper-thumb for the next few.
create or replace function hopper.thumb_sweep()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value from hopper.settings where key = 'auto_thumbs'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.thumbs_waiting(1)) and not exists (select 1 from hopper.thumbs_orphaned(1)) then return null; end if;
  return hopper.call_fn('hopper-thumb', jsonb_build_object('next', 12), 150000);
end $$;

-- Width of a grid thumbnail in pixels. Grid columns are 320 to 400 CSS px wide, and most screens are 2x or 3x.
insert into hopper.settings (key, value) values ('thumb_width', '640') on conflict (key) do nothing;
insert into hopper.settings (key, value) values ('auto_thumbs', 'on') on conflict (key) do nothing;

-- Locking a note forgets the signed addresses of its pictures, so hopper-api signs afresh if they're shown again.
create or replace function hopper.forget_signed_on_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_locked and not coalesce(old.is_locked, false) then
    delete from hopper.signed_urls s using hopper.attachments a
    where a.note_id = new.id and s.path in (a.storage_path, a.thumbnail_path, a.video_path);
  end if;
  return new;
end $$;
drop trigger if exists notes_forget_signed_on_lock on hopper.notes;
create trigger notes_forget_signed_on_lock after update of is_locked on hopper.notes
  for each row execute function hopper.forget_signed_on_lock();

-- Every 2 minutes on the even minute (hopper-look runs on the odd ones): 12 pictures a run, so the ~1,350 waiting on
-- 11 Dec take about four hours; after that a new picture gets its thumbnail within two minutes.
select cron.unschedule('hopper-thumb-sweep') where exists (select 1 from cron.job where jobname = 'hopper-thumb-sweep');
select cron.schedule('hopper-thumb-sweep', '0-58/2 * * * *', 'select hopper.thumb_sweep()');
