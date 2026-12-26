// Scroll recordings of saved pages (HOP-122), for the Library's page player: one page address in, one short MP4 out. How it
// is filmed is in _record.js. The edge function hopper-scroll calls this for one page at a time and says where the clip goes.
//
// POST { url, put, width?, height?, out?, max_seconds?, sheet? } with x-shot-token (checked as in shot.js): films the page and
//   sends the MP4 to put, a signed upload address in Hopper's own storage, so this project never holds a storage key.
//   -> { stored, seconds, height, reached, track, ... }, or { error, moved } when the address now leads to another site.
// GET ?url= works on preview deployments only, which Vercel keeps behind the owner's sign-in, and only for a few trial sites;
//   it answers with the clip as base64, or &as=mp4 the video itself, or &as=facts neither.
import { createHash } from "node:crypto";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { recordPage, RECORD_ARGS } from "./_record.js";
import { allowed, DESKTOP_UA, launch } from "./shot.js";

const TRIAL = ["frax.design", "neurally.co.uk", "stripe.com", "linear.app"];
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
// One site, for "has it moved": the last two parts of the host, or three where the second-last is short (co.uk).
const siteOf = (u) => { const p = new URL(u).hostname.split("."); return p.slice(p.length > 2 && p.at(-2).length <= 3 ? -3 : -2).join("."); };
function ours(raw) {
  try { const u = new URL(raw); return u.protocol === "https:" && u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/v1/object/upload/sign/"); } catch { return false; }
}
const between = (n, lo, hi, or) => Math.min(Math.max(Number(n) || or, lo), hi);

// Eight moments of the clip on one small picture, to judge it without playing it.
async function contactSheet(stills) {
  const w = 300, h = 188, cols = 4, pics = stills.slice(0, 8);
  const tiles = await Promise.all(pics.map((b) => sharp(b).resize(w, h, { fit: "cover", position: "top" }).toBuffer()));
  return sharp({ create: { width: cols * w, height: Math.ceil(pics.length / cols) * h, channels: 3, background: "#fff" } })
    .composite(tiles.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h }))).jpeg({ quality: 60 }).toBuffer();
}

export default async function handler(req, res) {
  const trial = req.method === "GET" && process.env.VERCEL_ENV === "preview";
  let body;
  if (trial) body = req.query;
  else {
    if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
    const want = process.env.SHOT_TOKEN_SHA256, tok = req.headers["x-shot-token"];
    if (!want || typeof tok !== "string" || sha256(tok) !== want) return res.status(401).json({ error: "unauthorised" });
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {});
  }
  const url = String(body.url ?? "");
  if (!allowed(url)) return res.status(400).json({ error: "give a public http(s) address" });
  if (trial && !TRIAL.includes(new URL(url).hostname.replace(/^www\./, ""))) return res.status(400).json({ error: "not one of the trial's sites" });

  if (!trial && !ours(String(body.put ?? ""))) return res.status(400).json({ error: "give a signed storage address to put the clip in" });

  const width = between(body.width, 360, 1920, 1440), height = between(body.height, 600, 1400, 900);
  let browser;
  try {
    const t0 = Date.now();
    browser = await launch(width, height, RECORD_ARGS);
    const launched = Date.now() - t0;
    const { mp4, stills, ...facts } = await recordPage(browser, url, { ffmpeg: ffmpegPath, width, height, ua: DESKTOP_UA, keep: 8,
      out: between(body.out, 320, 1440, 1080), maxSeconds: between(body.max_seconds, 5, 40, 34) });
    if (trial && body.as === "mp4") { res.setHeader("content-type", "video/mp4"); return res.status(200).send(mp4); }
    const sheet = trial || body.sheet ? (await contactSheet(stills)).toString("base64") : undefined;
    if (trial) return res.status(200).json({ ...facts, launched, sheet, ...(body.as === "facts" ? {} : { mp4: mp4.toString("base64") }) });
    if (facts.status >= 400) return res.status(422).json({ error: `the site answered ${facts.status}`, sheet });
    if (siteOf(facts.final_url) !== siteOf(url)) return res.status(422).json({ error: `the address now leads to ${new URL(facts.final_url).hostname}`, moved: true, sheet });
    const put = await fetch(String(body.put), { method: "PUT", headers: { "content-type": "video/mp4", "cache-control": "max-age=31536000", "x-upsert": "true" }, body: mp4 });
    if (!put.ok) return res.status(502).json({ error: `storage ${put.status} ${(await put.text()).slice(0, 160)}` });
    return res.status(200).json({ stored: true, ...facts, launched, sheet });
  } catch (e) {
    console.error("record failed", url, String(e?.stack ?? e));
    return res.status(500).json({ error: String(e?.message ?? e).slice(0, 300) });
  } finally { await browser?.close().catch(() => {}); }
}
