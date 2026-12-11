import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";

// Grid thumbnails (11 Dec 2026): a small WebP copy of each stored picture, so the boards, feeds and covers stop loading
// full-size originals (Storage egress). The Vercel app's /api/shrink (sharp) makes the copy from a five-minute signed
// address, never the service key; this function stores it at `thumbs/<storage_path>.webp`, cached for a year, and
// points attachments.thumbnail_path at it. A picture that fails three times is set aside (hopper.thumb_failures) and the grid shows its original.
// A copy no smaller than its original isn't kept: thumbnail_path then points
// at the original itself. No model sees anything here, so locked notes' pictures get thumbnails too (the grids never
// show a locked note's picture).
//
// Body: { next: n }  the next n pictures waiting (max 16), four at a time; also clears up to 50 orphaned thumbnails.
//       { ids: [...] }  these attachments again (for a redo after changing thumb_width).
// Guarded by the hashed invoke token. Runs from the hopper-thumb-sweep cron while settings.auto_thumbs is on.

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const URL_ = Deno.env.get("SUPABASE_URL")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const IMAGE_BUCKET = "hopper-images";
const storage = createClient(URL_, SERVICE).storage.from(IMAGE_BUCKET);

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

async function cfg() {
  const [c] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
    (select value from hopper.settings where key = 'thumb_width') as width,
    (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
  if (!c?.shot_url || !c?.tok) throw new Error("shrinking isn't set up (shot_url / hopper_shot_token)");
  return { url: String(c.shot_url).replace(/\/api\/shot$/, "/api/shrink"), tok: String(c.tok), width: Number(c.width) || 640 };
}

async function signedFor(path: string) {
  const { data } = await storage.createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}

async function one(w: any, c: { url: string; tok: string; width: number }) {
  const src = await signedFor(w.storage_path);
  if (!src) return { error: "could not sign" };
  const r = await fetch(c.url, { method: "POST", signal: AbortSignal.timeout(45000),
    headers: { "content-type": "application/json", "x-shot-token": c.tok }, body: JSON.stringify({ url: src, thumb: c.width }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data) return { error: `shrink ${r.status} ${String(j.error ?? "").slice(0, 160)}`, retry: r.status === 401 || r.status >= 502 };
  // A copy no smaller than the original (a small picture already): the grid uses the original.
  if (w.bytes && j.bytes >= Number(w.bytes)) return { path: w.storage_path, bytes: Number(w.bytes), same: true };
  const path = `thumbs/${w.storage_path}.webp`;
  const { error } = await storage.upload(path, decodeBase64(j.data), { contentType: "image/webp", cacheControl: "31536000", upsert: true });
  if (error) return { error: `upload ${error.message}`, retry: true };
  return { path, bytes: j.bytes };
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get("x-hopper-token") ?? "";
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    if ((await sha256(token)) !== want) return new Response("forbidden", { status: 403 });
    const body = await req.json().catch(() => ({}));
    const c = await cfg();

    const ids: string[] | null = Array.isArray(body.ids) ? body.ids.slice(0, 16) : null;
    const waiting = ids
      ? await sql`select a.id as attachment_id, a.storage_path, a.mime, (o.metadata->>'size')::bigint as bytes
                  from hopper.attachments a join storage.objects o on o.bucket_id = ${IMAGE_BUCKET} and o.name = a.storage_path
                  where a.id = any(${sql.array(ids)}::uuid[])` as any[]
      : await sql`select * from hopper.thumbs_waiting(${Math.max(1, Math.min(Number(body.next) || 12, 16))})` as any[];

    let made = 0, same = 0, failed = 0, saved = 0;
    for (let i = 0; i < waiting.length; i += 4) {
      const batch = waiting.slice(i, i + 4);
      const outs = await Promise.all(batch.map((w) => one(w, c).catch((e) => ({ error: String(e).slice(0, 160), retry: true }))));
      for (let k = 0; k < batch.length; k++) {
        const w = batch[k], o: any = outs[k];
        if (o.error) {
          failed++;
          // A passing fault (upload, timeout) is tried again, three times at most, so a picture that keeps failing can't
          // be fetched every run for ever; a picture that can't be read is set aside at once.
          await sql`insert into hopper.thumb_failures (attachment_id, error, tries) values (${w.attachment_id}, ${o.error}, ${o.retry ? 1 : 3})
                    on conflict (attachment_id) do update set error = excluded.error, failed_at = now(),
                    tries = hopper.thumb_failures.tries + excluded.tries`;
          continue;
        }
        await sql`update hopper.attachments set thumbnail_path = ${o.path} where id = ${w.attachment_id}`;
        await sql`delete from hopper.thumb_failures where attachment_id = ${w.attachment_id}`;
        if (o.same) same++; else { made++; saved += Number(w.bytes ?? 0) - o.bytes; }
      }
    }

    // Thumbnails nothing points at any more go, a few at a time.
    const orphans = (await sql`select name from hopper.thumbs_orphaned(50)` as any[]).map((r) => r.name);
    if (orphans.length) await storage.remove(orphans);

    const [{ left }] = await sql`select count(*)::int as left from hopper.thumbs_waiting(100000)`;
    return json({ made, same, failed, removed: orphans.length, saved_bytes: saved, left });
  } catch (e) {
    return json({ error: String(e).slice(0, 300) }, 500);
  }
});
