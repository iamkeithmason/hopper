-- HOP-123 (1 Jan 2027): Keith can write a study's finding himself in the app. Marked as his, so neither Hopper's drafts nor
-- Claude replaces it. Changes the list of allowed values only; no row changes.
alter table hopper.note_projects drop constraint if exists note_projects_finding_by_check;
alter table hopper.note_projects add constraint note_projects_finding_by_check check (finding_by in ('hopper', 'claude', 'keith'));
