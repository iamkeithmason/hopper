// The measuring half of typeface identification (HOP-118): one word cut from a picture, set in every Google Fonts
// family and compared pixel by pixel. No model and no cost. Node gathers the fonts, a blank browser page draws them.
//
// Trial, 26 Dec 2026: 42 known faces drawn small, tracked and squashed as JPEG. The right face came first 32 times and
// in the first 12 for 41; same-face scores were 0.89 to 0.99 at 24 px and up, and lower below that.
import { readFileSync } from "node:fs";

const LIST = JSON.parse(readFileSync(new URL("./_families.json", import.meta.url), "utf8"));
export const FAMILIES = [...LIST.both.map((f) => [f, [400, 600]]), ...LIST.regular.map((f) => [f, [400]]), ...LIST.semibold.map((f) => [f, [600]])];
const UA = { "user-agent": "Mozilla/5.0 Chrome/120" };
const get = (u) => fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) });

// Google's stylesheet for some families, cut down to the letters needed: [{ family, weight, url }]. One bad name fails
// the whole request, so a failed group is asked for again in halves.
async function styles(group, letters) {
  const q = group.map(([f, w]) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:wght@${w.join(";")}`).join("&");
  const r = await get(`https://fonts.googleapis.com/css2?${q}&text=${encodeURIComponent(letters)}`).catch(() => null);
  if (!r?.ok) {
    if (group.length === 1) return [];
    const half = group.length >> 1;
    return (await Promise.all([styles(group.slice(0, half), letters), styles(group.slice(half), letters)])).flat();
  }
  return [...(await r.text()).matchAll(/@font-face\s*{([^}]*)}/g)].map(([, b]) => ({
    family: b.match(/font-family:\s*'([^']+)'/)?.[1], weight: Number(b.match(/font-weight:\s*(\d+)/)?.[1]), url: b.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/)?.[1],
  })).filter((x) => x.family && x.url);
}

