-- Book blurbs (9 Dec 2026): each book on the Books board carries two short lines for when Keith wonders why he saved
-- it. "About" says what the book is; "Why it's in your notes" says how it turns up in his notes. hopper-book writes them
-- with one text-only Claude call per book, reading the notes only through hopper.notes_for_ai, so a locked note never
-- reaches the model. When the model can't tell which book a title means, it says so and the app offers "Not this book".
-- works.blurb: { v, about, why, sure, doubt, notes (how many unlocked notes it read), model, at }

alter table hopper.works add column if not exists blurb jsonb;

-- Books waiting for a blurb: none yet, or the number of unlocked, unbinned notes that mention the book has changed
-- since it was written (a new note, a lock, the bin). Books in the most notes first.
create or replace function hopper.blurbs_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select w.id from hopper.works w
  join hopper.note_works nw on nw.work_id = w.id
  join hopper.notes_for_ai n on n.id = nw.note_id
  where w.kind = 'book' and not w.not_book
  group by w.id
  having w.blurb is null or (w.blurb->>'notes')::int is distinct from count(*)::int
  order by count(*) desc, w.id
$$;
revoke all on function hopper.blurbs_waiting() from public, anon, authenticated;

-- Locking a note also drops the blurbs of the books it mentions (a blurb may describe the note); the sweep rewrites
-- them from the notes still open to AI.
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
    update hopper.works set blurb = null
      where blurb is not null and id in (select work_id from hopper.note_works where note_id = new.id);
    delete from hopper.note_works where note_id = new.id and added_by in ('reader', 'list') and not confirmed;
  end if;
  return new;
end
$$;

-- The book sweep reads book pages first, then one list, then up to six blurbs a run. Only while settings.auto_book is 'on'.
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
  if exists (select 1 from hopper.blurbs_waiting()) then
    return hopper.call_fn('hopper-book', jsonb_build_object('blurbs', 6, 'write', true), 150000);
  end if;
  return null;
end $function$;
revoke all on function hopper.book_sweep() from public, anon, authenticated;
