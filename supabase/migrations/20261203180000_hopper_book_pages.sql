-- Book pages (3 Dec 2026): screenshots and photos of pages Keith is reading are transcribed and the book identified.
-- A note of book pages has medium 'book-page' (print-page stays for pages kept for their layout). The tagger flags
-- them (inferred), or Keith states it with the Book page switch. hopper-book then reads each page image with Claude,
-- through notes_for_ai so locked notes never reach the model: the page's words go in attachments.text_in_image (the
-- column was already there, unused), what the page shows about where it sits in attachments.book_read, and the book
-- in notes.book_read. A book is linked to the note (note_works) only when Claude is confident and Open Library knows
-- it, or when Keith says yes; otherwise the note asks him. Pages from the same book group through the work.

-- 1. The medium.
alter table hopper.notes drop constraint if exists notes_medium_check;
alter table hopper.notes add constraint notes_medium_check
  check (medium in ('web-page', 'app-screen', 'print-page', 'book-page', 'image', 'video'));

-- 2. What hopper-book found. notes.book_read: { v, status ('identified', 'ask', 'unknown', 'confirmed'), book,
--    candidates, rejected, read_at, model }. attachments.book_read: { v, is_text_page, page_label, running_head,
--    chapter, clues, read_at, model }.
alter table hopper.notes add column if not exists book_read jsonb;
alter table hopper.attachments add column if not exists book_read jsonb;

-- 3. Books are works with publication facts. Open Library fills year, publisher and its key; edition only when a page
--    shows it or Keith says so.
alter table hopper.works
  add column if not exists kind text,
  add column if not exists year integer,
  add column if not exists publisher text,
  add column if not exists edition text,
  add column if not exists openlibrary_key text;
alter table hopper.works drop constraint if exists works_kind_check;
alter table hopper.works add constraint works_kind_check check (kind in ('book'));

-- 4. Who linked a work to a note: the tagger ('ai', which replaces its own guesses on every re-tag), hopper-book
--    ('reader') or Keith ('keith'). The tagger only clears its own rows now.
alter table hopper.note_works add column if not exists added_by text not null default 'ai';
alter table hopper.note_works drop constraint if exists note_works_added_by_check;
alter table hopper.note_works add constraint note_works_added_by_check check (added_by in ('ai', 'reader', 'keith'));
create index if not exists note_works_work_idx on hopper.note_works (work_id);

-- 5. Locking a note drops what hopper-book wrote, as it drops summaries and embeddings.
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.notes set book_read = null where id = new.id and book_read is not null;
    delete from hopper.note_works where note_id = new.id and added_by = 'reader' and not confirmed;
  end if;
  return new;
end
$$;

-- 6. Book pages skip the paid design read: they were kept for their words. The design sweep's gate matches
--    hopper-design's own query (which leaves out book-page notes from this version on).
create or replace function hopper.design_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_design'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
                 where a.storage_path is not null and n.tagged_at is not null and a.design_read is null
                   and n.medium is distinct from 'book-page'
                   and (a.image_role is null or a.image_role = 'figure'))
     and not exists (select 1 from hopper.note_links l join hopper.notes_for_ai n on n.id = l.note_id
                     where n.tagged_at is not null
                       and exists (select 1 from hopper.attachments a where a.note_id = l.note_id and a.source_page_url = l.url
                                   and a.storage_path is not null and a.image_role in ('first-screen-1440', 'first-screen-390', 'full-page'))
                       and (l.layout_read is null or coalesce((l.layout_read->>'v')::int, 0) < 1
                            or exists (select 1 from hopper.attachments a where a.note_id = l.note_id and a.source_page_url = l.url
                                       and a.image_role in ('first-screen-1440', 'first-screen-390', 'full-page')
                                       and a.captured_on > (l.layout_read->>'read_at')::timestamptz::date)))
     and not exists (select 1 from hopper.sets_waiting()) then
    return null;
  end if;
  return hopper.call_fn('hopper-design', jsonb_build_object('next', 2, 'write', true), 150000);
end $function$;

-- 7. Book pages waiting for hopper-book: a cleared (tagged), unlocked book-page note with a picture of its own not yet
--    read, or every page read and the book not yet worked out.
create or replace function hopper.books_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select n.id from hopper.notes_for_ai n
  where n.medium = 'book-page' and n.tagged_at is not null
    and exists (select 1 from hopper.attachments a where a.note_id = n.id and a.storage_path is not null and a.image_role is null)
    and (exists (select 1 from hopper.attachments a where a.note_id = n.id and a.storage_path is not null
                 and a.image_role is null and a.book_read is null)
         or not exists (select 1 from hopper.notes k where k.id = n.id and k.book_read is not null))
  order by n.created_at desc
$$;

-- Switch: settings.auto_book ('on' or 'off'), off until Keith turns it on. Every ten minutes, a few pages a run.
insert into hopper.settings (key, value) values ('auto_book', 'off') on conflict (key) do nothing;

create or replace function hopper.book_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_book'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.books_waiting()) then return null; end if;
  return hopper.call_fn('hopper-book', jsonb_build_object('next', 1, 'write', true), 150000);
end $function$;
revoke all on function hopper.book_sweep() from public, anon, authenticated;
revoke all on function hopper.books_waiting() from public, anon, authenticated;

select cron.unschedule('hopper-book-sweep') where exists (select 1 from cron.job where jobname = 'hopper-book-sweep');
select cron.schedule('hopper-book-sweep', '5,15,25,35,45,55 * * * *', 'select hopper.book_sweep()');
