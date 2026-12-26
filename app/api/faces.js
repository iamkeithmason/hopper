// Which Google typeface is this? (HOP-118) hopper-type sends a saved picture and the words Claude found in it; each word is
// set in every Google Fonts family and compared with the picture by pixels (_faces.js). No model is called here, and the
// picture goes nowhere: only the letters of the words are sent on, to Google Fonts, to fetch files holding just those letters.
//
// Auth: the x-shot-token header, as in shot.js. POST { url, items: [{ text, box: [x, y, w, h], also?: [names] }] }
//   url is a signed Supabase Storage address, box is in fractions of the picture, and there are up to three items.
//   -> { words: [{ text, found, px, contrast, ranked, shown, sheet }], faces, missed }
import { createHash } from "node:crypto";
import { identify } from "./_faces.js";
import { launch } from "./shot.js";
import { allowed } from "./shrink.js";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const MAX_BYTES = 25_000_000;

export function itemsOf(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 3).map((i) => ({
    text: String(i?.text ?? "").trim().slice(0, 24), box: (Array.isArray(i?.box) ? i.box : []).map(Number),
    also: (Array.isArray(i?.also) ? i.also : []).slice(0, 4).map(String),
  })).filter((i) => [...i.text].length > 1 && i.box.length === 4 && i.box.every((n) => n >= 0 && n <= 1) && i.box[2] > 0 && i.box[3] > 0);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const want = process.env.SHOT_TOKEN_SHA256, tok = req.headers["x-shot-token"];
  if (!want || typeof tok !== "string" || sha256(tok) !== want) return res.status(401).json({ error: "unauthorised" });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {}), url = String(body.url ?? "");
  if (!allowed(url)) return res.status(400).json({ error: "give a signed Supabase Storage address" });
  const items = itemsOf(body.items);
  if (!items.length) return res.status(400).json({ error: "no words to compare" });
  let browser;
  try {
    const [r, b] = await Promise.all([fetch(url, { signal: AbortSignal.timeout(15000) }), launch(800, 600)]);
    browser = b;
    if (!r.ok) return res.status(502).json({ error: `fetch ${r.status}` });
    const bytes = Buffer.from(await r.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return res.status(400).json({ error: "size" });
    const page = await browser.newPage();
    return res.status(200).json(await identify(page, `data:${r.headers.get("content-type") || "image/jpeg"};base64,${bytes.toString("base64")}`, items));
  } catch (e) {
    return res.status(500).json({ error: String(e?.message ?? e).slice(0, 200) });
  } finally {
    await browser?.close().catch(() => {});
  }
}