async function each(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// Every face, as font files holding only `letters`. A face that can't be fetched is left out and counted.
export async function fonts(letters, families = FAMILIES) {
  const groups = [];
  for (let i = 0; i < families.length; i += 30) groups.push(families.slice(i, i + 30));
  const faces = [], out = [];
  await each(groups, 12, async (g) => { faces.push(...await styles(g, letters)); });
  await each(faces, 64, async (f) => {
    const r = await get(f.url).catch(() => null);
    const data = r?.ok ? Buffer.from(await r.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
    if (data?.length) out.push({ family: f.family, weight: f.weight, data: data.toString("base64") });
  });
  return { faces: out, missed: families.reduce((s, [, w]) => s + w.length, 0) - out.length };
}

// Runs in the page. Cuts each word out of the picture: background from the crop's border, ink pulled apart from it,
// anything from a neighbouring line dropped, then trimmed to the ink.
function setup() {
  const H = 48;
  const ink = (cv, box) => {
    const W = cv.width, h = cv.height, d = cv.getContext("2d").getImageData(0, 0, W, h).data, n = W * h;
    const edge = [[], [], []];
    for (let x = 0; x < W; x++) for (const y of [0, h - 1]) for (let c = 0; c < 3; c++) edge[c].push(d[4 * (y * W + x) + c]);
    for (let y = 0; y < h; y++) for (const x of [0, W - 1]) for (let c = 0; c < 3; c++) edge[c].push(d[4 * (y * W + x) + c]);
    const bg = edge.map((e) => e.sort((a, b) => a - b)[e.length >> 1]);
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = Math.hypot(d[4 * i] - bg[0], d[4 * i + 1] - bg[1], d[4 * i + 2] - bg[2]);
    const s = Float32Array.from(a).sort(), hi = s[Math.floor(n * 0.97)] || 1, lo = s[Math.floor(n * 0.2)];
    for (let i = 0; i < n; i++) a[i] = Math.min(1, Math.max(0, (a[i] - lo) / (hi - lo || 1)));
    // A shape whose middle lies outside the word's box belongs to a neighbour, such as the line below.
    const seen = new Uint8Array(n), slack = box[3] * 0.06;
    const drop = (from) => {
      if (seen[from] || a[from] <= 0.35) return;
      const todo = [from], all = [];
      let sx = 0, sy = 0;
      seen[from] = 1;
      while (todo.length) {
        const i = todo.pop(), x = i % W;
        all.push(i); sx += x; sy += (i - x) / W;
        for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !seen[j] && a[j] > 0.35) { seen[j] = 1; todo.push(j); }
      }
      const mx = sx / all.length, my = sy / all.length;
      if (mx < box[0] - slack || mx > box[0] + box[2] + slack || my < box[1] - slack || my > box[1] + box[3] + slack) for (const i of all) a[i] = 0;
    };
    for (let i = 0; i < n; i++) drop(i);
    let x0 = W, x1 = 0, y0 = h, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    return x1 - x0 > 8 && y1 - y0 > 8 ? { a, W, h, x0, x1, y0, y1, contrast: hi } : null;
  };
  const grey = (cv, w) => {
    const d = cv.getContext("2d").getImageData(0, 0, w, H).data, r = new Float32Array(w * H);
    for (let i = 0; i < r.length; i++) r[i] = d[4 * i];
    return r;
  };
  const like = (a, b) => {
    let ma = 0, mb = 0;
    for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
    ma /= a.length; mb /= a.length;
    let s = 0, x = 0, y = 0;
    for (let i = 0; i < a.length; i++) { const u = a[i] - ma, v = b[i] - mb; s += u * v; x += u * u; y += v * v; }
    return s / Math.sqrt(x * y || 1);
  };
  globalThis.faces = {
    words: [],
    async open(src, items) {
      const im = new Image();
      im.src = src;
      await im.decode();
      const UP = 3;
      this.words = items.map(({ text, box }) => {
        const [bx, by, bw, bh] = box.map((v, i) => v * (i % 2 ? im.naturalHeight : im.naturalWidth)), px = bh * 0.3;
        const x = Math.max(0, bx - px), y = Math.max(0, by - px), w = Math.min(im.naturalWidth, bx + bw + px) - x, h = Math.min(im.naturalHeight, by + bh + px) - y;
        if (!(w > 8 && h > 8)) return { text, res: [] };
        const k = Math.min(UP, 1500 / w), cv = new OffscreenCanvas(Math.round(w * k), Math.round(h * k)), g = cv.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(im, x, y, w, h, 0, 0, cv.width, cv.height);
        const n = ink(cv, [(bx - x) * k, (by - y) * k, bw * k, bh * k]);
        if (!n) return { text, res: [] };
        const sw = n.x1 - n.x0, sh = n.y1 - n.y0, W = Math.min(900, Math.round(H * sw / sh));
        const m = new OffscreenCanvas(n.W, n.h), mg = m.getContext("2d"), id = mg.createImageData(n.W, n.h);
        for (let i = 0; i < n.a.length; i++) { id.data[4 * i] = id.data[4 * i + 1] = id.data[4 * i + 2] = n.a[i] * 255; id.data[4 * i + 3] = 255; }
        mg.putImageData(id, 0, 0);
        const o = new OffscreenCanvas(W, H), og = o.getContext("2d");
        og.imageSmoothingQuality = "high";
        og.filter = "blur(0.8px)";
        og.drawImage(m, n.x0, n.y0, sw, sh, 0, 0, W, H);
        return { text, crop: cv, trim: [n.x0, n.y0, sw, sh], px: Math.round(sh / k), contrast: Math.round(n.contrast), ratio: sw / sh, W, want: grey(o, W), res: [] };
      });
      return this.words.map((t) => ({ text: t.text, found: !!t.want, px: t.px ?? 0, contrast: t.contrast ?? 0 }));
    },
    async score(batch) {
      const Z = 40;
      for (const f of batch) {
        const name = `t${this.n = (this.n ?? 0) + 1}`;
        let ff;
        try { ff = await new FontFace(name, `url(data:font/ttf;base64,${f.data})`).load(); } catch { continue; }
        document.fonts.add(ff);
        for (const t of this.words) {
          if (!t.want) continue;
          const o = new OffscreenCanvas(t.W, H), g = o.getContext("2d", { willReadFrequently: true }), n = [...t.text].length;
          g.font = `${Z}px ${name}`;
          const m = g.measureText(t.text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
          if (!(w > 0 && h > 0)) continue;
          // Tracking is the designer's choice, not the typeface's, so it is fitted before comparing.
          const ls = n > 1 ? Math.max(-0.06 * Z, Math.min(0.35 * Z, (t.ratio * h - w) / (n - 1))) : 0, full = w + ls * (n - 1);
          g.fillStyle = "#000"; g.fillRect(0, 0, t.W, H);
          g.fillStyle = "#fff"; g.filter = "blur(0.8px)";
          g.setTransform(t.W / full, 0, 0, H / h, 0, 0);
          g.letterSpacing = `${ls}px`;
          g.fillText(t.text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
          const s = like(t.want, grey(o, t.W)) - Math.abs(Math.log(full / h / t.ratio)) * 0.5;
          if (Number.isFinite(s)) t.res.push({ family: f.family, weight: f.weight, score: Math.round(s * 1000) / 1000 });
        }
        document.fonts.delete(ff);
      }
    },
    // The best weight of each family, best first.
    ranked(n) {
      return this.words.map((t) => {
        const best = new Map();
        for (const r of t.res.sort((a, b) => b.score - a.score)) if (!best.has(r.family)) best.set(r.family, r);
        t.best = [...best.values()];
        return t.best.slice(0, n);
      });
    },
    // One sheet per word: the crop on top, then the word in each finalist, numbered, at the same width.
    async sheet(i, faces) {
      const t = this.words[i], W = 640, k = W / t.trim[2], pad = 14, line = 26;
      const top = Math.min(260, Math.round(t.trim[3] * k)), rows = [];
      for (const [j, f] of faces.entries()) {
        const ff = await new FontFace(`s${i}_${j}`, `url(data:font/ttf;base64,${f.data})`).load();
        document.fonts.add(ff);
        rows.push(ff.family);
      }
      const cv = new OffscreenCanvas(W + 2 * pad, (top + line + pad) * (faces.length + 1) + pad), g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
      g.imageSmoothingQuality = "high";
      const label = (s, y) => { g.fillStyle = "#666"; g.font = "15px sans-serif"; g.letterSpacing = "0px"; g.fillText(s, pad, y + 17); };
      const fit = Math.min(1, top / (t.trim[3] * k));
      label("The picture", pad);
      g.drawImage(t.crop, ...t.trim, pad, pad + line, W * fit, t.trim[3] * k * fit);
      for (const [j, fam] of rows.entries()) {
        const y = pad + (top + line + pad) * (j + 1), Z = 100;
        label(`${j + 1}. ${faces[j].family} ${faces[j].weight}`, y);
        g.font = `${Z}px ${fam}`;
        const m = g.measureText(t.text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, n = [...t.text].length;
        const ls = n > 1 ? Math.max(-0.06 * Z, Math.min(0.35 * Z, (t.ratio * h - w) / (n - 1))) : 0, s = Math.min(W * fit / (w + ls * (n - 1)), top / h);
        g.save(); g.translate(pad, y + line); g.scale(s, s);
        g.fillStyle = "#111"; g.letterSpacing = `${ls}px`;
        g.fillText(t.text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
        g.restore();
      }
      const b = new Uint8Array(await (await cv.convertToBlob({ type: "image/jpeg", quality: 0.88 })).arrayBuffer());
      let s = "";
      for (let x = 0; x < b.length; x += 8192) s += String.fromCharCode(...b.subarray(x, x + 8192));
      return btoa(s);
    },
  };
}

// items: [{ text, box: [x, y, width, height] as fractions of the picture, also?: [family names to put on the sheet] }]
// -> [{ text, px, contrast, ranked: [{ family, weight, score }], sheet: base64 JPEG, shown: [the finalists, in order] }]
// px is the word's height in the picture; under about 16 a comparison says little.
// `source` stands in for Google Fonts in the tests.
export async function identify(page, picture, items, { show = 6, source = fonts } = {}) {
  const got = source([...new Set(items.map((i) => i.text).join(""))].join(""));
  await page.evaluate(setup);
  const found = await page.evaluate(([src, list]) => globalThis.faces.open(src, list), [picture, items]);
  const { faces, missed } = await got;
  for (let i = 0; i < faces.length; i += 60) await page.evaluate((b) => globalThis.faces.score(b), faces.slice(i, i + 60));
  const ranked = await page.evaluate(() => globalThis.faces.ranked(1e4));
  const out = [];
  for (const [i, it] of items.entries()) {
    const all = ranked[i], top = all.slice(0, show);
    for (const name of it.also ?? []) {
      const r = all.find((x) => x.family.toLowerCase() === String(name).toLowerCase());
      if (r && !top.includes(r)) top.push(r);
    }
    const shown = top.map((r) => ({ ...r, data: faces.find((f) => f.family === r.family && f.weight === r.weight).data }));
    out.push({ ...found[i], ranked: all.slice(0, 12), shown: top, sheet: shown.length ? await page.evaluate(([n, s]) => globalThis.faces.sheet(n, s), [i, shown]) : null });
  }
  return { words: out, faces: faces.length, missed };
}
