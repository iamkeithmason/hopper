-- HOP-119 (26 Dec 2026): Claude can edit a saved note's title, text and why-saved line when Keith asks. note_edits keeps
-- what each edit changed, before and after, so it can be undone while those words still read as Claude left them.
-- HOP-120: image_uploads holds the one-time addresses hopper-mcp hands Claude to send a picture to. The address's token
-- is kept only as a sha256, works once and for 15 minutes; hopper-api moves the picture onto a note, and the nightly bin
-- job clears what nobody attached within a day. Both are read and written by the edge functions only.

create table if not exists hopper.note_edits (
  id bigint generated always as identity primary key,
  note_id uuid not null references hopper.notes(id) on delete cascade,
  changes jsonb not null,                      -- { title | body | why_saved: { before, after } }, changed fields only
  at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists note_edits_note_idx on hopper.note_edits (note_id, id desc);
create index if not exists note_edits_at_idx on hopper.note_edits (at);

create table if not exists hopper.image_uploads (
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

-- The nightly bin job also runs when only uploads need clearing.
create or replace function hopper.bin_tick()
 returns bigint language plpgsql security definer set search_path to ''
as $function$
begin
  if not exists (select 1 from hopper.notes where deleted_at < now() - interval '7 days')
     and not exists (select 1 from hopper.image_uploads where made_at < now() - interval '1 day') then return null; end if;
  return hopper.call_fn('hopper-api', '{"action":"empty_bin"}'::jsonb, 120000);
end $function$;
