-- Videos from saved posts (4 Dec 2026). An X post's video or GIF is kept as one of the note's images (its poster
-- frame, so the tagger and the design read see it) with the clip itself beside it in Storage. The app plays the clip
-- in the poster's place. video_loops marks GIFs, which X serves as silent MP4s: they loop like a GIF.
alter table hopper.attachments
  add column if not exists video_path text,
  add column if not exists video_ms integer,
  add column if not exists video_loops boolean not null default false;
