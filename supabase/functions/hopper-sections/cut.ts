// How a captured page is cut into named sections (HOP-122). Pure helpers, tested by tests/sections_check.mjs; the
// fetching and the model call are in index.ts. Positions are always px down the page at PAGE_W wide, whatever size the
// stored picture is, so a page kept in several parts or scaled down reads the same.
export const PAGE_W = 1440;
export const KINDS = ["hero", "header", "features", "work", "cards", "logos", "pricing", "quotes", "faq", "form", "cta", "figures", "about", "media", "text", "footer"] as const;
export type Kind = typeof KINDS[number];
export type Section = { kind: Kind; name: string; top: number; bottom: number; dark: boolean; leftover: boolean };
// One stored part of the page: its small picture, decoded.
export type Part = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

export const SLICE = 900; // rows of the small picture in one slice, about two desktop screens
const MIN_SECTION = 40;   // px of page: thinner than this is a slip, not a section

// Where each slice sits: which part, its rows there, and its first row down the whole stack.
export function planSlices(parts: { height: number }[], size = SLICE) {
  const out: { part: number; from: number; rows: number; at: number }[] = [];
  let at = 0;
  parts.forEach((p, part) => {
    // Even slices, so the last one is never a sliver.
    const n = Math.max(1, Math.ceil(p.height / size));
    for (let i = 0; i < n; i++) {
      const from = Math.round((p.height * i) / n), to = Math.round((p.height * (i + 1)) / n);
      out.push({ part, from, rows: to - from, at: at + from });
    }
    at += p.height;
  });
  return out;
}

const lum = (d: Part["data"], i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

// How busy a row is (light to dark along it) and its mean colour.
function rowOf(p: Part, y: number) {
  let busy = 0, r = 0, g = 0, b = 0, n = 0, last = -1;
  for (let x = 0; x < p.width; x += 4) {
    const i = (y * p.width + x) * 4, l = lum(p.data, i);
    if (last >= 0) busy += Math.abs(l - last);
    last = l; r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++;
  }
  return { busy: busy / n, mean: [r / n, g / n, b / n] };
}

// The model points at a place to within a few rows. Move it to the nearest clean edge: a change of ground first, then a
// quiet row; a place with neither stays put.
export function snap(p: Part, y: number, reach = 14): number {
  if (y <= 0 || y >= p.height) return Math.max(0, Math.min(p.height, y));
  let best = y, low = Infinity;
  for (let k = Math.max(1, y - reach); k <= Math.min(p.height - 1, y + reach); k++) {
    const a = rowOf(p, k - 1), b = rowOf(p, k);
    const step = Math.hypot(a.mean[0] - b.mean[0], a.mean[1] - b.mean[1], a.mean[2] - b.mean[2]);
    const cost = Math.min(a.busy, b.busy) * 2 - Math.min(step, 40) + Math.abs(k - y) * 0.35;
    if (cost < low) { low = cost; best = k; }
  }
  return best;
}

export function isDark(p: Part, from: number, to: number): boolean {
  let sum = 0, n = 0;
  for (let y = Math.max(0, from); y < Math.min(p.height, to); y += 6) for (let x = 0; x < p.width; x += 8) { sum += lum(p.data, (y * p.width + x) * 4); n++; }
  return n > 0 && sum / n < 96;
}

// The reply, checked and placed. Each section runs from its start to the next one's, so nothing overlaps; the first
// starts at the top. Starts come as a slice number and rows down it.
export function sectionsFrom(input: any, parts: Part[], slices = planSlices(parts)): Section[] {
  const offsets: number[] = []; let H = 0, px = 0;
  const pxOf = parts.map((p) => PAGE_W / p.width), pageAt: number[] = [];
  for (const [i, p] of parts.entries()) { offsets.push(H); pageAt.push(px); H += p.height; px += p.height * pxOf[i]; }
  const known = new Set<string>(KINDS);
  const starts = (Array.isArray(input?.sections) ? input.sections : []).flatMap((s: any) => {
    const sl = slices[Number(s?.slice) - 1], y = Number(s?.y);
    const name = String(s?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!sl || !Number.isFinite(y) || !known.has(s.kind) || !name) return [];
    const row = sl.from + Math.max(0, Math.min(sl.rows - 1, Math.round(y)));
    return [{ kind: s.kind as Kind, name, leftover: s.leftover === true, part: sl.part, row: snap(parts[sl.part], row) }];
  }).sort((a: any, b: any) => a.part - b.part || a.row - b.row);
  if (!starts.length) return [];
  starts[0].part = 0; starts[0].row = 0;
  const at = (s: any) => Math.round(pageAt[s.part] + s.row * pxOf[s.part]);
  const out: Section[] = [];
  for (const [i, s] of starts.entries()) {
    const next = starts[i + 1], top = out.length ? out[out.length - 1].bottom : 0, bottom = next ? at(next) : Math.round(px);
    if (bottom - top < MIN_SECTION) continue; // two starts on one spot: the later one takes it
    const end = next && next.part === s.part ? next.row : parts[s.part].height;
    out.push({ kind: s.kind, name: s.name, top, bottom, dark: isDark(parts[s.part], s.row, end), leftover: s.leftover });
  }
  if (out.length) out[out.length - 1].bottom = Math.round(px);
  return out;
}

// Hopper measured each page's blocks when it was captured, with their first headings. They help only while the page is
// still the one in the picture: the two must be close in height.
export function measuredHints(blocks: any, pageH: number): string | null {
  const list = (Array.isArray(blocks) ? blocks : []).filter((b) => Number.isFinite(b?.top) && b.height >= 80);
  const end = Math.max(0, ...list.map((b: any) => b.top + b.height));
  if (list.length < 3 || Math.abs(end - pageH) > pageH * 0.04) return null;
  return list.map((b: any) => `${b.top}: ${String(b.heading ?? "").replace(/\s+/g, " ").slice(0, 80) || "(no heading)"}`).join("\n");
}
