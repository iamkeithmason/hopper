-- HOP-117 (21 Dec 2026): a note saved once is never saved twice. The app sends each draft's own key with its capture
-- (the draft id, with the picture's number when a draft saves one note per picture). hopper-api keeps it on the note
-- and, when a capture arrives with a key it has already saved, returns that note instead of making another.
alter table hopper.notes add column if not exists client_draft_key text;
create unique index if not exists notes_client_draft_key_idx on hopper.notes (client_draft_key) where client_draft_key is not null;
