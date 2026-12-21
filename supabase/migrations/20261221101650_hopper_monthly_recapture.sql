-- HOP-78 (21 Dec 2026): the monthly recapture of captured pages (benchmarks and other pages kept with page_screenshot).
-- hopper-recapture measures each page again (type, design tokens, words, motion; no screenshots, no model), keeps what
-- changed here, replaces the link's measurements, and when the month's pages are done saves one note of the changes.

-- One row per page per month. outcome: measuring (claimed by a run), changed, same, first (measured for the first
-- time), failed (no usable measurement; the old one is kept), recent (captured in the last week, left for next month).
-- before holds the replaced measurements of a changed page, for three months.
create table if not exists hopper.page_recaptures (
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
create index if not exists page_recaptures_cycle_idx on hopper.page_recaptures (cycle, outcome);
alter table hopper.page_recaptures enable row level security;

-- One row per month once its note of changes is written (the row is the claim, so the note is written once).
create table if not exists hopper.recapture_runs (
  cycle date primary key,
  note_id uuid references hopper.notes(id) on delete set null,
  written_at timestamptz
);
alter table hopper.recapture_runs enable row level security;

-- The sweep: on the 1st and 2nd of each month, while settings.auto_recapture is on and the month's note isn't written,
-- one page every three minutes (each takes about a minute on the app's capture browser), so ~60 pages take about three hours.
create or replace function hopper.recapture_sweep() returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value from hopper.settings where key = 'auto_recapture'), 'off') <> 'on' then return null; end if;
  if exists (select 1 from hopper.recapture_runs where cycle = date_trunc('month', now() at time zone 'utc')::date) then return null; end if;
  return hopper.call_fn('hopper-recapture', jsonb_build_object('next', 1), 150000);
end $$;

insert into hopper.settings (key, value) values ('auto_recapture', 'on') on conflict (key) do nothing;

select cron.unschedule('hopper-recapture-sweep') where exists (select 1 from cron.job where jobname = 'hopper-recapture-sweep');
select cron.schedule('hopper-recapture-sweep', '2-59/3 * 1-2 * *', 'select hopper.recapture_sweep()');
