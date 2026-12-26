-- HOP-121 (Library): how a saved design feels, as a fixed list of ten that only Keith changes, and on each picture
-- the feels it has. The list and its one-line meanings are what the sort (hopper-design, a text-only Haiku call) is
-- given, and what the Library shows, so changing a line here changes both. Nothing existing is changed.
create table hopper.feels (
  name text primary key,
  description text not null,
  position integer not null unique
);
alter table hopper.feels enable row level security;
revoke all on hopper.feels from public, anon, authenticated;

insert into hopper.feels (position, name, description) values
  (1, 'Old-world', 'From another century, or made to look it: antique, archival, heritage, vintage print.'),
  (2, 'Crafted', 'Made by hand, or as if: drawn, carved, printed by letterpress, ornamented.'),
  (3, 'Warm', 'Welcoming and human: cosy, earthy, gentle, approachable.'),
  (4, 'Quiet', 'Spare and hushed, where the calm itself is the point: understated, still, unhurried.'),
  (5, 'Scholarly', 'Bookish and considered: literary, editorial, a library or a gallery.'),
  (6, 'Refined', 'Elegant and polished: poised, premium, luxurious.'),
  (7, 'Confident', 'Loud and sure of itself: bold, high contrast, energetic.'),
  (8, 'Playful', 'Light-hearted: whimsical, cheeky, bright, toy-like.'),
  (9, 'Precise', 'Exact and technical: clean, functional, ordered, engineered.'),
  (10, 'Mystical', 'Otherworldly: mythic, sacred, arcane, nocturnal, brooding.');

alter table hopper.attachments add column if not exists feels text[];
alter table hopper.attachments add column if not exists feels_by text;
alter table hopper.attachments add constraint attachments_feels_by_check check (feels_by in ('hopper', 'keith'));
comment on column hopper.attachments.feels is 'Library: up to three names from hopper.feels, the lead first; {} is sorted and none fits, null is not sorted yet';
comment on column hopper.attachments.feels_by is 'who chose them: hopper (the sort) or keith, whose choice the sort never changes';
create index if not exists attachments_feels_idx on hopper.attachments using gin (feels);
