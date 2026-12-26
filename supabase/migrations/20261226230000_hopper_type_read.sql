-- HOP-118 (26 Dec 2026): follow-on actions, and the first of them, typeface identification (hopper-type).
-- hopper.follow_ons says what a picture gets once its design read is in, by its kind. gate true means a cheap look first:
-- is the lettering part of the design? So a wallpaper with a quote is checked and a painting with a watermark is not.

-- 1. The rules, and where the result is kept: { v, read_at, why, lettering, faces, usage, cost_usd } or { failed, error }.
create table if not exists hopper.follow_ons (
  kind text not null,
  action text not null check (action in ('typeface')),
  gate boolean not null default false,
  primary key (kind, action)
);
alter table hopper.follow_ons enable row level security;
revoke all on hopper.follow_ons from public, anon, authenticated;
insert into hopper.follow_ons (kind, action, gate) values
  ('typography', 'typeface', false), ('logo', 'typeface', false), ('poster', 'typeface', false),
  ('brand-identity', 'typeface', false), ('packaging', 'typeface', false),
  ('editorial', 'typeface', true), ('illustration', 'typeface', true), ('photography', 'typeface', true)
on conflict do nothing;

alter table hopper.attachments add column if not exists type_read jsonb;

-- 2. Locking a note drops the result, as it drops every other AI read.
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.attachments set text_in_image = null, text_read = null where note_id = new.id and text_read is not null;
    update hopper.attachments set type_read = null where note_id = new.id and type_read is not null;
    update hopper.attachments set video_motion = video_motion - 'read' - 'model' - 'usage' - 'read_at'
      where note_id = new.id and video_motion ? 'read';
    update hopper.notes set book_read = null where id = new.id and book_read is not null;
    update hopper.notes set book_list = null where id = new.id and book_list is not null;
    update hopper.works set blurb = null
      where blurb is not null and id in (select work_id from hopper.note_works where note_id = new.id);
    delete from hopper.note_works where note_id = new.id and added_by in ('reader', 'list') and not confirmed;
  end if;
  return new;
end
$$;

-- 3. Pictures waiting: saved on their own, read as a design reference, on a tagged and unlocked note saved since the check was
--    turned on (settings.type_since), of a kind with the rule. A gated kind waits only if words were found in the picture.
--    Three failures and a picture stops waiting.
create or replace function hopper.typefaces_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select a.id from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
  join hopper.follow_ons f on f.kind = a.design_read->>'kind' and f.action = 'typeface'
  where n.tagged_at is not null and a.image_role is null and a.storage_path is not null
    and (a.design_read->>'is_reference')::boolean
    and n.created_at >= (select value::timestamptz from hopper.settings where key = 'type_since')
    and (not f.gate or coalesce(btrim(a.text_in_image), '') <> '')
    and (a.type_read is null or (not a.type_read ? 'v' and coalesce((a.type_read->>'failed')::int, 0) < 3))
  order by n.created_at desc, a.id
$$;

-- 4. Off until Keith turns it on: settings.auto_type = 'on'. Three times an hour, one picture a run.
insert into hopper.settings (key, value) values ('auto_type', 'off'), ('type_since', now()::text) on conflict (key) do nothing;

create or replace function hopper.type_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_type'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.typefaces_waiting()) then return null; end if;
  return hopper.call_fn('hopper-type', '{"next":1,"write":true}'::jsonb, 150000);
end $function$;
revoke all on function hopper.type_sweep() from public, anon, authenticated;
revoke all on function hopper.typefaces_waiting() from public, anon, authenticated;

select cron.unschedule('hopper-type-sweep') where exists (select 1 from cron.job where jobname = 'hopper-type-sweep');
select cron.schedule('hopper-type-sweep', '6,26,46 * * * *', 'select hopper.type_sweep()');
