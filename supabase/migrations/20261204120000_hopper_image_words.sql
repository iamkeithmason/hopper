-- Image words (HOP-91, 4 Dec 2026): Hopper reads the words in every picture of a note's own, not only book pages, so
-- keyword search, hopper-mcp and the embeddings find a screenshot by what it says. hopper-book's words mode reads each
-- image with Claude Haiku through notes_for_ai (locked notes never reach the model) and puts the words in
-- attachments.text_in_image, which search, the note payload and hopper-embed already use. attachments.text_read marks
-- an image as read: { v, model, read_at, has_text }. Captured pages (screenshots with an image_role) are left out:
-- their pages have page reads of their own. Book pages keep their fuller read (book_read).

-- 1. The marker.
alter table hopper.attachments add column if not exists text_read jsonb;

-- 2. Locking a note drops the words read from its images, as it drops the book read.
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.attachments set text_in_image = null, text_read = null where note_id = new.id and text_read is not null;
    update hopper.notes set book_read = null where id = new.id and book_read is not null;
    delete from hopper.note_works where note_id = new.id and added_by = 'reader' and not confirmed;
  end if;
  return new;
end
$$;

-- 3. Images waiting: a picture of the note's own (no image_role) on a cleared (tagged), unlocked note that is not a
--    book-page note, read by neither mode yet. Newest first, so new saves go before the backlog.
create or replace function hopper.words_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select a.id from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
  where n.tagged_at is not null and n.medium is distinct from 'book-page'
    and a.image_role is null and a.storage_path is not null
    and a.text_read is null and a.book_read is null
  order by n.created_at desc, a.id
$$;

-- 4. Switch: settings.auto_words ('on' or 'off'), off until Keith turns it on. Every ten minutes, a few images a run,
--    offset from the book sweep.
insert into hopper.settings (key, value) values ('auto_words', 'off') on conflict (key) do nothing;

create or replace function hopper.words_sweep() returns bigint
  language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce((select value from hopper.settings where key = 'auto_words'), 'off') <> 'on' then return null; end if;
  if not exists (select 1 from hopper.words_waiting()) then return null; end if;
  return hopper.call_fn('hopper-book', jsonb_build_object('words', 6, 'write', true), 150000);
end $function$;
revoke all on function hopper.words_sweep() from public, anon, authenticated;
revoke all on function hopper.words_waiting() from public, anon, authenticated;

select cron.unschedule('hopper-words-sweep') where exists (select 1 from cron.job where jobname = 'hopper-words-sweep');
select cron.schedule('hopper-words-sweep', '8,18,28,38,48,58 * * * *', 'select hopper.words_sweep()');
