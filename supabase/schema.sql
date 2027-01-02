-- Hopper schema snapshot, taken from the live database (project "stromata", schema hopper)
-- on 18 Nov 2026. A reference copy, not a migration: the live database was built with
-- migrations applied through the Supabase connector. Regenerate when the schema changes.
-- The ops schema (egress tripwire, 14 Dec 2026: ops.egress_daily, ops.egress_settings, ops.egress_summary) sits
-- outside this snapshot; it is all in 20261214061334_ops_egress_tripwire and ops/egress-tripwire.md.
-- Changes after this snapshot are in supabase/migrations/ (from 20261118214500_hopper_anchor_filing_v1:
-- anchor columns on note_projects, tag_rejections, project cut-offs, scoring and filing functions).
-- Also 20261119080000_hopper_design_sweep: settings.auto_design, hopper.design_sweep() and the
-- hopper-design-sweep cron job (10, 30 and 50 past each hour; two images a run since 20261119083000).
-- 20261118231745_hopper_bin_seven_days (notes.deleted_at, notes_for_ai and note_cards skip or carry it,
-- file_note skips binned notes, hopper.bin_tick() and the hopper-bin cron job at 04:41).
-- 20261119110000_hopper_capture_token (settings.capture_token_sha256; token in Vault).
-- And 20261119090000_hopper_aesthetic_vocabulary (hopper.aesthetics, hopper.aesthetic_aliases,
-- hopper.canonical_aesthetics) and 20261119093000_hopper_mcp_token (settings.mcp_token_sha256; token in Vault).
-- 20261120134438_hopper_benchmark_pages: page context columns on attachments and note_links, and
-- hopper.benchmark_scores (columns below are current as of 20 Nov 2026).
-- 20261120225027_hopper_moves: hopper.moves (visual move vocabulary) and attachments.moves.
-- 20261121091324_hopper_page_reads: design_sweep also runs for captured pages waiting for a page read (note_links.layout_read).
-- 20261125173617_hopper_assistant_filing: note_projects.added_by also allows 'assistant' (projects Claude sets through the MCP).
-- 20261125174922_hopper_pin_projects: projects.pinned_at (pinned project pills, HOP-13).
-- 20261208203000_hopper_project_style: projects.ink and projects.icon (project inks and icons, Overprint).
-- 20261125181300_hopper_capture_route (run by hand in the SQL editor, so not in schema_migrations): notes.capture_route and notes.capture_device,
-- hopper.route_for_source(), the notes_capture_route insert trigger, a backfill of capture_route from source,
-- and the view hopper.capture_counts_weekly.
-- 20261125191500_hopper_transcripts (HOP-61): note_links.transcript_summary, transcript_language, transcript_source,
-- transcript_at and transcript_model, and the notes_clear_ai_on_lock trigger (locking drops video summaries).
-- 20261125213000_hopper_set_reads (HOP-31): notes.set_read, notes_for_ai carries it, the notes_clear_set_read_on_lock
-- trigger, hopper.sets_waiting(), and design_sweep also runs when a set read is waiting.
-- 20261128150000_hopper_medium_borrow: notes.medium, medium_inferred, borrow and borrow_inferred (the reference model),
-- notes_for_ai carries them, and the note_links_infer_medium and attachments_infer_medium triggers.
-- 20261203180000_hopper_book_pages: medium 'book-page', notes.book_read, attachments.book_read (the page's words go in
-- the existing text_in_image), book facts on works, note_works.added_by, locking clears what hopper-book wrote, book
-- pages skip the design sweep, hopper.books_waiting(), settings.auto_book and hopper.book_sweep() with the
-- hopper-book-sweep cron job (5, 15, 25... past each hour).
-- 20261204120000_hopper_image_words (HOP-91): attachments.text_read (the words in other images, read by hopper-book's
-- words mode into text_in_image), locking clears them, hopper.words_waiting(), settings.auto_words and
-- hopper.words_sweep() with the hopper-words-sweep cron job (8, 18, 28... past each hour).
-- 20261204213000_hopper_video_motion: attachments.video_motion (a clip's measured motion, frame sheets and motion read
-- from hopper-motion), locking drops the read, hopper.motion_waiting(), settings.auto_motion and hopper.motion_sweep()
-- with the hopper-motion-sweep cron job (3, 13, 23... past each hour).
-- 20261207163805_hopper_sections: hopper.sections and hopper.note_sections (a project's own sections; below).
-- 20261208183000_hopper_look_vectors: hopper.look_vectors (one CLIP vector per picture) and hopper.look_failures
-- (below), hopper.looks_waiting(), hopper.look_sweep() with settings.auto_look and the hopper-look-sweep cron job
-- (odd minutes), and the notes_drop_looks_on_lock trigger.
-- 20261209183000_hopper_book_lists: notes.book_list, works.cover_id and isbn, note_works added_by 'list',
-- hopper.lists_waiting(), book_sweep reads one list after the pages, locking clears the list and its links.
-- 20261209201900_hopper_books_board: works.reading_status, status_at and not_book (the Books board).
-- 20261209210000_hopper_book_blurbs: works.blurb, hopper.blurbs_waiting(), book_sweep writes six blurbs a run after
-- pages and lists, locking a note clears the blurbs of the books it mentions.
-- 20261210162530_hopper_look_back (HOP-19): note_reviews, review_rounds, passage_source, review_pick.
-- 20261211090000_hopper_thumbnails: hopper.signed_urls and hopper.thumb_failures (below), attachments.thumbnail_path
-- filled by hopper-thumb, hopper.thumbs_waiting(), thumbs_orphaned(), thumb_sweep() with settings.auto_thumbs and
-- thumb_width, the hopper-thumb-sweep cron job (even minutes), and the notes_forget_signed_on_lock trigger.
-- 20261216161546_hopper_reading_from_pages (HOP-86): works.status_by, hopper.reading_from_pages() and the
-- note_works_reading_from_pages trigger (pages saved in the last 60 days mark their book Reading), backfill.
-- 20261216161538_hopper_artifacts (HOP-80): hopper.artifacts and hopper.artifact_notes (below), written by hopper-mcp's
-- attach_artifact.
-- 20261222083822_hopper_capture_tiers (HOP-69): notes.capture_log, note_links.outline, notes_for_ai carries capture_log.
-- 20261226083724_hopper_feels (HOP-121, the Library): hopper.feels (ten feels and their meanings) and attachments.feels
-- and feels_by, filled by hopper-design's text-only sort and by Keith in the app.
-- 20261226083710_hopper_page_sections (HOP-122, the Library's Pages): note_links.page_sections, filled by hopper-sections;
-- cleared when the note is locked (trigger notes_clear_sections_on_lock).
-- 20261226113345_hopper_page_scroll (HOP-122): note_links.page_scroll, filled by hopper-scroll; clips live at scrolls/ in hopper-images.
-- 20261226210715_hopper_claude_edits_uploads (HOP-119, HOP-120): hopper.note_edits and hopper.image_uploads (below), and
-- hopper.bin_tick() also runs when only old uploads need clearing.
-- 20261226230000_hopper_type_read (HOP-118): hopper.follow_ons (below), attachments.type_read, locking clears it,
-- hopper.typefaces_waiting(), settings.auto_type and type_since, hopper.type_sweep() with the hopper-type-sweep cron job (6, 26, 46).
-- 20261231054335_hopper_page_states (HOP-70): attachments.image_role gains 'state'; note_cards' cover passes over states.
-- 20270101154516_hopper_studies (HOP-73): projects.kind and brief, note_projects' looking_for, finding, shown, finding_by and
-- finding_key, longer section names (a study's questions), and a trigger that clears a note's findings when it is locked.
-- 20270101162003_hopper_finding_by_keith (HOP-123): note_projects.finding_by gains 'keith'.
-- 20270101172300_hopper_study_comparisons (HOP-75): hopper.study_comparisons, study_patterns and study_marks (below); locking a
-- note takes its marks too.
-- 20270102130000_hopper_read_kind: attachments.read_kind, a stored copy of design_read's kind for the boards and search.
--
-- Extensions used (in schema extensions): vector, pg_net, pg_cron.
-- Grants: every table and view here has access revoked from public, anon and authenticated.
-- Only the edge functions (service role) read and write them.

create schema if not exists hopper;

create table hopper.notes (
  id uuid not null default gen_random_uuid(),
  source text not null default 'app'::text,
  keep_file text,
  title text,
  body text,
  list_items jsonb,
  created_at timestamp with time zone not null default now(),
  edited_at timestamp with time zone,
  archived boolean not null default false,
  pinned boolean not null default false,
  keep_labels text[] not null default '{}'::text[],
  keep_color text,
  format text,
  period text,
  summary text,
  confidence text,
  is_locked boolean not null default false,
  lock_source text,
  lock_reason text,
  cull_candidate boolean not null default false,
  tagged_at timestamp with time zone,
  tagger_model text,
  reviewed boolean not null default false,
  inserted_at timestamp with time zone not null default now(),
  aesthetics text[] not null default '{}'::text[],
  why_saved text,
  anti_reference boolean not null default false,
  capture_route text,
  capture_device text,
  set_read jsonb,                         -- HOP-31: the read of the note's images as a set (hopper-design)
  medium text,                            -- what the note is (web-page, app-screen, print-page, image, video)
  medium_inferred boolean not null default false,
  borrow text[] not null default '{}'::text[], -- what Keith wants to learn from it (layout, type, palette...)
  borrow_inferred boolean not null default false,
  book_read jsonb,                        -- book pages: { status, book, candidates, rejected, page } (hopper-book, Keith's answers)
  book_list jsonb,                        -- book lists: { v, status ('listed'|'not-list'), books: [{ as_written, title, author, year, confidence, note, openlibrary_key, cover_id, isbn, work_id }], model, read_at }
  client_draft_key text,                  -- HOP-117: the app draft that made the note, so a re-sent draft is not saved twice
  capture_log jsonb,                      -- HOP-69: { tier ('light'|'full'), why, by, state, error, at }: which capture the page got
  constraint notes_pkey primary key (id),
  constraint notes_keep_file_key unique (keep_file),
  constraint notes_confidence_check check (confidence in ('high','medium','low')),
  constraint notes_format_check check (format in ('quote','note','bookmark','list','image','scratch','reference','component')),
  constraint notes_medium_check check (medium in ('web-page','app-screen','print-page','book-page','image','video')),
  constraint notes_borrow_check check (borrow <@ array['layout','type','palette','component','voice','motion','illustration','identity','documentation','mockup']::text[]),
  constraint notes_lock_source_check check (lock_source in ('user','pattern','classifier','review')),
  constraint notes_source_check check (source in ('keep-import','app','assistant','blog'))
);

create table hopper.feels (                -- the Library's feels; only Keith changes the list
  name text not null,
  description text not null,
  position integer not null,
  constraint feels_pkey primary key (name),
  constraint feels_position_key unique (position)
);

-- HOP-118: what a picture gets once its design read is in, by kind; gate means a cheap look first (hopper-type).
create table hopper.follow_ons (
  kind text not null,
  action text not null check (action in ('typeface')),
  gate boolean not null default false,
  primary key (kind, action)
);
alter table hopper.follow_ons enable row level security;

create table hopper.attachments (
  id uuid not null default gen_random_uuid(),
  note_id uuid not null references hopper.notes(id) on delete cascade,
  original_file text,
  storage_path text,
  thumbnail_path text,
  mime text,
  width integer,
  height integer,
  caption text,
  text_in_image text,                     -- book pages: the page's words, transcribed by hopper-book
  design_read jsonb,
  image_role text,                        -- first-screen-1440, first-screen-390, full-page, figure, motion-strip, page-tile, inline (HOP-49: an article's own picture) or state (HOP-70: a page with a menu open, or a later step)
  source_page_url text,                   -- the page the image was captured from
  caption_on_page text,
  rendered_width_at_1440 integer,
  rendered_height_at_1440 integer,
  position_from_top_px_at_1440 integer,
  captured_on date,
  moves text[] not null default '{}'::text[],  -- visual moves from hopper.moves, set by hopper-design
  content_sha256 text,                    -- sha256 of the stored bytes: the same picture is kept once per note
  book_read jsonb,                        -- book pages: page label, running head, chapter, highlights, clues (hopper-book)
  video_path text,                        -- a post's video or GIF, stored beside this image (its poster frame)
  video_ms integer,                       -- the clip's length
  video_loops boolean not null default false,  -- a GIF (a silent MP4 that loops)
  video_motion jsonb,                     -- the clip's motion: { v, measured, sheets, read, model, usage, read_at } (hopper-motion)
  text_read jsonb,                        -- other images: { v, model, read_at, has_text } once their words are read (hopper-book words mode)
  after_paragraph integer,                -- HOP-49: an inline picture's place, the page_text paragraph it follows (-1: before the first)
  type_read jsonb,                        -- HOP-118: which typeface its lettering is: { v, read_at, why, lettering, faces, usage, cost_usd } (hopper-type)
  feels text[],                           -- Library: up to three names from hopper.feels, the lead first; {} none fits, null not sorted yet
  feels_by text,                          -- hopper (the sort) or keith, whose choice the sort never changes
  read_kind text generated always as (design_read->>'kind') stored,  -- the read's kind on its own, so the boards needn't open every whole read
  constraint attachments_pkey primary key (id),
  constraint attachments_feels_by_check check (feels_by in ('hopper','keith')),
  constraint attachments_image_role_check check (image_role in ('first-screen-1440','first-screen-390','full-page','figure','motion-strip','page-tile','inline','state')),
  constraint attachments_note_id_original_file_key unique (note_id, original_file)
);

create table hopper.note_links (
  id uuid not null default gen_random_uuid(),
  note_id uuid not null references hopper.notes(id) on delete cascade,
  url text not null,
  kind text not null default 'article'::text,
  provider text,
  media_id text,
  page_title text,
  page_text text,
  thumbnail_url text,
  creator text,
  duration_seconds integer,
  transcript text,
  saved_copy_path text,
  fetched_at timestamp with time zone,
  is_dead boolean,
  fetch_status text,
  page_height_px_at_1440 integer,
  videos_on_page integer,
  captured_on date,
  layout_read jsonb,                      -- the page read (hopper-design): first screen, structure, width, image treatment, moves, strengths, gaps
  transcript_summary text,                -- HOP-61: what the video says (hopper-transcript, Haiku): a paragraph, then "- " key points
  transcript_language text,
  transcript_source text,                 -- extension (read off the page on save) or assistant (hopper-mcp add_transcript)
  transcript_at timestamp with time zone,
  transcript_model text,
  motion jsonb,                           -- HOP-55/56: measured motion (durations, easing, delays, travel, stagger, trigger, reduced motion, library)
  type_scale jsonb,                       -- HOP-57: text treatments and icon sizes at 1440 and 390, with the roles each is used for
  price jsonb,                            -- HOP-47: { amount, currency, from, source, read_at } read off a product page when fetched
  outline jsonb,                          -- HOP-69: the page's headings in order, [{ level, text }]
  page_scroll jsonb,                      -- HOP-122: the page's scroll recording, or why there is none yet (hopper-scroll)
  page_sections jsonb,                    -- HOP-122: the page's named sections, for the Library's Pages shelf (hopper-sections)
  constraint note_links_pkey primary key (id),
  constraint note_links_note_id_url_key unique (note_id, url),
  constraint note_links_fetch_status_check check (fetch_status in ('ok','browser','dead','blocked','private','timeout','error','skipped')),
  constraint note_links_kind_check check (kind in ('article','video','audio','image','product','pdf','social','other')),
  constraint note_links_transcript_source_check check (transcript_source in ('extension','assistant'))
);

create table hopper.note_embeddings (
  note_id uuid not null primary key references hopper.notes(id) on delete cascade,
  embedding extensions.vector(384) not null,
  model text not null default 'gte-small'::text,
  created_at timestamp with time zone not null default now()
);

create table hopper.projects (
  id uuid not null default gen_random_uuid() primary key,
  name text not null unique,
  description text,
  tells text,
  is_live boolean not null default true,
  ink text,  -- a Risograph ink key (8 Dec 2026), see 20261208203000_hopper_project_style
  icon text,  -- a Phosphor icon name, drawn from app/icons/ph
  kind text not null default 'project' check (kind in ('project', 'study')),  -- a study (HOP-73) is a design teardown
  brief text check (length(brief) <= 2000)  -- a study's brief
);

create table hopper.topics (
  id uuid not null default gen_random_uuid() primary key,
  name text not null unique
);

-- A project's own sections (7 Dec 2026): its topic cards in place of the shared topics, filed by Keith, the tagger or an import.
create table hopper.sections (
  id uuid not null default gen_random_uuid() primary key,
  project_id uuid not null references hopper.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  position integer,
  added_by text not null default 'keith' check (added_by in ('keith', 'import', 'ai')),
  created_at timestamptz not null default now()
);
create unique index sections_project_name on hopper.sections (project_id, lower(name));

create table hopper.note_sections (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  section_id uuid not null references hopper.sections(id) on delete cascade,
  confidence text check (confidence in ('high', 'medium', 'low')),
  confirmed boolean not null default false,
  added_by text not null default 'keith' check (added_by in ('keith', 'import', 'ai')),
  created_at timestamptz not null default now(),
  primary key (note_id, section_id)
);
create index note_sections_section on hopper.note_sections (section_id);

-- Search by looks (8 Dec 2026): one CLIP ViT-B/32 vector per picture, made by the Vercel app's /api/embed through
-- hopper-look. Only pictures on unlocked notes get one; locking a note deletes them (notes_drop_looks_on_lock).
create table hopper.look_vectors (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  model text not null,
  embedding extensions.vector(512) not null,
  made_at timestamptz not null default now()
);
create index look_vectors_note on hopper.look_vectors (note_id);
create index look_vectors_hnsw on hopper.look_vectors using hnsw (embedding extensions.vector_ip_ops);

create table hopper.look_failures (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  error text,
  failed_at timestamptz not null default now()
);

-- Signed Storage addresses hopper-api hands out, reused until under 2 days from expiry (20261211090000).
create table hopper.signed_urls (
  path text primary key,
  url text not null,
  expires_at timestamptz not null
);

create table hopper.thumb_failures (
  attachment_id uuid primary key references hopper.attachments(id) on delete cascade,
  error text,
  tries int not null default 1,
  failed_at timestamptz not null default now()
);

-- HOP-78 (20261221 monthly recapture): each captured page measured again once a month by hopper-recapture.
create table hopper.page_recaptures (
  link_id uuid not null references hopper.note_links(id) on delete cascade,
  cycle date not null,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  url text not null,
  outcome text not null default 'measuring'
    constraint page_recaptures_outcome_check check (outcome in ('measuring', 'changed', 'same', 'first', 'failed', 'recent')),
  changes jsonb,
  problems jsonb,
  before jsonb,
  measured_at timestamptz not null default now(),
  primary key (link_id, cycle)
);
create index page_recaptures_cycle_idx on hopper.page_recaptures (cycle, outcome);
alter table hopper.page_recaptures enable row level security;

create table hopper.recapture_runs (
  cycle date primary key,
  note_id uuid references hopper.notes(id) on delete set null,
  written_at timestamptz
);
alter table hopper.recapture_runs enable row level security;

create table hopper.people (
  id uuid not null default gen_random_uuid() primary key,
  name text not null unique,
  aliases text[] not null default '{}'::text[],
  period text
);

create table hopper.works (
  id uuid not null default gen_random_uuid() primary key,
  title text not null,
  person_id uuid references hopper.people(id) on delete set null,
  kind text check (kind in ('book')),
  year integer,
  publisher text,
  edition text,
  openlibrary_key text,
  cover_id integer,                       -- Open Library cover id (book lists)
  isbn text,
  reading_status text check (reading_status in ('to', 'reading', 'read')), -- Keith's own, on the Books board
  status_at timestamptz,
  status_by text check (status_by in ('keith', 'pages')), -- who set reading_status: Keith, or saving pages (HOP-86)
  not_book boolean not null default false, -- "Not a book": off the Books board for good
  blurb jsonb, -- { v, about, why, sure, doubt, notes, model, at }: hopper-book's two lines, from unlocked notes only
  constraint works_title_person_id_key unique (title, person_id)
);

create table hopper.note_projects (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  project_id uuid not null references hopper.projects(id) on delete cascade,
  confidence text check (confidence in ('high','medium','low')),
  confirmed boolean not null default false,
  -- In a study (HOP-73): what Keith is looking for in the note there (null: its why_saved), and what the saved page showed.
  looking_for text check (length(looking_for) <= 300),
  finding text check (length(finding) <= 400),
  shown boolean,
  finding_by text check (finding_by in ('hopper', 'claude', 'keith')),  -- keith: written in the app, and only he changes it
  finding_key text,  -- what Hopper's draft was read from
  primary key (note_id, project_id)
);

create table hopper.note_topics (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  topic_id uuid not null references hopper.topics(id) on delete cascade,
  confidence text check (confidence in ('high','medium','low')),
  confirmed boolean not null default false,
  primary key (note_id, topic_id)
);

create table hopper.note_people (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  person_id uuid not null references hopper.people(id) on delete cascade,
  role text not null default 'author'::text check (role in ('author','subject')),
  confidence text check (confidence in ('high','medium','low')),
  confirmed boolean not null default false,
  primary key (note_id, person_id, role)
);

create table hopper.note_works (
  note_id uuid not null references hopper.notes(id) on delete cascade,
  work_id uuid not null references hopper.works(id) on delete cascade,
  confidence text check (confidence in ('high','medium','low')),
  confirmed boolean not null default false,
  added_by text not null default 'ai' check (added_by in ('ai','reader','keith','list')), -- tagger, hopper-book pages, Keith, or a book list
  primary key (note_id, work_id)
);

-- Visual moves: what an image does as design (annotated-screen, component-collage...). Add a term once it turns up twice.
create table hopper.moves (
  name text primary key,
  description text not null,
  added_on date not null default current_date
);
alter table hopper.moves enable row level security;

-- Portfolio benchmark scores, copied from Notion's "Portfolio Benchmarks" (the source of truth; formulas stay there).
create table hopper.benchmark_scores (
  note_id uuid primary key references hopper.notes(id) on delete cascade,
  name text not null,
  site_url text not null,
  scores_source text not null,           -- the Notion row
  status text not null check (status in ('Reviewed', 'To review')),
  rank_overall integer,                   -- among scored benchmarks, Keith's own row excluded; ties share a rank
  overall numeric(3,2),
  substance numeric(3,2),
  presentation numeric(3,2),
  visual_quality smallint check (visual_quality between 1 and 5),
  shell_craft smallint check (shell_craft between 1 and 5),
  work_legibility smallint check (work_legibility between 1 and 5),
  contribution_clarity smallint check (contribution_clarity between 1 and 5),
  leadership_evidence smallint check (leadership_evidence between 1 and 5),
  outcome_evidence smallint check (outcome_evidence between 1 and 5),
  scores_as_of date not null
);
alter table hopper.benchmark_scores enable row level security;

-- Every tag change made in the app, kept as the signal for tuning the tagger.
create table hopper.corrections (
  id bigint generated always as identity primary key,
  note_id uuid references hopper.notes(id) on delete set null,
  facet text not null,
  action text not null,
  old_value text,
  new_value text,
  at timestamp with time zone not null default now()
);

-- Navigation taps in the app (open, pill, sheet, sheet_pick, topic), counted silently, and (HOP-63) note opens,
-- searches and MCP calls by who made them: Keith in the app or Claude through the MCP. Searches keep their length
-- and the notes they returned, never their words.
create table hopper.ui_events (
  id bigint generated always as identity primary key,
  event text not null check (event in ('open', 'pill', 'sheet', 'sheet_pick', 'topic', 'note_open', 'search', 'mcp_call')),
  project_id uuid references hopper.projects(id) on delete set null,
  topic text,
  device text check (device in ('phone', 'desktop')),
  at timestamp with time zone not null default now(),
  actor text not null default 'keith' check (actor in ('keith', 'claude')),
  note_id uuid references hopper.notes(id) on delete set null,
  tool text,                              -- the MCP tool, for actor claude
  query_len integer,
  result_ids uuid[]
);
create index ui_events_at_idx on hopper.ui_events (at);
create index ui_events_note_idx on hopper.ui_events (note_id) where note_id is not null;
alter table hopper.ui_events enable row level security;

create table hopper.batches (
  id text not null primary key,
  model text not null,
  prompt_version integer,
  note_count integer,
  note_ids uuid[] not null default '{}'::uuid[],
  status text,
  counts jsonb,
  submitted_at timestamp with time zone not null default now()
);

-- Key/value settings: owner_email, invoke_token_sha256, embed_* job state.
create table hopper.settings (
  key text not null primary key,
  value text not null
);

-- Indexes
create index attachments_note_idx on hopper.attachments (note_id);
create index attachments_role_idx on hopper.attachments (note_id, image_role);
create index attachments_content_sha256_idx on hopper.attachments (note_id, content_sha256) where content_sha256 is not null;
create index attachments_moves_idx on hopper.attachments using gin (moves);
create index benchmark_scores_visual_idx on hopper.benchmark_scores (visual_quality desc nulls last);
create index benchmark_scores_presentation_idx on hopper.benchmark_scores (presentation desc nulls last);
create index note_links_note_idx on hopper.note_links (note_id);
create index note_people_person_idx on hopper.note_people (person_id);
create index note_projects_project_idx on hopper.note_projects (project_id);
create index note_topics_topic_idx on hopper.note_topics (topic_id);
create index note_works_work_idx on hopper.note_works (work_id);
create index notes_aesthetics_idx on hopper.notes using gin (aesthetics);
create index notes_created_idx on hopper.notes (created_at desc);
create index notes_format_idx on hopper.notes (format);
create index notes_locked_idx on hopper.notes (is_locked);
create index notes_medium_idx on hopper.notes (medium);
create index notes_borrow_idx on hopper.notes using gin (borrow);
create unique index notes_client_draft_key_idx on hopper.notes (client_draft_key) where client_draft_key is not null; -- HOP-117
create index works_person_idx on hopper.works (person_id);

-- Views
create or replace view hopper.note_cards as
 select id, title, format, created_at, is_locked, archived,
   case
     when format in ('bookmark','reference','component','image') or coalesce(trim(body), '') = ''
       then coalesce(nullif(summary, ''), left(body, 220))
     else left(body, 220)
   end as excerpt,
   (select a.storage_path from hopper.attachments a where a.note_id = n.id and coalesce(a.image_role, '') not in ('inline', 'state') limit 1) as image_path,
   (select l.thumbnail_url from hopper.note_links l where l.note_id = n.id and l.thumbnail_url is not null limit 1) as link_thumb,
   (select l.url from hopper.note_links l where l.note_id = n.id limit 1) as link_url,
   (select array_agg(p.name) from hopper.note_projects np join hopper.projects p on p.id = np.project_id where np.note_id = n.id) as projects,
   pinned, keep_color, lock_source, deleted_at
 from hopper.notes n;
-- New columns can only be appended at the end of this view.

-- The only door to note content for AI work: locked notes never pass through it.
create or replace view hopper.notes_for_ai as
 select id, source, title, body, list_items, created_at, edited_at, archived, pinned,
   keep_labels, format, period, summary, confidence, cull_candidate, tagged_at, reviewed,
   aesthetics, why_saved, anti_reference, set_read, medium, borrow, medium_inferred, borrow_inferred, capture_log
 from hopper.notes
 where is_locked = false and deleted_at is null;

-- Look back (HOP-19, 20261210162530_hopper_look_back): a daily round of old notes, and the digest's themed batch.
create table hopper.note_reviews (
  note_id uuid primary key references hopper.notes(id) on delete cascade,
  kept integer not null default 0,           -- times kept in a round
  due_at timestamptz,                        -- not shown again before this (Keep: 28, 70, 182, then 365 days)
  last_shown_at timestamptz,
  last_answer text check (last_answer in ('keep', 'forget')),
  answered_at timestamptz,
  digest_at timestamptz                      -- last in the Monday digest's look_back batch
);
create table hopper.review_rounds (
  day date primary key,                      -- London date
  note_ids uuid[] not null,
  answers jsonb not null default '{}'::jsonb, -- { "<note id>": { a, kept, due_at, last_answer, answered_at } }, for Undo
  made_at timestamptz not null default now()
);
-- function hopper.passage_source(p_note uuid) returns text (the work a passage is from, else the note itself)
-- function hopper.review_pick(p_n integer default 10, p_min_age interval default '30 days') returns setof uuid

-- Work Claude made from Hopper (HOP-80, 16 Dec 2026): a link back to the notes and project it came from.
create table hopper.artifacts (
  id uuid not null default gen_random_uuid() primary key,
  url text not null unique,                  -- http or https
  kind text not null,                        -- wireframe, mockup, prototype, brief, design-md, doc, deck, other
  title text not null,                       -- up to 120 characters
  about text,                                -- one line, up to 400 characters
  project_id uuid references hopper.projects(id) on delete set null,
  made_by text not null default 'claude',
  embedding extensions.vector(384),          -- gte-small of title and about
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table hopper.artifact_notes (
  artifact_id uuid not null references hopper.artifacts(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (artifact_id, note_id)
);

-- How a study's references compare (HOP-75, 1 Jan 2027): Claude's marks, counted by hopper-api.
create table hopper.study_comparisons (
  id uuid not null default gen_random_uuid() primary key,
  project_id uuid not null references hopper.projects(id) on delete cascade,
  lens text not null,                        -- what was compared, up to 80 characters
  baseline_note uuid references hopper.notes(id) on delete set null,  -- set apart, left out of the counts
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index study_comparisons_lens_idx on hopper.study_comparisons (project_id, lower(lens));

create table hopper.study_patterns (
  id uuid not null default gen_random_uuid() primary key,
  comparison_id uuid not null references hopper.study_comparisons(id) on delete cascade,
  position int not null,
  pattern text not null                      -- up to 120 characters
);

create table hopper.study_marks (
  pattern_id uuid not null references hopper.study_patterns(id) on delete cascade,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  mark text not null,                        -- yes, no, unclear
  seen text not null,                        -- what decides it, up to 200 characters
  primary key (pattern_id, note_id)
);

-- Claude's edits to notes, kept so they can be undone (HOP-119), and pictures Claude sends from a chat, waiting to go on
-- a note (HOP-120).
create table hopper.note_edits (
  id bigint generated always as identity primary key,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  changes jsonb not null,                      -- { title | body | why_saved: { before, after } }, changed fields only
  at timestamptz not null default now(),
  undone_at timestamptz
);
create index note_edits_note_idx on hopper.note_edits (note_id, id desc);
create index note_edits_at_idx on hopper.note_edits (at);

create table hopper.image_uploads (
  id uuid primary key default gen_random_uuid(),
  token_sha256 text not null unique,
  made_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  uploaded_at timestamptz,
  storage_path text,
  mime text,
  width integer,
  height integer,
  content_sha256 text,
  used_at timestamptz                          -- when it went onto a note
);

alter table hopper.note_edits enable row level security;
alter table hopper.image_uploads enable row level security;
revoke all on hopper.note_edits, hopper.image_uploads from public, anon, authenticated;

-- Functions

-- The reference model: medium inferred from what arrived, for every capture route, marked inferred
-- (see 20261128150000_hopper_medium_borrow for the bodies). A stated medium is never overwritten.
-- trigger note_links_infer_medium after insert on hopper.note_links -> hopper.medium_from_link()
-- trigger attachments_infer_medium after insert on hopper.attachments -> hopper.medium_from_image()

-- Book pages waiting for hopper-book, and the sweep (bodies in 20261203180000_hopper_book_pages).
-- function hopper.lists_waiting() returns setof uuid (book-list notes to read, 20261209183000);
-- function hopper.blurbs_waiting() returns setof uuid (books with no blurb, or a changed count of notes, 20261209210000);
-- function hopper.books_waiting() returns setof uuid; function hopper.book_sweep() returns bigint (off unless settings.auto_book = 'on')
-- Other images waiting for their words to be read, and the sweep (bodies in 20261204120000_hopper_image_words).
-- function hopper.words_waiting() returns setof uuid; function hopper.words_sweep() returns bigint (off unless settings.auto_words = 'on')
-- function hopper.motion_waiting() returns setof uuid; function hopper.motion_sweep() returns bigint (off unless settings.auto_motion = 'on')
-- Pictures waiting for a look vector, and the sweep (bodies in 20261208183000_hopper_look_vectors).
-- function hopper.looks_waiting(p_limit int) returns table (attachment_id, note_id, storage_path); function hopper.look_sweep() returns bigint (off unless settings.auto_look = 'on')
-- Pictures waiting for a grid thumbnail, thumbnails nothing points at, and the sweep (bodies in 20261211090000_hopper_thumbnails).
-- function hopper.thumbs_waiting(p_limit int) returns table (attachment_id, storage_path, mime, bytes); function hopper.thumbs_orphaned(p_limit int) returns table (name);
-- function hopper.thumb_sweep() returns bigint (off unless settings.auto_thumbs = 'on')
-- Captured pages waiting for their sections, and the sweep (bodies in 20261226083710_hopper_page_sections).
-- Typeface identification waiting, and its sweep (bodies in 20261226230000_hopper_type_read).
-- function hopper.typefaces_waiting() returns setof uuid; function hopper.type_sweep() returns bigint (off unless settings.auto_type = 'on')
-- function hopper.sections_waiting() returns setof uuid; function hopper.sections_sweep() returns bigint (off unless settings.auto_sections = 'on')
-- Captured pages waiting to be recorded, clips nothing points at, and the sweep (bodies in 20261226113345_hopper_page_scroll).
-- function hopper.scrolls_waiting() returns setof uuid; function hopper.scrolls_orphaned() returns table (name); function hopper.scroll_sweep() returns bigint (off unless settings.auto_scrolls = 'on')
-- The monthly recapture sweep (body in the hopper_monthly_recapture migration): function hopper.recapture_sweep() returns bigint
-- (off unless settings.auto_recapture = 'on'; cron hopper-recapture-sweep every 3 minutes on the 1st and 2nd of the month).

-- HOP-61 and book pages: locking a note drops its video summaries and what hopper-book wrote, as it drops the note's own summary and embedding.
create or replace function hopper.clear_ai_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then
    update hopper.note_links set transcript_summary = null, transcript_model = null where note_id = new.id;
    update hopper.attachments set text_in_image = null, book_read = null where note_id = new.id and book_read is not null;
    update hopper.attachments set text_in_image = null, text_read = null where note_id = new.id and text_read is not null;
    update hopper.attachments set type_read = null where note_id = new.id and type_read is not null;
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
create trigger notes_clear_ai_on_lock after update of is_locked on hopper.notes
  for each row execute function hopper.clear_ai_on_lock();

-- Locking a note drops its set read (before the update, so the row is written once).
create or replace function hopper.clear_set_read_on_lock() returns trigger
  language plpgsql set search_path to ''
as $$
begin
  if new.is_locked and not old.is_locked then new.set_read := null; end if;
  return new;
end
$$;
drop trigger if exists notes_clear_set_read_on_lock on hopper.notes;
create trigger notes_clear_set_read_on_lock before update of is_locked on hopper.notes
  for each row execute function hopper.clear_set_read_on_lock();

-- Notes waiting for a set read: unlocked, cleared by the tagger, two or more of their own images (or page figures),
-- every one already read on its own, and no set read yet or one made from a different number of images.
create or replace function hopper.sets_waiting() returns setof uuid
  language sql stable set search_path to ''
as $$
  select n.id from hopper.notes_for_ai n
  join hopper.attachments a on a.note_id = n.id and a.storage_path is not null and (a.image_role is null or a.image_role = 'figure')
  where n.tagged_at is not null
  group by n.id, n.set_read
  having count(*) >= 2 and bool_and(a.design_read is not null)
     and (n.set_read is null or coalesce((n.set_read->>'n')::int, 0) <> least(count(*), 8))
$$;

-- Calls a hopper-* edge function from the database via pg_net, using the Vault secret.
create or replace function hopper.call_fn(p_slug text, p_body jsonb, p_timeout_ms integer default 150000)
 returns bigint language plpgsql security definer set search_path to ''
as $function$
declare tok text; rid bigint;
begin
  if p_slug not like 'hopper-%' then raise exception 'only hopper functions'; end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'hopper_invoke_token';
  select net.http_post(
    url := 'https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/' || p_slug,
    body := p_body,
    headers := jsonb_build_object('content-type', 'application/json', 'x-hopper-token', tok),
    timeout_milliseconds := p_timeout_ms) into rid;
  return rid;
end $function$;

-- One tick of the embedding job (pg_cron 'hopper-embed', every 20 seconds).
-- Unschedules itself when nothing is left or after embed_stop_after.
create or replace function hopper.embed_tick()
 returns void language plpgsql security definer set search_path to ''
as $function$
declare last_rid bigint; last_at timestamptz; stop_after timestamptz; remaining int; rid bigint;
begin
  select value::timestamptz into stop_after from hopper.settings where key = 'embed_stop_after';
  select count(*) into remaining from hopper.notes n
   where not n.is_locked and n.tagged_at is not null
     and not exists (select 1 from hopper.note_embeddings e where e.note_id = n.id);
  if remaining = 0 or (stop_after is not null and now() > stop_after) then
    perform cron.unschedule('hopper-embed');
    return;
  end if;
  select value::bigint into last_rid from hopper.settings where key = 'embed_last_rid';
  select value::timestamptz into last_at from hopper.settings where key = 'embed_last_at';
  if last_rid is not null
     and not exists (select 1 from net._http_response where id = last_rid)
     and last_at > now() - interval '3 minutes' then
    return;
  end if;
  rid := hopper.call_fn('hopper-embed', '{"limit":4}'::jsonb, 140000);
  insert into hopper.settings (key, value) values ('embed_last_rid', rid::text), ('embed_last_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $function$;

-- Safety check run on every insert: locks notes that look like secrets or ID numbers.
create or replace function hopper.pattern_check(p_title text, p_body text, p_list jsonb)
 returns text language plpgsql immutable set search_path to ''
as $function$
declare
  t text := coalesce(p_title,'') || E'\n' || coalesce(p_body,'') || E'\n' || coalesce(p_list::text,'');
  b text := btrim(coalesce(p_body,''));
begin
  if t ~ '(github_pat_|ghp_[A-Za-z0-9]{20,}|sk-ant-|\msk-[A-Za-z0-9]{32,}|xox[bp]-[A-Za-z0-9-]{10,})' then return 'access token or API key'; end if;
  if t ~* '(authorization\s*:|bearer\s+[A-Za-z0-9._-]{20,}|apikey\s*[:=])' then return 'request with credentials'; end if;
  if t ~* '\m(pass(word|code|phrase)?|pwd|pw|username|user name|login)\M\s*[:=-]' then return 'password or login'; end if;
  if t ~* '(recovery|backup) (code|key|phrase)|seed phrase' then return 'recovery code'; end if;
  if t ~ '(^|[^0-9])([0-9][ -]?){15,16}([^0-9]|$)' then return 'card-length number'; end if;
  if t ~* '(sort code|\miban\M|account (no|number))' or t ~ '\m[0-9]{2}-[0-9]{2}-[0-9]{2}\M' then return 'bank details'; end if;
  if t ~ '\m([A-Z0-9]{5}-){4}[A-Z0-9]{5}\M' then return 'licence key'; end if;
  if t ~* '(passport (no|number)|national insurance|\mni number|nhs number|driving licen[cs]e (no|number))'
     or t ~ '\m[A-CEGHJ-PR-TW-Z]{2} ?[0-9]{2} ?[0-9]{2} ?[0-9]{2} ?[A-D]\M' then return 'identity number'; end if;
  if t ~* '\m(pin|cvv|cvc|security code|door code|alarm code)\M\s*[:=-]?\s*[0-9]{3,}' then return 'PIN or security code'; end if;
  if b ~ '^[0-9]{4,6}$' then return 'bare short number'; end if;
  if b ~ '^[0-9 ]{9,16}$' then return 'bare long number'; end if;
  if length(b) between 6 and 60 and b !~* 'https?://' and array_length(regexp_split_to_array(b, '\s+'), 1) <= 4
     and b ~ '(^|\s)(?=\S*[A-Za-z])(?=\S*[0-9])\S*([!@#$%^&*]|[A-Za-z]{4,}[0-9]{2,})\S*(\s|$)' then return 'looks like a password'; end if;
  return null;
end $function$;

create or replace function hopper.pattern_lock()
 returns trigger language plpgsql set search_path to ''
as $function$
declare reason text;
begin
  if new.is_locked then return new; end if;
  reason := hopper.pattern_check(new.title, new.body, new.list_items);
  if reason is not null then
    new.is_locked := true; new.lock_source := 'pattern'; new.lock_reason := reason;
  end if;
  return new;
end $function$;

create trigger notes_pattern_lock before insert on hopper.notes
  for each row execute function hopper.pattern_lock();

-- Opens, searches and other MCP calls a week, by who did them. Age is how old the note was when it was opened
-- or pulled up by a search, so "older than 90 days" shows whether old saves come back.
create or replace view hopper.revisits_weekly as
  with ev as (
    select date_trunc('week', at)::date as week, actor, event, count(*)::int as events
    from hopper.ui_events where event in ('note_open', 'search', 'mcp_call')
    group by 1, 2, 3
  ),
  touched as (
    select e.at, e.actor, e.event, e.note_id from hopper.ui_events e where e.note_id is not null
    union all
    select e.at, e.actor, e.event, r.note_id from hopper.ui_events e, unnest(e.result_ids) as r(note_id)
  ),
  ages as (
    select date_trunc('week', t.at)::date as week, t.actor, t.event, t.note_id,
           extract(epoch from t.at - n.created_at) / 86400 as age_days
    from touched t join hopper.notes n on n.id = t.note_id
  ),
  ag as (
    select week, actor, event, count(distinct note_id)::int as notes,
           round(percentile_cont(0.5) within group (order by age_days))::int as median_age_days,
           count(distinct note_id) filter (where age_days > 90)::int as notes_older_than_90_days
    from ages group by 1, 2, 3
  )
  select ev.week, ev.actor, ev.event, ev.events, coalesce(ag.notes, 0) as notes, ag.median_age_days,
         coalesce(ag.notes_older_than_90_days, 0) as notes_older_than_90_days
  from ev left join ag using (week, actor, event);

-- HOP-86: saving pages of a book marks it Reading (only pages saved in the last 60 days; To read or no status only).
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
create trigger note_works_reading_from_pages after insert or update of added_by on hopper.note_works
  for each row execute function hopper.reading_from_pages();
