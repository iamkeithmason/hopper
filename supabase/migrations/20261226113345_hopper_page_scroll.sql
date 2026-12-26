-- Scroll recordings of captured pages (HOP-122): hopper-scroll has the Vercel app film each saved page once and keeps the
-- clip at scrolls/<link id>.mp4 in hopper-images.
-- note_links.page_scroll = { v, path, at, seconds, height, reached, complete, track, every, bytes }: track is how far down
-- the page the clip is, in px at 1440 wide, every `every` seconds; or { failed, error } while recording keeps failing.
alter table hopper.note_links add column if not exists page_scroll jsonb;

-- Pages waiting: a photographed page on an unlocked note, not recorded yet. Three failures end the wait. No model sees any of
-- this, and a page's address is all that leaves Hopper, as when it was photographed.
create or replace function hopper.scrolls_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.id from hopper.note_links l join hopper.notes n on n.id = l.note_id
  where not n.is_locked and not n.archived and n.deleted_at is null
    and l.page_scroll->>'path' is null and coalesce((l.page_scroll->>'failed')::int, 0) < 3
    and exists (select 1 from hopper.attachments a where a.note_id = l.note_id and a.source_page_url = l.url and a.image_role = 'full-page' and a.storage_path is not null)
  order by coalesce((l.page_scroll->>'failed')::int, 0), n.created_at desc, l.id
$$;

-- Clips whose page has gone from Hopper.
create or replace function hopper.scrolls_orphaned()
returns table (name text) language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'hopper-images' and o.name like 'scrolls/%' and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from hopper.note_links l where l.page_scroll->>'path' = o.name)
$$;

create or replace function hopper.scroll_sweep()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value from hopper.settings where key = 'auto_scrolls'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.scrolls_waiting()) and not exists (select 1 from hopper.scrolls_orphaned()) then return null; end if;
  return hopper.call_fn('hopper-scroll', jsonb_build_object('next', 1), 150000);
end $$;
revoke all on function hopper.scrolls_waiting(), hopper.scrolls_orphaned(), hopper.scroll_sweep() from public, anon, authenticated;

-- Off until the first clips have been looked over. Then twelve pages a night, one every ten minutes from 1 to 3 AM UTC, so a
-- backlog can't use up the month's free Vercel processing, which page captures share.
insert into hopper.settings (key, value) values ('auto_scrolls', 'off') on conflict (key) do nothing;
select cron.unschedule('hopper-scroll-sweep') where exists (select 1 from cron.job where jobname = 'hopper-scroll-sweep');
select cron.schedule('hopper-scroll-sweep', '7-57/10 1-2 * * *', 'select hopper.scroll_sweep()');
