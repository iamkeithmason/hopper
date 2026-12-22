-- HOP-69: every save gets a light capture and only the notes that call for it the full one. The note keeps which ran
-- and why, and the light capture keeps the page's headings. Nothing existing is changed.
alter table hopper.notes add column if not exists capture_log jsonb;
comment on column hopper.notes.capture_log is 'HOP-69: { tier (light, full), why, by (hopper, asked), state (running, done, failed), error, at }';
alter table hopper.note_links add column if not exists outline jsonb;
comment on column hopper.note_links.outline is 'HOP-69: the page''s headings in order, [{ level, text }]';
create or replace view hopper.notes_for_ai as
 select id, source, title, body, list_items, created_at, edited_at, archived, pinned,
   keep_labels, format, period, summary, confidence, cull_candidate, tagged_at, reviewed,
   aesthetics, why_saved, anti_reference, set_read, medium, borrow, medium_inferred, borrow_inferred, capture_log
 from hopper.notes
 where is_locked = false and deleted_at is null;
