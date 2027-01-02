-- 2 Jan 2027: the smart boards (boards home, search, hopper-mcp's boards) need only each picture's kind, but read it from
-- the whole design_read, so Postgres opened every picture's full read each time: 0.3 s on average, 4 s at worst, and
-- growing with each save. This keeps the kind in a small column of its own. Postgres fills it and keeps it in step with
-- design_read, so nothing writes to it. Adding it rewrites the table (6 MB), which locks it for a moment.
alter table hopper.attachments
  add column if not exists read_kind text generated always as (design_read->>'kind') stored;
