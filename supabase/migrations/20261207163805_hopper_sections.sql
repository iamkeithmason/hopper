-- Sections: a project's own topics (7 Dec 2026). Keith chose a hybrid: each project can have its own sections,
-- like a Pinterest board's sections, which become its topic cards; the shared tagger topics (hopper.topics) stay for
-- search and for projects with no sections. The tagger files new notes into a project's sections (added_by 'ai');
-- Keith's own choices are confirmed and never replaced. 'import' marks sections filled from Pinterest section names.

create table if not exists hopper.sections (
  id uuid not null default gen_random_uuid() primary key,
  project_id uuid not null references hopper.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  position integer,
  added_by text not null default 'keith' check (added_by in ('keith', 'import', 'ai')),
  created_at timestamptz not null default now()
);
create unique index if not exists sections_project_name on hopper.sections (project_id, lower(name));

create table if not exists hopper.note_sections (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  section_id uuid not null references hopper.sections(id) on delete cascade,
  confidence text check (confidence in ('high', 'medium', 'low')),
  confirmed boolean not null default false,
  added_by text not null default 'keith' check (added_by in ('keith', 'import', 'ai')),
  created_at timestamptz not null default now(),
  primary key (note_id, section_id)
);
create index if not exists note_sections_section on hopper.note_sections (section_id);

-- Same as every hopper table: no access from the browser keys; the edge functions use the service role.
alter table hopper.sections enable row level security;
alter table hopper.note_sections enable row level security;
revoke all on hopper.sections, hopper.note_sections from public, anon, authenticated;
