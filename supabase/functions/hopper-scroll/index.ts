import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";
import { createClient } from "npm:@supabase/supabase-js@2";

// Scroll recordings of captured pages (HOP-122, 26 Dec 2026), for the Library's page player. The Vercel app's /api/record
// films a steady scroll down the live page and puts the MP4 straight into Storage through a signed upload address made
// here, so it never holds a storage key. One page a call: a tall page takes over a minute. No model sees anything here.
// The clip is of the site as it is today, which can differ from the picture Keith saved; the app says so when it does.
//
// Body: { next: 1 }          the next page waiting (hopper.scrolls_waiting(); the sweep's call); also clears orphaned clips
//       { link: id, sheet? } this page, again if it has a clip; sheet: true returns eight stills of it, to check by eye
// Guarded by the hashed invoke token. Runs from the hopper-scroll-sweep cron while settings.auto_scrolls is on.

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const storage = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).storage.from("hopper-images");
const VERSION = 1, EVERY = 0.5;

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

async function record(url: string, path: string, sheet: boolean) {
  const [c] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
    (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
  if (!c?.shot_url || !c?.tok) return { error: "recording isn't set up (shot_url / hopper_shot_token)" };
  const { data, error } = await storage.createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return { error: `could not sign: ${error?.message}` };
  const r = await fetch(String(c.shot_url).replace(/\/api\/shot$/, "/api/record"), { method: "POST", signal: AbortSignal.timeout(140000),
    headers: { "content-type": "application/json", "x-shot-token": c.tok }, body: JSON.stringify({ url, put: data.signedUrl, sheet }) });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.stored ? j : { error: String(j.error ?? `record ${r.status}`).slice(0, 200), moved: j.moved === true, sheet: j.sheet };
}

Deno.serve(async (req: Request) => {
  // On a cold start the runtime went to sleep while the first database connection was opening, and only woke when the caller
  // gave up (26 Dec 2026: four cold calls in a row; with a timer running, the same call answered in an eighth of a second).
  const awake = setInterval(() => {}, 250);
  try {
    const token = req.headers.get("x-hopper-token") ?? "";
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    if ((await sha256(token)) !== want) return new Response("forbidden", { status: 403 });
    // A body that can't be read is an error: it must never pass for "the next page".
    const body = await req.json().catch(() => null);
    if (!body?.next && !body?.link) return json({ error: "say next or link" }, 400);

    const orphans = body.next ? (await sql`select name from hopper.scrolls_orphaned() limit 50` as any[]).map((r) => r.name) : [];
    if (orphans.length) await storage.remove(orphans);

    const id = body.link ? String(body.link) : (await sql`select id from hopper.scrolls_waiting() id limit 1`)[0]?.id;
    const [l] = id ? await sql`select l.id, l.url from hopper.note_links l join hopper.notes n on n.id = l.note_id
                               where l.id = ${id} and not n.is_locked and n.deleted_at is null` : [];
    if (!l) return json({ recorded: 0, removed: orphans.length });

    // Counted as a failure before it starts, so a page that stops the recorder dead can't be tried every night for ever.
    await sql`update hopper.note_links set page_scroll = coalesce(page_scroll, '{}'::jsonb)
      || jsonb_build_object('failed', coalesce((page_scroll->>'failed')::int, 0) + 1, 'error', 'stopped part-way'::text) where id = ${l.id}`;
    // Each recording has its own name: a clip is cached for a year, so a new one can't share the old one's address.
    const path = `scrolls/${l.id}-${Date.now()}.mp4`;
    const r: any = await record(l.url, path, body.sheet === true).catch((e) => ({ error: String(e).slice(0, 200) }));
    if (r.error) {
      // An address that leads to another site won't come back: it stops waiting at once.
      await sql`update hopper.note_links set page_scroll = page_scroll || jsonb_build_object('error', ${r.error}::text)
        || case when ${r.moved === true} then '{"failed": 3}'::jsonb else '{}'::jsonb end where id = ${l.id}`;
      return json({ recorded: 0, id: l.id, url: l.url, ...r });
    }
    const clip = { v: VERSION, path, at: new Date().toISOString(), seconds: r.seconds, height: r.height, reached: r.reached, complete: r.complete, track: r.track, every: EVERY, bytes: r.bytes };
    const kept = await sql`update hopper.note_links set page_scroll = ${sql.json(clip)} where id = ${l.id} returning id`;
    if (!kept.length) await storage.remove([path]);
    const [{ left }] = await sql`select count(*)::int as left from hopper.scrolls_waiting()`;
    return json({ recorded: kept.length, id: l.id, url: l.url, ...clip, slowdown: r.slowdown, cards: r.cards, overlays: r.overlays, timings: r.timings, sheet: r.sheet, removed: orphans.length, left });
  } catch (e) {
    return json({ error: String(e).slice(0, 300) }, 500);
  } finally { clearInterval(awake); }
});
