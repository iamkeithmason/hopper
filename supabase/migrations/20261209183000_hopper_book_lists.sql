-- Book lists (9 Dec 2026): notes that list books (Keith's reading lists, a blog post of recommendations) get each
-- book found and checked against Open Library by hopper-book, and the note view shows them as a shelf with links.
-- notes.book_list: { v, status ('listed' or 'not-list'), books: [{ as_written, title, author, year, confidence, note,
--   openlibrary_key, cover_id, isbn, work_id }], model, read_at }
-- Each book Open Library knows becomes a work (kind 'book') linked to the note with added_by 'list': a list mentions a
-- book, it is not pages from it, so list links never make a stack on their own (stacks count only 'reader' and 'keith').

alter table hopper.notes add column if not exists book_list jsonb;
alter table hopper.works add column if not exists cover_id integer, add column if not exists isbn text;

alter table hopper.note_works drop constraint if exists note_works_added_by_check;
alter table hopper.note_works add constraint note_works_added_by_check check (added_by in ('ai', 'reader', 'keith', 'list'));

-- Locking a note also drops its book list and the links hopper-book made from it.
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.attachments set text_in_image = null, text_read = null where note_id = new.id and text_read is not null;
    update hopper.attachments set video_motion = video_motion - 'read' - 'model' - 'usage' - 'read_at'
      where note_id = new.id and video_motion ? 'read';
    update hopper.notes set book_read = null where id = new.id and book_read is not null;
    update hopper.notes set book_list = null where id = new.id and book_list is not null;
    delete from hopper.note_works where note_id = new.id and added_by in ('reader', 'list') and not confirmed;
  end if;
  return new;
end
$$;

-- Notes that may list books: a list the tagger found two or more works in, or any note with three or more, not yet
-- read for books (or edited since). Book-page notes have their own reading. Newest first.
create or replace function hopper.lists_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select n.id from hopper.notes_for_ai n join hopper.notes k on k.id = n.id
  where n.tagged_at is not null and n.medium is distinct from 'book-page'
    and (k.book_list is null or coalesce(n.edited_at, n.created_at) > (k.book_list->>'read_at')::timestamptz)
    and (select count(*) from hopper.note_works nw where nw.note_id = n.id) >= case when n.format = 'list' then 2 else 3 end
  order by n.created_at desc
$$;
revoke all on function hopper.lists_waiting() from public, anon, authenticated;

-- The book sweep reads book pages first, then one list a run. Both only while settings.auto_book is 'on'.
create or replace function hopper.book_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_book'), 'off') <> 'on' then return null; end if;
  if exists (select 1 from hopper.books_waiting()) then
    return hopper.call_fn('hopper-book', jsonb_build_object('next', 1, 'write', true), 150000);
  end if;
  if exists (select 1 from hopper.lists_waiting()) then
    return hopper.call_fn('hopper-book', jsonb_build_object('lists', 1, 'write', true), 150000);
  end if;
  return null;
end $function$;
revoke all on function hopper.book_sweep() from public, anon, authenticated;
