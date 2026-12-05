// Video frames for Hopper's motion reads (hopper-motion, 4 Dec 2026). Saved videos (X clips, H.264 MP4) sit in
// Supabase Storage; edge functions can't run ffmpeg and the capture Chromium can't decode H.264, so this function
// does the video work with ffmpeg-static.
//
// 1. Measure, no model: the clip is decoded at 30 frames a second into tiny greyscale frames, and each frame is
//    compared with the one before. The change per frame is the motion curve. Stretches where something moves become
//    segments, with start, end, length, when the change peaks (early peak: fast start, slow finish, like ease-out;
//    late peak: like ease-in), how steady it is, where on screen it happens and which way the changed area drifts.
//    A single-frame jump far above its neighbours is a cut (an edit), not motion.
// 2. Sheets: an overview sheet of 8 frames across the whole clip, then one sheet per segment (the busiest 6, in
//    order): 8 frames from just before it starts to just after it ends, left to right, top to bottom. Each frame's
//    time is in the response, not drawn on the image.
//
// Auth: the x-shot-token header, the same token as /api/shot (sha256 in SHOT_TOKEN_SHA256).
// POST { url } where url is a signed Supabase Storage address for the MP4.
//   -> { duration_ms, width, height, fps: 30, curve: { step_ms, values }, cuts_ms, segments, sheets }
//   sheets: [{ kind: "overview" | "segment", segment, times_ms, columns, rows, image }] (image as base64 JPEG)
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const MAX_BYTES = 30_000_000;
const FPS = 30;
const SIDE = 64;            // measuring frames are SIDE x SIDE greyscale
const TILE = 400;           // sheet frames fit inside TILE x TILE
const PER_SHEET = 8;
const MAX_SEGMENTS = 6;
const MAX_SECONDS = 120;

function allowed(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/v1/object/sign/");
  } catch { return false; }
}

function run(args, wantStdout = true) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args, { stdio: ["ignore", wantStdout ? "pipe" : "ignore", "pipe"] });
    const out = [];
    let err = "";
    if (wantStdout) p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    p.on("error", reject);
    p.on("close", (code) => code === 0 ? resolve({ stdout: Buffer.concat(out), stderr: err }) : reject(new Error(`ffmpeg ${code}: ${err.slice(-300)}`)));
  });
}

const r3 = (x) => Math.round(x * 1000) / 1000;

// Where on screen a box sits, in words a reader can picture.
function place(box) {
  const cx = (box.x0 + box.x1) / 2 / SIDE, cy = (box.y0 + box.y1) / 2 / SIDE;
  const area = ((box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1)) / (SIDE * SIDE);
  if (area > 0.6) return "most of the frame";
  const v = cy < 0.34 ? "top" : cy > 0.66 ? "bottom" : "middle";
  const h = cx < 0.34 ? "left" : cx > 0.66 ? "right" : "centre";
  return v === "middle" && h === "centre" ? "centre" : `${v} ${h}`;
}

