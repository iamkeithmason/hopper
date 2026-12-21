import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";
import { changesSince, copyChanges, sameCopy, thinMeasure } from "../hopper-mcp/measured.ts";

// HOP-78 (21 Dec 2026): the monthly recapture of captured pages (benchmarks and the other pages kept with
// page_screenshot). Each page is measured again the way a capture measures it (the app's /api/shot, measure "type" and
// "motion", side by side): type, design tokens, words and motion. No screenshots are retaken and no model is called, so
// the run is free; Keith chose this light form over retaking screenshots with paid page reads. What changed since the
// page's last measurement is kept in hopper.page_recaptures (with the old measurement, for three months), and the new
// measurement replaces the old on the page's link. When every page of the month has been measured, the changes
// arrive as one Hopper note, "Benchmark changes, <month>".
//
// A page whose new measurement is much thinner than its last (a consent wall, a bot check, a failed load) keeps its
// old measurement and is listed as not measured. A voice read (HOP-108) is kept when the words are the same; when they
// changed it is dropped, and hopper-design reads the page again (Haiku, about half a penny a page).
//
// Body: { next: n }  measure the next n pages waiting this month (1 to 3, side by side); writes the month's note once
//                     none are left.
//       { ids: [note ids], write: false }  measure these notes' pages and answer with the changes, saving nothing.
//       { rescore: true }  compare this month's changed pages again from their kept old measurements (no measuring).
// Guarded by the hashed invoke token. Runs from the hopper-recapture-sweep cron on the 1st and 2nd of each month while
// settings.auto_recapture is on.

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 4 });
const URL_ = Deno.env.get("SUPABASE_URL")!;
const RECENT_DAYS = 7; // a page captured this recently was measured then, and is left for next month
const KEEP_BEFORE_MONTHS = 3;

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const monthName = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch (_) { return u; } };
const shortUrl = (u: string) => { try { const x = new URL(u); return (x.host.replace(/^www\./, "") + x.pathname).replace(/\/$/, ""); } catch (_) { return u; } };

