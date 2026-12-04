-- Video motion reads (4 Dec 2026): Hopper reads the motion design in saved videos (X clips kept in Storage at
-- attachments.video_path). hopper-motion sends the clip to the Vercel app's /api/frames, which measures the motion
-- curve with ffmpeg (segments with timing, ease shape, place and drift, and cuts; no model) and lays out frame
-- sheets; the sheets go in Storage beside the clip and Claude Sonnet reads them, through notes_for_ai, into moves
-- (what moves, how, how long, easing, stagger, trigger), techniques and how to borrow them.
-- attachments.video_motion: { v, measured, sheets: [{ path, kind, segment, times_ms }], read, model, usage, read_at }.

-- 1. The read.
alter table hopper.attachments add column if not exists video_motion jsonb;

-- 2. Locking a note drops the motion read (the sheets stay with the clip, like the clip itself).
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.attachments set text_in_image = null, text_read = null where note_id = new.id and text_read is not null;
    update hopper.attachments set video_motion = video_motion - 'read' - 'model' - 'usage' - 'read_at'
      where note_id = new.id and video_motion ? 'read';
    update hopper.notes set book_read = null where id = new.id and book_read is not null;
    delete from hopper.note_works where note_id = new.id and added_by = 'reader' and not confirmed;
  end if;
  return new;
end
$$;

-- 3. Videos waiting: a clip on a cleared (tagged), unlocked note with no motion read yet. Newest first.
create or replace function hopper.motion_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select a.id from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
  where n.tagged_at is not null and a.video_path is not null and not (coalesce(a.video_motion, '{}'::jsonb) ? 'read')
    and coalesce((a.video_motion->>'failed')::int, 0) < 3
  order by n.created_at desc, a.id
$$;

-- 4. Switch: settings.auto_motion ('on' or 'off'), off until the first read has been checked. Every ten minutes,
--    two clips a run.
insert into hopper.settings (key, value) values ('auto_motion', 'off') on conflict (key) do nothing;

create or replace function hopper.motion_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_motion'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.motion_waiting()) then return null; end if;
  return hopper.call_fn('hopper-motion', jsonb_build_object('next', 2, 'write', true), 150000);
end $function$;
revoke all on function hopper.motion_sweep() from public, anon, authenticated;
revoke all on function hopper.motion_waiting() from public, anon, authenticated;

select cron.unschedule('hopper-motion-sweep') where exists (select 1 from cron.job where jobname = 'hopper-motion-sweep');
select cron.schedule('hopper-motion-sweep', '3,13,23,33,43,53 * * * *', 'select hopper.motion_sweep()');
