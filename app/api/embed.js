// Look vectors for Hopper's search by looks (8 Dec 2026). CLIP puts pictures and words in one space, so the words
// "misty ruins" land near pictures of misty ruins whether or not anyone has written about them. This function turns
// pictures and search text into those vectors; the database stores them and ranks by closeness.
//
// Model: CLIP ViT-B/32 (Xenova/clip-vit-base-patch32, quantised ONNX through transformers.js), 512 numbers per vector,
// normalised so closeness is a dot product. Small enough for a Vercel function: the model files download to /tmp on a
// cold start and stay for that instance.
//
// Auth: the x-shot-token header, the same token as /api/shot (sha256 in SHOT_TOKEN_SHA256).
// POST { texts: [...] }   up to 16 search texts   -> { model, dims, vectors: [[...], ...] }
// POST { urls: [...] }    up to 4 signed Supabase Storage addresses for pictures -> { model, dims, vectors, errors }
// Only Supabase Storage signed addresses are fetched, so this can't be used to reach anything else.
// On preview deployments (behind Vercel's login) GET ?text=...&image=<https url> answers without the token, for testing.
import { createHash } from "node:crypto";
import { env, AutoTokenizer, AutoProcessor, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, RawImage } from "@huggingface/transformers";

env.cacheDir = "/tmp/hf";
env.allowLocalModels = false;

const MODEL = "Xenova/clip-vit-base-patch32";
const DIMS = 512;
const MAX_BYTES = 12_000_000;
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

let parts = null;
async function load() {
  if (!parts) parts = (async () => ({
    tokenizer: await AutoTokenizer.from_pretrained(MODEL),
    processor: await AutoProcessor.from_pretrained(MODEL),
    text: await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: "q8" }),
    vision: await CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: "q8" }),
  }))();
  try { return await parts; } catch (e) { parts = null; throw e; }
}

function unit(data) {
  const v = Array.from(data);
  const n = Math.hypot(...v) || 1;
  return v.map((x) => Math.round((x / n) * 1e6) / 1e6);
}

async function embedTexts(texts) {
  const m = await load();
  const inputs = m.tokenizer(texts, { padding: true, truncation: true });
  const { text_embeds } = await m.text(inputs);
  const out = [];
  for (let i = 0; i < texts.length; i++) out.push(unit(text_embeds.data.slice(i * DIMS, (i + 1) * DIMS)));
  return out;
}

async function embedImage(url) {
  const m = await load();
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`fetch ${r.status}`);
  const buf = await r.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) throw new Error("image too large");
  const image = await RawImage.fromBlob(new Blob([buf]));
  const inputs = await m.processor(image);
  const { image_embeds } = await m.vision(inputs);
  return unit(image_embeds.data);
}

function allowed(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/v1/object/sign/");
  } catch { return false; }
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET" && process.env.VERCEL_ENV === "preview") {
      const t0 = Date.now();
      const text = String(req.query.text ?? "misty ruins");
      const [tv] = await embedTexts([text]);
      const out = { model: MODEL, dims: DIMS, text, text_ms: Date.now() - t0, head: tv.slice(0, 4) };
      if (req.query.image) {
        const t1 = Date.now();
        const iv = await embedImage(String(req.query.image));
        out.image_ms = Date.now() - t1;
        out.similarity = Math.round(tv.reduce((s, x, i) => s + x * iv[i], 0) * 1e4) / 1e4;
      }
      return res.status(200).json(out);
    }
    if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
    const want = process.env.SHOT_TOKEN_SHA256;
    const tok = req.headers["x-shot-token"];
    if (!want || typeof tok !== "string" || sha256(tok) !== want) return res.status(401).json({ error: "unauthorised" });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {});

    if (Array.isArray(body.texts)) {
      const texts = body.texts.map((t) => String(t).slice(0, 300)).filter(Boolean).slice(0, 16);
      if (!texts.length) return res.status(400).json({ error: "no texts" });
      return res.status(200).json({ model: MODEL, dims: DIMS, vectors: await embedTexts(texts) });
    }
    if (Array.isArray(body.urls)) {
      const urls = body.urls.slice(0, 4).map(String);
      const vectors = [], errors = [];
      for (const u of urls) {
        if (!allowed(u)) { vectors.push(null); errors.push("not a signed storage address"); continue; }
        try { vectors.push(await embedImage(u)); errors.push(null); }
        catch (e) { vectors.push(null); errors.push(String(e?.message ?? e).slice(0, 200)); }
      }
      return res.status(200).json({ model: MODEL, dims: DIMS, vectors, errors });
    }
    return res.status(400).json({ error: "send texts or urls" });
  } catch (e) {
    return res.status(500).json({ error: String(e?.message ?? e).slice(0, 300) });
  }
}
