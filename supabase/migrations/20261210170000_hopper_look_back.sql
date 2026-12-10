-- Look back (HOP-19, 10 Dec 2026; Keith chose the tile before Books): a daily round of old notes, one at a time, after
-- Readwise's Daily Review. A round is ten notes saved more than 30 days ago, up to half of them passages (quotes and
-- book pages, one per book), the rest any old note. Keep sends a note away for longer each time (4 weeks, 10 weeks,
-- 6 months, then a year); Forget moves it to the Bin. The Monday digest's themed batch (hopper-mcp's look_back) marks
-- what it shows, so the same passage doesn't come back for 8 weeks. Locked, archived and binned notes never appear:
-- every pick goes through hopper.notes_for_ai.

create table if not exists hopper.note_reviews (
  note_id uuid primary key references hopper.notes(id) on delete cascade,
  kept integer not null default 0,           -- how many times Keith kept it in a round
  due_at timestamptz,                        -- not shown again before this
  last_shown_at timestamptz,                 -- last put in a round
  last_answer text check (last_answer in ('keep', 'forget')),
  answered_at timestamptz,
  digest_at timestamptz                      -- last shown in the Monday digest's themed batch
);

-- One round a day (London date). answers holds each answered note's answer and what it replaced, for Undo:
-- { "<note id>": { "a": "keep" | "forget", "kept": 0, "due_at": null } }.
create table if not exists hopper.review_rounds (
  day date primary key,
  note_ids uuid[] not null,
  answers jsonb not null default '{}'::jsonb,
  made_at timestamptz not null default now()
);

alter table hopper.note_reviews enable row level security;
alter table hopper.review_rounds enable row level security;
revoke all on hopper.note_reviews, hopper.review_rounds from public, anon, authenticated;

-- A passage: a quote or a book page. Its source is the book (or other work) it is from, so a round or a digest batch
-- takes one passage per book; a passage with no work is its own source.
create or replace function hopper.passage_source(p_note uuid) returns text
  language sql stable set search_path to ''
as $$
  select coalesce(
    (select nw.work_id::text from hopper.note_works nw where nw.note_id = p_note
      order by nw.confirmed desc, (nw.added_by in ('reader', 'keith')) desc, nw.work_id limit 1),
    p_note::text)
$$;

-- Today's picks: up to p_n notes saved before p_min_age, not due back yet, not in a round in the past 14 days and not
-- in the digest in the past 8 weeks, with something to show. Notes never looked back at come first, and among passages
-- the pages of books Keith photographed come before quotes (the ticket: book pages first). Passages
-- (one per book) take up to half the round, the rest any other note, and the two alternate, a passage first.
create or replace function hopper.review_pick(p_n integer default 10, p_min_age interval default interval '30 days')
  returns setof uuid
  language sql volatile set search_path to ''
as $$
  with cand as (
    select n.id, coalesce(n.format = 'quote' or n.medium = 'book-page', false) as passage, coalesce(n.medium = 'book-page', false) as page,
           coalesce(r.kept, 0) = 0 and r.last_answer is null as fresh
    from hopper.notes_for_ai n
    left join hopper.note_reviews r on r.note_id = n.id
    where not n.archived
      and n.created_at < now() - p_min_age
      and (r.due_at is null or r.due_at <= now())
      and (r.last_shown_at is null or r.last_shown_at < now() - interval '14 days')
      and (r.digest_at is null or r.digest_at < now() - interval '8 weeks')
      and (coalesce(btrim(n.title), '') <> '' or coalesce(btrim(n.body), '') <> '' or n.list_items is not null
           or exists (select 1 from hopper.attachments a where a.note_id = n.id and a.storage_path is not null)
           or exists (select 1 from hopper.note_links l where l.note_id = n.id))
  ),
  one_per_book as (
    select distinct on (hopper.passage_source(c.id)) c.id, c.fresh, c.page
    from cand c where c.passage
    order by hopper.passage_source(c.id), c.fresh desc, c.page desc, random()
  ),
  passages as (
    select id, row_number() over (order by fresh desc, page desc, random()) as k
    from one_per_book order by fresh desc, page desc, random() limit ceil(p_n / 2.0)::int
  ),
  others as (
    select id, row_number() over (order by fresh desc, random()) as k
    from cand where not passage order by fresh desc, random() limit p_n
  )
  select id from (
    select id, k, 0 as side from passages union all select id, k, 1 as side from others
  ) x order by k, side limit p_n
$$;

revoke all on function hopper.review_pick(integer, interval) from public, anon, authenticated;
revoke all on function hopper.passage_source(uuid) from public, anon, authenticated;
