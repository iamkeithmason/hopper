// Trial of page states (HOP-70) on real sites, on a preview deployment only (behind the owner's sign-in). Not to be merged.
import sharp from "sharp";
import { captureStates, readSteps, VIEWS } from "./_states.js";
import { allowed, DESKTOP_UA, launch } from "./shot.js";

const TRIAL = ["airbnb.co.uk", "stripe.com", "linear.app", "booking.com", "gov.uk"];
export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== "preview") return res.status(404).end();
  const url = String(req.query.url ?? "");
  if (!allowed(url) || !TRIAL.some((d) => new URL(url).hostname.replace(/^www\./, "") === d)) return res.status(400).json({ error: "not a trial site" });
  const { steps, error } = readSteps(JSON.parse(req.query.steps ?? "[]"));
  if (error) return res.status(400).json({ error });
  const view = req.query.view === "phone" ? "phone" : "desktop";
  let browser; const started = Date.now();
  try {
    browser = await launch(VIEWS[view].width, VIEWS[view].height);
    const out = await captureStates(browser, url, steps, { view, ua: DESKTOP_UA, allowed, started });
    const small = async (b64) => (await sharp(Buffer.from(b64, "base64")).resize(900).jpeg({ quality: 60 }).toBuffer()).toString("base64");
    for (const s of out.states ?? []) s.image = await small(s.image);
    if (out.look) out.look.image = await small(out.look.image);
    return res.status(200).json({ ms: Date.now() - started, ...out });
  } catch (e) { return res.status(500).json({ error: String(e?.stack ?? e).slice(0, 600) }); }
  finally { await browser?.close().catch(() => {}); }
}
