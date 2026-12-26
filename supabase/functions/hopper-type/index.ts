import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";
import { GATE_PROMPT, GATE_TOOL, isClear, isReadable, itemsFrom, JUDGE_PROMPT, JUDGE_TOOL, READ_PROMPT, READ_TOOL, settle, type Verdict, type Word } from "./label.ts";

// Typeface identification (HOP-118, 26 Dec 2026): the first follow-on action. hopper.follow_ons says which kinds of picture get
// which action once their design read is in; for 'typeface' the steps are:
//   1. gate: a picture that isn't lettering by kind (an illustration, a photograph) gets one cheap look (Haiku) first: is the
//      lettering part of the design, or a watermark or a caption? No ends it there.
//   2. read: Claude Opus finds up to three pieces of lettering, a test word and its box for each, and says type or drawn.
//   3. measure: the Vercel app sets each word in every Google Fonts family and ranks them by overlap (/api/faces, free).
//   4. judge: Opus compares the finalists letter by letter, unless one face is so far ahead that the measure settles it.
// Labels are confirmed, lookalike, unknown or drawn (label.ts), kept with the evidence and which rule ran in
// attachments.type_read = { v, read_at, why: { action, kind, gate }, lettering, usage, cost_usd }.
// Pictures come through hopper.notes_for_ai, so a locked or binned note's never reach a model, and the write re-checks the
// lock. The model is told nothing about the note: no title, text or reason for saving. Nothing goes to a font-matching site.
//
// Body (one of): { attachments: [...], write? } up to 2 by id, whatever their kind; { next: 1, write? } the sweep's call.
// write defaults to false (dry run). Guarded by the hashed invoke token.

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const BUCKET = "hopper-images", VERSION = 1, SIDE = 1568;
const GATE = "claude-haiku-5-5", EYE = "claude-opus-5-5";
const PRICE: Record<string, [number, number]> = { [GATE]: [0.1, 0.5], [EYE]: [4, 20] }; // US dollars per million tokens, in and out

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const picture = (data: string, mime = "image/jpeg") => ({ type: "image", source: { type: "base64", media_type: mime, data } });

type Spent = { model: string; in: number; out: number }[];
async function ask(key: string, spent: Spent, model: string, system: string, tool: any, content: unknown[]) {
  const opus = model !== GATE;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(60000),
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json", ...(opus ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}) },
    body: JSON.stringify({ model, max_tokens: 6000, system, tools: [tool], tool_choice: { type: "auto" }, output_config: { effort: opus ? "medium" : "low" }, ...(opus ? { fallbacks: "default" } : {}),
      messages: [{ role: "user", content }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(j).slice(0, 200)}`);
  spent.push({ model, in: j.usage?.input_tokens ?? 0, out: j.usage?.output_tokens ?? 0 });
  const input = j.stop_reason === "tool_use" ? (j.content ?? []).find((c: any) => c.type === "tool_use")?.input : null;
  if (!input) throw new Error(`no ${tool.name} (${j.stop_reason})`);
  return input;
}

// The Vercel app holds the two steps an edge function can't do: scaling a picture, and drawing type.
async function vercel(cfg: any, path: string, body: unknown, ms: number) {
  const r = await fetch(String(cfg.shot_url).replace(/\/api\/shot$/, path), { method: "POST", signal: AbortSignal.timeout(ms),
    headers: { "content-type": "application/json", "x-shot-token": cfg.tok }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} ${r.status} ${String(j.error ?? "").slice(0, 120)}`);
  return j;
}

async function identify(a: any, cfg: any, key: string) {
  const spent: Spent = [], why: Record<string, unknown> = { action: "typeface", kind: a.kind };
  const url = Deno.env.get("SUPABASE_URL"), srk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const sr = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${a.storage_path}`, { method: "POST", headers: { authorization: `Bearer ${srk}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 300 }) });
  const signed = (await sr.json().catch(() => ({})))?.signedURL;
  if (!sr.ok || !signed) throw new Error(`sign ${sr.status}`);
  const src = `${url}/storage/v1${signed}`, copy = await vercel(cfg, "/api/shrink", { url: src, read: SIDE }, 30000);
  const done = (lettering: unknown[], faces?: number) => ({ v: VERSION, read_at: new Date().toISOString(), why, lettering, ...(faces ? { faces } : {}), usage: spent,
    cost_usd: Math.round(spent.reduce((s, u) => s + (u.in * PRICE[u.model][0] + u.out * PRICE[u.model][1]) / 1e6, 0) * 1e4) / 1e4 });

  if (a.gate) {
    const g = await ask(key, spent, GATE, GATE_PROMPT, GATE_TOOL, [picture(copy.data, copy.mime), { type: "text", text: "Call record_gate for this picture." }]);
    why.gate = { check: g.check === true, why: String(g.why ?? "").slice(0, 160) };
    if (g.check !== true) return done([]);
  }
  const items = itemsFrom(await ask(key, spent, EYE, READ_PROMPT, READ_TOOL,
    [picture(copy.data, copy.mime), { type: "text", text: `The picture is ${copy.width} x ${copy.height} px. Call record_lettering.` }]), copy.width, copy.height);
  const typed = items.filter((i) => i.made === "type");
  if (!typed.length) return done(items.map((i) => settle(i)));

  const got = await vercel(cfg, "/api/faces", { url: src, items: typed.map((i) => ({ text: i.test, box: i.box, also: i.guesses })) }, 90000);
  // Most of Google Fonts missing means the measure would be a guess: fail, and try again later.
  if (!(got.faces > 1500)) throw new Error(`only ${got.faces} typefaces fetched`);
  const words = got.words as Word[], open = words.map((w, i) => ({ w, i })).filter(({ w }) => !isClear(w) && isReadable(w) && w.sheet);
  const verdicts = new Map<number, Verdict>();
  if (open.length) {
    const v = await ask(key, spent, EYE, JUDGE_PROMPT, JUDGE_TOOL, [...open.flatMap(({ w, i }, n) => [
      { type: "text", text: `Sheet ${n + 1}: "${w.text}", ${w.px} px tall in the picture. Telling letters: ${typed[i].odd || "none noted"}.` }, picture(w.sheet!)]), { type: "text", text: "Call record_verdicts." }]);
    for (const x of Array.isArray(v.verdicts) ? v.verdicts : []) if (open[x?.word - 1]) verdicts.set(open[x.word - 1].i, x);
  }
  return done(items.map((it) => { const i = typed.indexOf(it); return settle(it, words[i], verdicts.get(i)); }), got.faces);
}

