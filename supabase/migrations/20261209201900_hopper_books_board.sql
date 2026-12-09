-- Books board (9 Dec 2026, Keith chose "A, with B as a toggle"): every book Hopper found across the notes on one board,
-- with a reading tracker. A book is a work (kind 'book'); its status lives on the work, so marking it once marks it
-- wherever it is mentioned. "Not a book" hides a work from the board for good, even if a later read marks it 'book'.
-- Reading status is Keith's own; it never comes from a model.

alter table hopper.works
  add column if not exists reading_status text check (reading_status in ('to', 'reading', 'read')),
  add column if not exists status_at timestamptz,
  add column if not exists not_book boolean not null default false;