async function measure(url: string, kind: "type" | "motion", cfg: { shot_url: string; tok: string }) {
  try {
    const r = await fetch(cfg.shot_url, { method: "POST", signal: AbortSignal.timeout(75000),
      headers: { "content-type": "application/json", "x-shot-token": cfg.tok }, body: JSON.stringify({ url, measure: kind }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: String(j?.error ?? `measuring failed (${r.status})`).slice(0, 200) };
  } catch (e) {
    return { error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

// What changed between two measurements of a page (either half may be missing).
function compare(oldType: any, newType: any, oldMotion: any, newMotion: any) {
  const changes: string[] = [];
  if (newType && oldType) {
    changes.push(...changesSince({ type: oldType, tokens: oldType.at_1440?.tokens }, { type: newType, tokens: newType.at_1440?.tokens }));
    changes.push(...copyChanges(oldType.at_1440?.copy, newType.at_1440?.copy));
  }
  if (newMotion && oldMotion && !oldMotion.error) changes.push(...changesSince({ motion: oldMotion }, { motion: newMotion }));
  return changes;
}

// The month's changed pages compared again from their kept old measurements (after the comparison rules change),
// before the month's note is written. Nothing is measured.
async function rescore(cycle: string) {
  const rows = await sql`select r.link_id, r.before, l.type_scale, l.motion from hopper.page_recaptures r
                         join hopper.note_links l on l.id = r.link_id
                         where r.cycle = ${cycle} and r.outcome = 'changed' and r.before is not null`;
  let still = 0;
  for (const r of rows as any[]) {
    const b = r.before ?? {};
    const changes = compare(b.type_scale ?? null, b.type_scale ? r.type_scale : null, b.motion ?? null, b.motion ? r.motion : null);
    if (changes.length) still++;
    await sql`update hopper.page_recaptures set changes = ${sql.json(changes)}, outcome = ${changes.length ? "changed" : "same"},
                before = ${changes.length ? sql.json(b) : null} where link_id = ${r.link_id} and cycle = ${cycle}`;
  }
  return { rescored: rows.length, still_changed: still };
}

// One page: measure, compare, and (when write) replace the link's measurements and record the outcome.
async function one(p: any, cfg: { shot_url: string; tok: string }, write: boolean) {
  const [t, m] = await Promise.all([measure(p.url, "type", cfg), measure(p.url, "motion", cfg)]);
  const oldType = p.type_scale, oldMotion = p.motion;
  let newType = t?.type_scale ?? null;
  const newMotion = !m?.error && m?.motion ? m.motion : null;
  const problems: string[] = [];
  if (t?.error || !newType) { problems.push(`type: ${t?.error ?? "no reading"}`); newType = null; }
  else {
    const thin = thinMeasure(oldType, newType);
    if (thin) { problems.push(`type: ${thin}, so the last measurement is kept`); newType = null; }
  }
  if (!newMotion) problems.push(`motion: ${m?.error ?? "no reading"}`);

  const changes = compare(oldType, newType, oldMotion, newMotion);
  const first = (newType && !oldType) || (newMotion && !oldMotion);
  const outcome = !newType && !newMotion ? "failed" : changes.length ? "changed" : first ? "first" : "same";

  // The voice read stays with words that haven't changed; otherwise hopper-design reads the page again.
  if (newType) {
    const oldVoice = oldType?.at_1440?.voice_read;
    if (oldVoice && sameCopy(oldType?.at_1440?.copy, newType.at_1440?.copy)) newType.at_1440.voice_read = oldVoice;
    newType.recaptured_at = new Date().toISOString();
  }
  if (write) {
    if (newType) await sql`update hopper.note_links set type_scale = ${sql.json(newType)} where id = ${p.id}`;
    if (newMotion) await sql`update hopper.note_links set motion = ${sql.json(newMotion)} where id = ${p.id}`;
    const before = changes.length ? { type_scale: newType ? oldType : undefined, motion: newMotion ? oldMotion : undefined } : null;
    await sql`update hopper.page_recaptures set outcome = ${outcome}, changes = ${sql.json(changes)},
                problems = ${problems.length ? sql.json(problems) : null}, before = ${before ? sql.json(before) : null}, measured_at = now()
              where link_id = ${p.id} and cycle = ${p.cycle}`;
  }
  return { url: p.url, note_id: p.note_id, outcome, changes, problems: problems.length ? problems : undefined };
}

// The month's note: what changed, page by page, then what couldn't be measured. Saved through hopper-api like a note
// Claude saves, so it is tagged and filed like any other.
async function writeSummary(cycle: string, token: string) {
  const [claim] = await sql`insert into hopper.recapture_runs (cycle) values (${cycle}) on conflict (cycle) do nothing returning cycle`;
  if (!claim) return null;
  const rows = await sql`
    select r.url, r.outcome, r.changes, r.problems, nullif(n.title, '') as title
    from hopper.page_recaptures r join hopper.notes_for_ai n on n.id = r.note_id
    where r.cycle = ${cycle} order by coalesce(nullif(n.title, ''), r.url), r.url`;
  const count = (o: string) => rows.filter((r: any) => r.outcome === o).length;
  const month = monthName(new Date(cycle));
  const name = (r: any) => `${r.title ? `${r.title} ` : ""}(${shortUrl(r.url)})`;
  const lines = [
    `Hopper measured ${rows.length} captured pages again for ${month}: type, motion, design tokens and words. No new screenshots were taken.`,
    "",
    [`Changed: ${count("changed")}`, `the same: ${count("same")}`, count("first") && `measured for the first time: ${count("first")}`,
      count("failed") && `not measured: ${count("failed")}`, count("recent") && `captured in the last week, so left for next month: ${count("recent")}`]
      .filter(Boolean).join(", ") + ".",
  ];
  const changed = rows.filter((r: any) => r.outcome === "changed");
  if (changed.length) {
    lines.push("", "What changed");
    for (const r of changed) {
      lines.push("", name(r));
      for (const c of r.changes ?? []) lines.push(`- ${c}`);
    }
  }
  const firsts = rows.filter((r: any) => r.outcome === "first");
  if (firsts.length) lines.push("", "Measured for the first time", ...firsts.map((r: any) => `- ${name(r)}`));
  const failed = rows.filter((r: any) => r.outcome === "failed" || (r.problems ?? []).length);
  if (failed.length) {
    lines.push("", "Not measured, or only in part");
    for (const r of failed) lines.push(`- ${name(r)}: ${(r.problems ?? ["no reason given"]).join("; ")}`);
  }
  const recent = rows.filter((r: any) => r.outcome === "recent");
  if (recent.length) lines.push("", "Captured in the last week, so left for next month", ...recent.map((r: any) => `- ${name(r)}`));
  const same = rows.filter((r: any) => r.outcome === "same");
  if (same.length) lines.push("", "The same as last time", `- ${[...new Set(same.map((r: any) => r.title || host(r.url)))].join(", ")}`);
  lines.push("", "Ask Claude for a page's measurements with Hopper's get_reference (role type, motion, tokens or text) to see the new values in full.");

  const res = await fetch(`${URL_}/functions/v1/hopper-api`, {
    method: "POST", headers: { "content-type": "application/json", "x-hopper-token": token },
    body: JSON.stringify({ action: "capture", source: "assistant", title: `Benchmark changes, ${month}`, text: lines.join("\n").slice(0, 60000) }),
  });
  const j = await res.json().catch(() => ({}));
  const id = j?.saved?.id ?? null;
  if (!id) {
    await sql`delete from hopper.recapture_runs where cycle = ${cycle}`; // let the next run try again
    return { error: `note not saved (${res.status} ${JSON.stringify(j).slice(0, 200)})` };
  }
  await sql`update hopper.recapture_runs set note_id = ${id}, written_at = now() where cycle = ${cycle}`;
  // The old measurements are kept for three months, then let go (they are large).
  await sql`update hopper.page_recaptures set before = null
            where before is not null and cycle < (${cycle}::date - make_interval(months => ${KEEP_BEFORE_MONTHS}))`;
  return { note_id: id, pages: rows.length, changed: changed.length };
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get("x-hopper-token") ?? "";
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    if ((await sha256(token)) !== want) return new Response("forbidden", { status: 403 });
    const body = await req.json().catch(() => ({}));
    const [cfg] = await sql<{ shot_url: string; tok: string }[]>`select (select value from hopper.settings where key = 'shot_url') as shot_url,
      (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
    if (!cfg?.shot_url || !cfg?.tok) return json({ error: "page measuring isn't set up (shot_url / hopper_shot_token)" }, 500);
    const [{ cycle }] = await sql`select to_char(date_trunc('month', now() at time zone 'utc'), 'YYYY-MM-DD') as cycle`;

    if (body.rescore === true) return json({ cycle, ...(await rescore(cycle)) });

    // A dry run on chosen notes: measure and compare, write nothing.
    if (Array.isArray(body.ids)) {
      const ids = body.ids.map(String).slice(0, 3);
      const pages = await sql`select l.id, l.note_id, l.url, l.type_scale, l.motion, ${cycle}::date as cycle
                              from hopper.note_links l join hopper.notes_for_ai n on n.id = l.note_id
                              where l.note_id = any(${ids}::uuid[]) and l.captured_on is not null order by l.url limit 3`;
      const out = await Promise.all(pages.map((p: any) => one(p, cfg, false)));
      return json({ cycle, write: false, results: out });
    }

    // Pages captured in the last week are recorded as "recent" without measuring. The rest are claimed (a claim more
    // than ten minutes old was a run that died, and is taken again), so runs side by side never measure a page twice.
    await sql`insert into hopper.page_recaptures (link_id, note_id, url, cycle, outcome)
              select l.id, l.note_id, l.url, ${cycle}::date, 'recent'
              from hopper.note_links l join hopper.notes_for_ai n on n.id = l.note_id
              where l.captured_on is not null
                and l.captured_on > current_date - ${RECENT_DAYS}::int
              on conflict (link_id, cycle) do nothing`;
    const next = Math.max(1, Math.min(Number(body.next) || 1, 3));
    const claimed = await sql`
      with pick as (
        select l.id, l.note_id, l.url from hopper.note_links l join hopper.notes_for_ai n on n.id = l.note_id
        where l.captured_on is not null
          and not exists (select 1 from hopper.page_recaptures r where r.link_id = l.id and r.cycle = ${cycle}::date
                            and not (r.outcome = 'measuring' and r.measured_at < now() - interval '10 minutes'))
        order by l.url limit ${next})
      insert into hopper.page_recaptures (link_id, note_id, url, cycle, outcome)
      select id, note_id, url, ${cycle}::date, 'measuring' from pick
      on conflict (link_id, cycle) do update set outcome = 'measuring', measured_at = now()
        where hopper.page_recaptures.outcome = 'measuring' and hopper.page_recaptures.measured_at < now() - interval '10 minutes'
      returning link_id`;
    const ids = claimed.map((c: any) => c.link_id);
    const pages = ids.length ? await sql`select l.id, l.note_id, l.url, l.type_scale, l.motion, ${cycle}::date as cycle
                                         from hopper.note_links l where l.id = any(${ids}::uuid[])` : [];
    const results = await Promise.all(pages.map((p: any) => one(p, cfg, true).catch(async (e) => {
      await sql`update hopper.page_recaptures set outcome = 'failed', problems = ${sql.json([String(e).slice(0, 200)])}, measured_at = now()
                where link_id = ${p.id} and cycle = ${p.cycle}`;
      return { url: p.url, outcome: "failed", error: String(e).slice(0, 200) };
    })));

    const [{ left, measuring }] = await sql`
      select count(*) filter (where r.link_id is null)::int as left, count(*) filter (where r.outcome = 'measuring')::int as measuring
      from hopper.note_links l join hopper.notes_for_ai n on n.id = l.note_id
      left join hopper.page_recaptures r on r.link_id = l.id and r.cycle = ${cycle}::date
      where l.captured_on is not null`;
    const summary = !left && !measuring ? await writeSummary(cycle, token) : null;
    return json({ cycle, measured: results.length, left, measuring, results, summary });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
