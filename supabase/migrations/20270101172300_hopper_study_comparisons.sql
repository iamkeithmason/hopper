-- Run by hand in the Supabase SQL editor on 1 Jan 2027 (the confirmation pop-up timed out), so it has no row in the migration history.
-- HOP-75 (1 Jan 2027): comparing a study's references. Claude looks at the saved pictures in a chat and marks each
-- reference against each pattern; Hopper keeps the marks and does the counting, so a total can't disagree with its list.
-- Every mark carries what was seen, and "unclear" is an answer. The marks go when the note is locked, as findings do.

create table if not exists hopper.study_comparisons (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references hopper.projects(id) on delete cascade,
  lens text not null check (length(lens) between 1 and 80),               -- what was compared: "First screen on a laptop"
  baseline_note uuid references hopper.notes(id) on delete set null,      -- the page the others are set against, left out of the counts
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists study_comparisons_lens_idx on hopper.study_comparisons (project_id, lower(lens));

create table if not exists hopper.study_patterns (
  id uuid primary key default gen_random_uuid(),
  comparison_id uuid not null references hopper.study_comparisons(id) on delete cascade,
  position int not null,
  pattern text not null check (length(pattern) between 1 and 120)
);
create index if not exists study_patterns_comparison_idx on hopper.study_patterns (comparison_id, position);

create table if not exists hopper.study_marks (
  pattern_id uuid not null references hopper.study_patterns(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  mark text not null check (mark in ('yes', 'no', 'unclear')),
  seen text not null check (length(seen) between 1 and 200),
  primary key (pattern_id, note_id)
);
create index if not exists study_marks_note_idx on hopper.study_marks (note_id);

alter table hopper.study_comparisons enable row level security;
alter table hopper.study_patterns enable row level security;
alter table hopper.study_marks enable row level security;
revoke all on hopper.study_comparisons, hopper.study_patterns, hopper.study_marks from public, anon, authenticated;

-- The trigger from HOP-73 already runs this when a note is locked; it now takes the note's marks too.
create or replace function hopper.clear_findings_on_lock() returns trigger
language plpgsql security definer set search_path to 'pg_catalog' as $$
begin
  update hopper.note_projects set finding = null, shown = null, finding_by = null, finding_key = null
   where note_id = new.id and (finding is not null or shown is not null);
  delete from hopper.study_marks where note_id = new.id;
  return new;
end $$;
