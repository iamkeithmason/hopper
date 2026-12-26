-- The Library's Pages shelf (HOP-122): each captured page's sections, named by hopper-sections from its stored picture.
-- note_links.page_sections = { v, model, read_at, height, parts, unusable, sections: [{ kind, name, top, bottom, dark,
-- leftover }], usage }, positions in px down the page at 1440 wide; or { failed, error } while a read keeps failing.
alter table hopper.note_links add column if not exists page_sections jsonb;

-- Pages waiting: a whole-page picture with its grid thumbnail, on an unlocked note the tagger has cleared, not read yet or
-- photographed again since. Three failures end the wait.
create or replace function hopper.sections_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id
  from hopper.note_links l
  join hopper.notes_for_ai n on n.id = l.note_id
  join hopper.attachments a on a.note_id = l.note_id and a.source_page_url = l.url and a.image_role = 'full-page'
  left join storage.objects o on o.bucket_id = 'hopper-images' and o.name = a.storage_path
  where n.tagged_at is not null and coalesce((l.page_sections->>'failed')::int, 0) < 3
  group by l.id, l.page_sections, n.created_at
  having bool_and(coalesce(a.thumbnail_path like 'thumbs/%', false))
    and (l.page_sections->'sections' is null or max(o.updated_at) > (l.page_sections->>'read_at')::timestamptz)
  order by n.created_at desc, l.id
$$;

create or replace function hopper.sections_sweep()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value from hopper.settings where key = 'auto_sections'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.sections_waiting()) then return null; end if;
  return hopper.call_fn('hopper-sections', jsonb_build_object('next', 2, 'write', true), 150000);
end $$;
revoke all on function hopper.sections_waiting(), hopper.sections_sweep() from public, anon, authenticated;

-- Locking a note drops what the model wrote about its pages.
create or replace function hopper.clear_sections_on_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_locked and not coalesce(old.is_locked, false) then
    update hopper.note_links set page_sections = null where note_id = new.id and page_sections is not null;
  end if;
  return new;
end $$;
drop trigger if exists notes_clear_sections_on_lock on hopper.notes;
create trigger notes_clear_sections_on_lock after update of is_locked on hopper.notes
  for each row execute function hopper.clear_sections_on_lock();

-- Off until the first pages have been looked over; then a new capture is read within five minutes (about a penny).
insert into hopper.settings (key, value) values ('auto_sections', 'off') on conflict (key) do nothing;
select cron.unschedule('hopper-sections-sweep') where exists (select 1 from cron.job where jobname = 'hopper-sections-sweep');
select cron.schedule('hopper-sections-sweep', '3-58/5 * * * *', 'select hopper.sections_sweep()');
