-- Studies (HOP-73, 1 Jan 2027): a design teardown as a kind of project, Keith's pick over a separate object. Its brief is
-- on the project, its questions are the project's sections, its references the notes filed in it and its outputs the
-- artifacts made for it. What is new sits on the filing, so one note can serve two studies: what Keith is looking for
-- in it there, and what it turned out to show.

alter table hopper.projects
  add column if not exists kind text not null default 'project' check (kind in ('project', 'study')),
  add column if not exists brief text check (length(brief) <= 2000);

alter table hopper.note_projects
  add column if not exists looking_for text check (length(looking_for) <= 300),  -- null: the note's own why_saved stands
  add column if not exists finding text check (length(finding) <= 400),
  add column if not exists shown boolean,                                        -- does the saved page show it? null: not read yet
  add column if not exists finding_by text check (finding_by in ('hopper', 'claude')),  -- hopper's own draft, or set through Claude
  add column if not exists finding_key text;                                     -- what the draft was read from, so new evidence redrafts it

-- A question runs longer than a section name. hopper-api keeps a plain project's sections to 40 characters.
alter table hopper.sections drop constraint if exists sections_name_check;
alter table hopper.sections add constraint sections_name_check check (length(btrim(name)) between 1 and 120);

-- A finding repeats what a note holds, so it goes when the note is locked.
create or replace function hopper.clear_findings_on_lock() returns trigger
language plpgsql security definer set search_path to 'pg_catalog' as $$
begin
  update hopper.note_projects set finding = null, shown = null, finding_by = null, finding_key = null
   where note_id = new.id and (finding is not null or shown is not null);
  return new;
end $$;
revoke all on function hopper.clear_findings_on_lock() from public, anon, authenticated;
drop trigger if exists notes_clear_findings_on_lock on hopper.notes;
create trigger notes_clear_findings_on_lock after update of is_locked on hopper.notes
  for each row when (new.is_locked and not old.is_locked) execute function hopper.clear_findings_on_lock();
