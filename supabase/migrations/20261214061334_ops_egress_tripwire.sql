-- Egress tripwire (14 Dec 2026). The org's 5 GB free egress quota is shared by every project in it (Stromata, which
-- also holds Hopper and Hord, and Paideia). A bulk import on 7 Dec used it up and the org froze, taking Stromata down.
-- A daily scheduled Claude task measures yesterday's egress from the logs, writes one row per project here, and warns
-- Keith when the billing cycle passes about 3.5 GB or a single day passes about 500 MB. The logs keep 7 days on Pro and
-- 1 day on Free, so this table is the month's memory. Runbook: ops/egress-tripwire.md.

create schema if not exists ops;
revoke all on schema ops from anon, authenticated;

-- One row per UTC day per project. Bytes are Storage responses with a content length (edge_logs); Database (REST) and
-- Edge Function responses carry no length in the logs, so they are counted as requests only.
create table if not exists ops.egress_daily (
  day date not null,
  project text not null,
  uncached_bytes bigint not null default 0,
  cached_bytes bigint not null default 0,
  storage_requests int not null default 0,
  api_requests int not null default 0,
  function_requests int not null default 0,
  partial boolean not null default false,
  measured_at timestamptz not null default now(),
  primary key (day, project)
);
alter table ops.egress_daily enable row level security;

-- One row: the billing cycle's anchor date (any past cycle start) and the warning lines.
create table if not exists ops.egress_settings (
  id boolean primary key default true check (id),
  cycle_anchor date not null,
  warn_cycle_gb numeric not null default 3.5,
  warn_day_mb numeric not null default 500
);
alter table ops.egress_settings enable row level security;
insert into ops.egress_settings (cycle_anchor) values ('2026-12-13') on conflict (id) do nothing;

-- The day's verdict. Cached and uncached egress have separate 5 GB quotas on Free, so each is checked on its own.
-- GB here is 10^9 bytes, a touch stricter than the 2^30 Supabase may use.
create or replace view ops.egress_summary as
with s as (select * from ops.egress_settings),
cyc as (
  select (select max(d)::date from generate_series(s.cycle_anchor::timestamp, current_date::timestamp, interval '1 month') d)
         as cycle_start, s.*
  from s
),
days as (
  select day, sum(uncached_bytes) u, sum(cached_bytes) c, sum(storage_requests) sr, sum(api_requests) ar,
         sum(function_requests) fr
  from ops.egress_daily group by day
),
agg as (
  select cyc.cycle_start, cyc.warn_cycle_gb, cyc.warn_day_mb,
    coalesce(sum(d.u) filter (where d.day >= cyc.cycle_start), 0) cycle_uncached,
    coalesce(sum(d.c) filter (where d.day >= cyc.cycle_start), 0) cycle_cached,
    count(d.day) filter (where d.day >= cyc.cycle_start) days_counted,
    max(d.day) last_day,
    coalesce(avg(d.u + d.c) filter (where d.day > (select max(day) from days) - 7), 0) avg7
  from cyc left join days d on true
  group by cyc.cycle_start, cyc.warn_cycle_gb, cyc.warn_day_mb
)
select a.cycle_start,
  (a.cycle_start + interval '1 month')::date as cycle_end,
  a.days_counted,
  round(a.cycle_uncached / 1e9, 2) as cycle_uncached_gb,
  round(a.cycle_cached / 1e9, 2) as cycle_cached_gb,
  a.last_day,
  round(coalesce(l.u, 0) / 1e6) as last_day_uncached_mb,
  round(coalesce(l.c, 0) / 1e6) as last_day_cached_mb,
  l.sr as last_day_storage_requests, l.ar as last_day_api_requests, l.fr as last_day_function_requests,
  round(a.avg7 / 1e6) as avg7_mb,
  round(a.avg7 * 30 / 1e9, 2) as projected_30d_gb,
  array_remove(array[
    case when a.cycle_uncached / 1e9 > a.warn_cycle_gb then 'cycle uncached egress past ' || a.warn_cycle_gb || ' GB' end,
    case when a.cycle_cached / 1e9 > a.warn_cycle_gb then 'cycle cached egress past ' || a.warn_cycle_gb || ' GB' end,
    case when coalesce(l.u + l.c, 0) / 1e6 > a.warn_day_mb then 'yesterday past ' || a.warn_day_mb || ' MB' end
  ], null) as reasons
from agg a
left join days l on l.day = a.last_day;

revoke all on all tables in schema ops from anon, authenticated;
