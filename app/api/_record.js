// A real scroll down a page, recorded (HOP-122): sections arrive, videos play and headers stick as a visitor sees them,
// which the scroll over a stored picture can't show.
//
// The page is not filmed live: this server is too slow for that, and the clip would stutter. Headless Chrome is started with
// its frame clock in our hands (HeadlessExperimental.beginFrame), so each frame is asked for: scroll a little, move the
// clock on by one frame, take the picture. A slow frame makes the recording take longer, never the clip jerkier. CSS
// animations and requestAnimationFrame follow that clock; timers, videos and network keep the real one, so `slowdown`
// (real time over clip time) says how far apart the two ran.
//
// recordPage(browser, url, opts) -> { mp4, seconds, frames, height, reached, track, slowdown, drift, overlays, timings, ... }
// track is how far down the page the clip is, in px at the page's own width, every half second: the app's timeline runs on it.
// The browser must be a headless shell started with RECORD_ARGS.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { clearOverlays } from "./_overlays.js";

export const RECORD_ARGS = ["--enable-begin-frame-control", "--run-all-compositor-stages-before-draw", "--disable-new-content-rendering-timeout"];
const FPS = 24;
export const TRACK_S = 0.5;
const PACE = 0.42; // screens' widths a second, the same as the app's own steady scroll (pages.js)
const HOLD_START = 1.2, HOLD_END = 0.8, EASE = 0.8; // seconds
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Where the page should be at t seconds: still, easing in, steady, easing out, still.
export function scrollAt(t, distance, travel) {
  const x = Math.max(0, Math.min(travel, t - HOLD_START)), e = Math.min(EASE, travel / 2), v = distance / (travel - e || 1);
  if (x < e) return (v * x * x) / (2 * e);
  if (x > travel - e) { const left = travel - x; return distance - (v * left * left) / (2 * e); }
  return v * (x - e / 2);
}