export function measure(frames, n) {
  const px = SIDE * SIDE;
  const diff = [0];
  const boxes = [null];
  const cents = [null];
  for (let i = 1; i < n; i++) {
    const a = frames.subarray((i - 1) * px, i * px), b = frames.subarray(i * px, (i + 1) * px);
    let sum = 0, cnt = 0, sx = 0, sy = 0, x0 = SIDE, y0 = SIDE, x1 = -1, y1 = -1;
    for (let k = 0; k < px; k++) {
      const d = Math.abs(a[k] - b[k]);
      sum += d;
      if (d > 12) {
        const x = k % SIDE, y = (k / SIDE) | 0;
        cnt++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    diff.push(sum / px / 255);
    boxes.push(cnt ? { x0, y0, x1, y1 } : null);
    cents.push(cnt ? { x: sx / cnt / SIDE, y: sy / cnt / SIDE, n: cnt } : null);
  }
  // Cuts: one frame far above both neighbours' level and large in itself.
  const cuts = [];
  const d = diff.slice();
  for (let i = 1; i < n; i++) {
    const around = Math.max(diff[i - 1] ?? 0, diff[i + 1] ?? 0);
    if (diff[i] > 0.12 && diff[i] > 4 * around + 0.02) { cuts.push(i); d[i] = around; }
  }
  // Smooth over 3 frames, then mark frames that move.
  const s = d.map((_, i) => ((d[i - 1] ?? d[i]) + d[i] + (d[i + 1] ?? d[i])) / 3);
  const sorted = s.slice(1).sort((x, y) => x - y);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const thr = Math.max(0.0025, 0.12 * p95);
  const segs = [];
  let start = -1, gap = 0;
  for (let i = 1; i <= n; i++) {
    const on = i < n && s[i] > thr;
    if (on) { if (start < 0) start = i; gap = 0; continue; }
    if (start < 0) continue;
    if (i < n && gap < 3) { gap++; continue; }   // bridge pauses under 100 ms
    const end = i - gap - 1;
    if (end - start + 1 >= 3) segs.push([start, end]);
    start = -1; gap = 0;
  }
  const segments = segs.map(([a, b]) => {
    let peak = a, energy = 0, box = null, first = null, last = null;
    for (let i = a; i <= b; i++) {
      if (s[i] > s[peak]) peak = i;
      energy += s[i];
      const bx = boxes[i];
      if (bx) box = box ? { x0: Math.min(box.x0, bx.x0), y0: Math.min(box.y0, bx.y0), x1: Math.max(box.x1, bx.x1), y1: Math.max(box.y1, bx.y1) } : { ...bx };
      if (cents[i]) { if (!first) first = cents[i]; last = cents[i]; }
    }
    const len = b - a + 1;
    const mean = energy / len;
    const peakAt = len > 1 ? (peak - a) / (len - 1) : 0.5;
    const steady = mean / (s[peak] || 1);
    // Ease shape from where the change peaks and how flat it is. A rough reading: frames confirm it.
    const shape = len > 45 && steady > 0.55 ? "continuous" : steady > 0.75 ? "steady (linear-like)" :
      peakAt < 0.35 ? "fast start, slow finish (ease-out-like)" : peakAt > 0.65 ? "slow start, fast finish (ease-in-like)" :
      "builds and settles (ease-in-out-like)";
    let drift = null;
    if (first && last) {
      const dx = last.x - first.x, dy = last.y - first.y;
      if (Math.hypot(dx, dy) > 0.08) drift = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "left to right" : "right to left") : (dy > 0 ? "downwards" : "upwards");
    }
    return {
      start_ms: Math.round((a - 1) * 1000 / FPS), end_ms: Math.round(b * 1000 / FPS), duration_ms: Math.round(len * 1000 / FPS),
      peak_ms: Math.round(peak * 1000 / FPS), peak_at: r3(peakAt), steadiness: r3(steady), strength: r3(mean * 100),
      shape, where: box ? place(box) : null, drift, first: a, last: b, energy,
    };
  });
  return { diff: s, cuts, segments, threshold: thr };
}

function pickTimes(a, b, count) {
  const lo = Math.max(0, a - 2), hi = b + 2;
  return Array.from({ length: count }, (_, k) => Math.round(lo + (hi - lo) * k / (count - 1)));
}

async function sheet(files, columns) {
  const tiles = await Promise.all(files.map((f) => sharp(f).resize(TILE, TILE, { fit: "inside" }).toBuffer({ resolveWithObject: true })));
  const w = Math.max(...tiles.map((t) => t.info.width)), h = Math.max(...tiles.map((t) => t.info.height));
  const rows = Math.ceil(tiles.length / columns), gap = 8;
  const img = await sharp({ create: { width: columns * w + (columns - 1) * gap, height: rows * h + (rows - 1) * gap, channels: 3, background: "#3a3a3a" } })
    .composite(tiles.map((t, i) => ({ input: t.data, left: (i % columns) * (w + gap), top: Math.floor(i / columns) * (h + gap) })))
    .jpeg({ quality: 78 }).toBuffer();
  return { image: img.toString("base64"), columns, rows };
}

export async function analyse(file, dir) {
  // Measuring pass: SIDE x SIDE greyscale at FPS.
  const { stdout, stderr } = await run(["-hide_banner", "-t", String(MAX_SECONDS), "-i", file, "-an",
    "-vf", `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "pipe:1"]);
  const n = Math.floor(stdout.length / (SIDE * SIDE));
  if (n < 2) throw new Error("no frames");
  const size = /, (\d{2,5})x(\d{2,5})[, ]/.exec(stderr);
  const m = measure(stdout, n);
  const busiest = m.segments.slice().sort((x, y) => y.energy - x.energy).slice(0, MAX_SEGMENTS).sort((x, y) => x.first - y.first);
  // Frames for the sheets, by index in the FPS stream: overview across the clip, then each busy segment.
  const plan = [{ kind: "overview", idx: pickTimes(2, n - 3, PER_SHEET).map((i) => Math.min(Math.max(i, 0), n - 1)) }]
    .concat(busiest.map((g) => ({ kind: "segment", segment: m.segments.indexOf(g), idx: pickTimes(g.first, g.last, PER_SHEET).map((i) => Math.min(i, n - 1)) })));
  const want = [...new Set(plan.flatMap((p) => p.idx))].sort((x, y) => x - y);
  const select = want.map((i) => `eq(n\\,${i})`).join("+");
  await run(["-hide_banner", "-t", String(MAX_SECONDS), "-i", file, "-an", "-vf", `fps=${FPS},select='${select}',scale=${TILE * 2}:${TILE * 2}:force_original_aspect_ratio=decrease`,
    "-fps_mode", "passthrough", "-q:v", "3", join(dir, "f%04d.jpg")], false);
  const fileOf = new Map(want.map((i, k) => [i, join(dir, `f${String(k + 1).padStart(4, "0")}.jpg`)]));
  const sheets = [];
  for (const p of plan) {
    const s = await sheet(p.idx.map((i) => fileOf.get(i)), 4);
    sheets.push({ kind: p.kind, ...(p.kind === "segment" ? { segment: p.segment } : {}), times_ms: p.idx.map((i) => Math.round(i * 1000 / FPS)), ...s });
  }
  // The curve at 10 a second (max of each 100 ms), as change per frame in % of the picture.
  const step = 3, values = [];
  for (let i = 0; i < n; i += step) values.push(r3(Math.max(...m.diff.slice(i, i + step)) * 100));
  return {
    duration_ms: Math.round(n * 1000 / FPS), width: size ? Number(size[1]) : null, height: size ? Number(size[2]) : null, fps: FPS,
    curve: { step_ms: Math.round(step * 1000 / FPS), values }, cuts_ms: m.cuts.map((i) => Math.round(i * 1000 / FPS)),
    segments: m.segments.map(({ first, last, energy, ...g }) => g), sheets,
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const want = process.env.SHOT_TOKEN_SHA256;
  const tok = req.headers["x-shot-token"];
  if (!want || typeof tok !== "string" || sha256(tok) !== want) return res.status(401).json({ error: "unauthorised" });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {});
  const url = String(body.url ?? "");
  if (!allowed(url)) return res.status(400).json({ error: "give a signed Supabase Storage address" });
  let dir = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return res.status(502).json({ error: `fetch ${r.status}` });
    const bytes = Buffer.from(await r.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return res.status(400).json({ error: "size" });
    dir = await mkdtemp(join(tmpdir(), "frames-"));
    const file = join(dir, "v.mp4");
    await writeFile(file, bytes);
    return res.status(200).json(await analyse(file, dir));
  } catch (e) {
    return res.status(500).json({ error: String(e?.message ?? e).slice(0, 300) });
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