Deno.serve(async (req: Request) => {
  try {
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    if ((await sha256(req.headers.get("x-hopper-token") ?? "")) !== want) return new Response("forbidden", { status: 403 });
    const key = Deno.env.get("HOPPER_API");
    if (!key) return json({ error: "HOPPER_API secret missing" }, 500);
    const body = await req.json().catch(() => ({})), write = body.write === true;
    let ids: string[] = [];
    if (Array.isArray(body.attachments)) ids = body.attachments.slice(0, 2).map(String);
    else if (body.next) ids = (await sql`select id from hopper.typefaces_waiting() id limit 1`).map((r: any) => r.id);
    if (!ids.length) return json({ read: 0, results: [] });
    const [cfg] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
      (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
    if (!cfg?.shot_url || !cfg?.tok) return json({ error: "shot_url or its token missing" }, 500);

    const rows = await sql`select a.id, a.storage_path, a.design_read->>'kind' as kind, coalesce(f.gate, false) as gate
      from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
      left join hopper.follow_ons f on f.kind = a.design_read->>'kind' and f.action = 'typeface'
      where a.id = any(${sql.array(ids)}::uuid[]) and a.storage_path is not null and n.tagged_at is not null` as any[];
    const results: any[] = [];
    for (const a of rows) {
      // Counted as a failure before it starts, so a picture that stops the worker part-way isn't paid for again for ever.
      if (write) await sql`update hopper.attachments set type_read = coalesce(type_read, '{}'::jsonb)
        || jsonb_build_object('failed', coalesce((type_read->>'failed')::int, 0) + 1, 'error', 'stopped part-way'::text) where id = ${a.id}`;
      const r: any = await identify(a, cfg, key).then((read) => ({ read })).catch((e) => ({ error: String(e?.message ?? e).slice(0, 200) }));
      if (write) {
        const saved = r.read
          ? await sql`update hopper.attachments t set type_read = ${sql.json(r.read)} from hopper.notes n
                      where t.id = ${a.id} and n.id = t.note_id and not n.is_locked and n.deleted_at is null returning t.id`
          : await sql`update hopper.attachments set type_read = type_read || jsonb_build_object('error', ${r.error}::text) where id = ${a.id} and type_read is not null returning id`;
        r.saved = saved.length > 0;
      }
      results.push({ id: a.id, ...r });
    }
    return json({ read: results.filter((x) => x.read).length, write, results });
  } catch (e) {
    return json({ error: String(e).slice(0, 300) }, 500);
  }
});