// Frames in, an MP4 out. It goes by way of a file so its index can sit at the front, where a browser wants it for jumping about.
function encoder(ffmpeg, width) {
  const file = `/tmp/scroll-${randomUUID()}.mp4`;
  const p = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "pipe:0",
    "-vf", `scale=${width}:-2:flags=bicubic,format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-g", String(FPS), "-movflags", "+faststart", file], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "", dead = null;
  p.stderr.on("data", (d) => { err += d; });
  p.stdin.on("error", (e) => { dead = e; });
  const done = new Promise((res, rej) => { p.on("error", rej); p.on("close", (c) => c === 0 ? res() : rej(new Error(`ffmpeg ${c}: ${err.slice(-300)}`))); });
  done.catch(() => {});
  return {
    async add(buf) { if (dead) throw dead; if (!p.stdin.write(buf)) await Promise.race([new Promise((r) => p.stdin.once("drain", r)), done]); },
    async end() { p.stdin.end(); await done; return readFile(file); },
    async drop() { p.kill("SIGKILL"); await done.catch(() => {}); await rm(file, { force: true }); },
  };
}

// Small cards that float over a corner ("switch to your country's site") and carry their own close button: press it.
// Consent and sign-up windows are _overlays.js's job; a chat bubble or a menu bar has no close button, and stays.
function closeCards() {
  let shut = 0;
  for (const el of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" || cs.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 40 || r.width * r.height > innerWidth * innerHeight * 0.25 || r.top < innerHeight / 3 || r.top >= innerHeight) continue;
    const buttons = [...el.querySelectorAll("button, [role=button]")];
    const close = buttons.find((b) => /\b(close|dismiss)\b/i.test(`${b.getAttribute("aria-label") ?? ""} ${b.title} ${b.textContent}`) || /^[×✕✖]$/.test(b.textContent.trim()))
      ?? (buttons.length === 1 && !buttons[0].textContent.trim() && buttons[0].querySelector("svg") && el.textContent.trim().length > 20 ? buttons[0] : null);
    if (close) { close.click(); shut++; }
  }
  return shut;
}

export async function recordPage(browser, url, { ffmpeg, width = 1440, height = 900, out = 1080, maxSeconds = 34, budgetMs = 100000, ua, keep = 0 } = {}) {
  const t0 = Date.now(), timings = {}, lap = (k) => { timings[k] = Date.now() - t0; };
  const root = await browser.target().createCDPSession();
  const { targetId } = await root.send("Target.createTarget", { url: "about:blank", width, height, enableBeginFrameControl: true });
  const target = await browser.waitForTarget((t) => t._targetId === targetId || t.url() === "about:blank" && t.type() === "page" && t._getTargetInfo?.().targetId === targetId, { timeout: 8000 });
  const page = await target.page(), cdp = await page.createCDPSession();

  // The page's clock. Until the recording starts it runs by itself, so scripts waiting on a frame can get on with loading.
  let ticks = performance.now(), chain = Promise.resolve(), pumping = true;
  const frame = (shot) => (chain = chain.catch(() => {}).then(() => { ticks += 1000 / FPS;
    return cdp.send("HeadlessExperimental.beginFrame", { frameTimeTicks: ticks, interval: 1000 / FPS, ...(shot ? { screenshot: { format: "jpeg", quality: 82 } } : { noDisplayUpdates: false }) }); }));
  const pump = (async () => { while (pumping) { await frame().catch(() => {}); await wait(1000 / FPS); } })();
  let enc;
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    if (ua) await page.setUserAgent(ua);
    await page.setExtraHTTPHeaders({ "accept-language": "en-GB,en;q=0.9" });
    const resp = await page.goto(url, { waitUntil: "load", timeout: 18000 }).catch(() => null);
    lap("load");
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 4000 }).catch(() => {});
    const overlays = await Promise.race([clearOverlays(page), wait(8000).then(() => ({ action: "timed out" }))]);
    const cards = await page.evaluate(closeCards).catch(() => 0);
    lap("overlays");
    // Pictures further down load now rather than in shot. A scroll-through would do it too, but would set off the entrances.
    await page.evaluate(() => {
      for (const i of document.querySelectorAll("img[loading=lazy], iframe[loading=lazy]")) i.loading = "eager";
      const s = document.createElement("style"); s.textContent = "html{scroll-behavior:auto!important}::-webkit-scrollbar{display:none}"; document.head.append(s);
      for (const v of document.querySelectorAll("video")) { v.muted = true; if (v.autoplay) v.play?.().catch(() => {}); }
      scrollTo(0, 0);
    });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 5000 }).catch(() => {});
    lap("ready");
    pumping = false; await pump;

    const full = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0));
    const distance = Math.max(0, full - height), wantTravel = distance / (width * PACE) + EASE;
    const travel = distance ? Math.min(wantTravel, maxSeconds - HOLD_START - HOLD_END) : 2;
    // A long page keeps the pace and stops part-way down; it doesn't race.
    const run = distance * Math.min(1, (travel - EASE) / (wantTravel - EASE || 1));
    const seconds = HOLD_START + travel + HOLD_END, N = Math.round(seconds * FPS);
    enc = encoder(ffmpeg, out);
    const from = Date.now(), stills = [], track = [];
    let last = null, frames = 0, still = 0, drift = 0, y = 0;
    for (let i = 0; i < N; i++) {
      if (Date.now() - t0 > budgetMs) break;
      // Never ahead of real time, or timers and videos on the page would look slow in the clip.
      const ahead = (i / FPS) * 1000 - (Date.now() - from);
      if (ahead > 2) await wait(ahead);
      const want = scrollAt(i / FPS, run, travel);
      y = (await cdp.send("Runtime.evaluate", { expression: `scrollTo(0,${want.toFixed(1)});scrollY`, returnByValue: true })).result.value ?? 0;
      drift = Math.max(drift, Math.abs(y - want));
      const r = await frame(true);
      if (r.screenshotData) last = Buffer.from(r.screenshotData, "base64"); else still++; // nothing changed: the last picture stands
      if (!last) continue;
      await enc.add(last); frames++;
      if (i % (FPS * TRACK_S) === 0) track.push(Math.round(y));
      if (keep && i % Math.max(1, Math.floor(N / keep)) === 0) stills.push(last);
    }
    if (!frames) throw new Error("no frames came back");
    track.push(Math.round(y));
    timings.capture = Date.now() - from; lap("captured");
    const mp4 = await enc.end(); lap("done");
    return { mp4, stills, status: resp?.status() ?? null, title: await page.title().catch(() => null), final_url: page.url(), frames, wanted: N, unchanged: still,
      seconds: Math.round(frames / FPS * 10) / 10, height: full, track, cards, reached: Math.round(y + height), complete: frames === N && run >= distance - 1,
      slowdown: Math.round(timings.capture / (frames / FPS * 1000) * 100) / 100, drift: Math.round(drift), overlays, bytes: mp4.length, timings };
  } finally {
    pumping = false; await enc?.drop();
    await page.close().catch(() => {});
  }
}
