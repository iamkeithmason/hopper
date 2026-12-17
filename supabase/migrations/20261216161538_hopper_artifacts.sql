-- Artifacts (HOP-80, 16 Dec 2026): what Claude makes from Hopper (wireframes, briefs, design.md files, prototypes,
-- decks, docs) links back to the notes and project it came from, so the next piece of work finds it. hopper-mcp's
-- attach_artifact writes them, list_artifacts and get_note read them. An artifact is a link (url) to the thing itself,
-- which lives elsewhere (Figma, Claude Docs, GitHub, an Artifact page); Hopper keeps only its title, kind, one line
-- about it and an embedding of those for search. A source note is attached only through hopper.notes_for_ai, and read
-- back the same way, so a note locked later drops out of every artifact's list without the link being lost.

create table if not exists hopper.artifacts (
  id uuid primary key default gen_random_uuid(),
  url text not null unique check (url ~* '^https?://'),
  kind text not null check (kind in ('wireframe', 'mockup', 'prototype', 'brief', 'design-md', 'doc', 'deck', 'other')),
  title text not null check (length(title) between 1 and 120),
  about text check (length(about) <= 400),     -- one line: what it is and what it was for
  project_id uuid references hopper.projects(id) on delete set null,
  made_by text not null default 'claude',
  embedding extensions.vector(384),            -- gte-small of title and about, written by hopper-mcp
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists artifacts_project_idx on hopper.artifacts (project_id);

create table if not exists hopper.artifact_notes (
  artifact_id uuid not null references hopper.artifacts(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (artifact_id, note_id)
);
create index if not exists artifact_notes_note_idx on hopper.artifact_notes (note_id);

alter table hopper.artifacts enable row level security;
alter table hopper.artifact_notes enable row level security;
revoke all on hopper.artifacts, hopper.artifact_notes from public, anon, authenticated;
