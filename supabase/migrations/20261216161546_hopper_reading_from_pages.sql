-- Reading status from pages (HOP-86, 16 Dec 2026): saving pages of a book marks the book Reading, so Keith only ever
-- marks it Read (or To read for one he wants). The mark comes from the link between a book-page note and its book
-- (hopper-book's reader link or Keith's own answer), never from a model's opinion of what he is reading.
-- Rules: only pages saved in the last 60 days count (confirming the book of an old page doesn't make it current);
-- a book with no status or To read becomes Reading; Reading and Read are left alone, so a re-read stays Read until
-- Keith changes it. status_by says who set the status: 'keith' (the Books board, the note view) or 'pages'.

alter table hopper.works
  add column if not exists status_by text check (status_by in ('keith', 'pages'));

update hopper.works set status_by = 'keith' where reading_status is not null and status_by is null;

create or replace function hopper.reading_from_pages() returns trigger
  language plpgsql security definer set search_path to '' as $$
begin
  if new.added_by not in ('reader', 'keith') then return new; end if;
  update hopper.works w set reading_status = 'reading', status_at = now(), status_by = 'pages'
  from hopper.notes n
  where w.id = new.work_id and n.id = new.note_id
    and w.kind = 'book' and not w.not_book
    and (w.reading_status is null or w.reading_status = 'to')
    and n.medium = 'book-page' and n.deleted_at is null
    and n.created_at > now() - interval '60 days';
  return new;
end $$;

drop trigger if exists note_works_reading_from_pages on hopper.note_works;
create trigger note_works_reading_from_pages after insert or update of added_by on hopper.note_works
  for each row execute function hopper.reading_from_pages();

-- Backfill: books with pages saved in the last 60 days and no status yet (two on 16 Dec 2026).
update hopper.works w set reading_status = 'reading', status_by = 'pages', status_at = x.last_page
from (select nw.work_id, max(n.created_at) as last_page
      from hopper.note_works nw join hopper.notes n on n.id = nw.note_id
      where nw.added_by in ('reader', 'keith') and n.medium = 'book-page' and n.deleted_at is null
        and n.created_at > now() - interval '60 days'
      group by nw.work_id) x
where w.id = x.work_id and w.kind = 'book' and not w.not_book and w.reading_status is null;
