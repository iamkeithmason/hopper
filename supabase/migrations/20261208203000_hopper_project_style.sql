-- Project inks and icons (8 Dec 2026, Keith picked "A · Overprint"): each project prints a Phosphor duotone icon in one
-- of 16 Risograph inks. Hopper picks both when a project is made (Claude Haiku, from its name and description only);
-- Keith can change them. Null means not picked yet: the app falls back to a choice from the name.
alter table hopper.projects
  add column ink text check (ink is null or ink in ('blue', 'orange', 'green', 'teal', 'federal-blue', 'burgundy', 'purple',
    'bright-red', 'sunflower', 'flat-gold', 'hunter-green', 'brick', 'aqua', 'fluorescent-pink', 'medium-blue', 'marine-red')),
  add column icon text check (icon is null or icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
