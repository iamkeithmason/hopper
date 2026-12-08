import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";

// Hopper look vectors (8 Dec 2026): search by looks. Each picture gets a CLIP vector from the Vercel app's /api/embed,
// so search text can find pictures by what they show, read or not. Pictures come through hopper.looks_waiting(), which
// reads notes_for_ai, so pictures on locked notes never reach the model; the lock is checked again at write time.
// The Vercel function gets five-minute signed addresses, never the service key.
//
// Body: { next: n }  the next n waiting pictures (max 8), four to a call to /api/embed
//       { texts: [...] }  vectors for search text (used by hopper-api and hopper-mcp searches)
// Guarded by the hashed invoke token.

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const IMAGE_BUCKET = "hopper-images";

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

async function embedCfg() {
  const [cfg] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
    (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
  if (!cfg?.shot_url || !cfg?.tok) throw new Error("embedding isn't set up (shot_url / hopper_shot_token)");
  return { url: String(cfg.shot_url).replace(/\/api\/shot$/, "/api/embed"), tok: String(cfg.tok) };
}

async function callEmbed(body: unknown) {
  const cfg = await embedCfg();
  const r = await fetch(cfg.url, { method: "POST", signal: AbortSignal.timeout(60000),
    headers: { "content-type": "application/json", "x-shot-token": cfg.tok }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`embed ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j as { model: string; vectors: (number[] | null)[]; errors?: (string | null)[] };
}

async function signed(path: string) {
  const url = Deno.env.get("SUPABASE_URL"), srk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${url}/storage/v1/object/sign/${IMAGE_BUCKET}/${path}`, {
    method: "POST", headers: { authorization: `Bearer ${srk}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 300 }) });
  const s = (await r.json().catch(() => ({})))?.signedURL;
  return r.ok && s ? `${url}/storage/v1${s}` : null;
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get("x-hopper-token") ?? "";
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    if ((await sha256(token)) !== want) return new Response("forbidden", { status: 403 });
    const body = await req.json().catch(() => ({}));

    if (Array.isArray(body.texts)) {
      const out = await callEmbed({ texts: body.texts.slice(0, 16) });
      return json({ model: out.model, vectors: out.vectors });
    }

    const n = Math.max(1, Math.min(Number(body.next) || 4, 8));
    const waiting = await sql`select * from hopper.looks_waiting(${n})` as any[];
    let made = 0, failed = 0;
    for (let i = 0; i < waiting.length; i += 4) {
      const batch = waiting.slice(i, i + 4);
      const urls = await Promise.all(batch.map((w) => signed(w.storage_path)));
      const out = await callEmbed({ urls: urls.map((u) => u ?? "") });
      for (let k = 0; k < batch.length; k++) {
        const w = batch[k], v = out.vectors[k];
        if (!v) {
          await sql`insert into hopper.look_failures (attachment_id, error) values (${w.attachment_id}, ${out.errors?.[k] ?? "no vector"})
                    on conflict (attachment_id) do update set error = excluded.error, failed_at = now()`;
          failed++;
          continue;
        }
        // Re-check the lock at write time: a note locked meanwhile gets nothing written.
        const r = await sql`insert into hopper.look_vectors (attachment_id, note_id, model, embedding)
          select ${w.attachment_id}, n.id, ${out.model}, ${JSON.stringify(v)}::extensions.vector
          from hopper.notes n where n.id = ${w.note_id} and not n.is_locked
          on conflict (attachment_id) do update set embedding = excluded.embedding, model = excluded.model, made_at = now()`;
        if (r.count) made++;
      }
    }
    const [{ left }] = await sql`select count(*)::int as left from hopper.looks_waiting(100000)`;
    return json({ made, failed, left });
  } catch (e) {
    return json({ error: String(e).slice(0, 300) }, 500);
  }
});
