// The Library (HOP-121): saved designs browsed by feel, type and colour. A second way into the notes, never a second
// filing: everything here is worked out from what is already kept (design reads, page reads, measured palettes, and the
// feels hopper-design chose), with no model call. Pure functions, tested by tests/library_check.mjs.

// ---- Type: the read's own classifications, put under sixteen styles by rule. The order matters: first match wins.
const STYLE_RULES: [string, RegExp][] = [
  ["uncial", /uncial|insular|celtic|lombardic|tolkien|calligraphic display/],
  ["blackletter", /blackletter|rotunda|gothic display|fraktur/],
  ["nouveau", /nouveau|jugendstil|arts and crafts|inline/],
  ["inscriptional", /inscription|incised|glyphic|flared|roman capitals|classical serif cap|monoline roman/],
  ["pixel", /pixel|bitmap/],
  ["mono", /monospace|typewriter/],
  ["script", /script|brush|handwrit|hand-letter|hand letter|hand-drawn|calligraph|casual display/],
  ["slab", /slab/],
  ["didone", /didone|high-contrast|display serif|serif display|swash/],
  ["oldstyle", /old-?style|humanist serif|venetian|garalde|book serif|text serif|distressed letterpress/],
  ["transitional", /transitional|serif/],
  ["rounded", /rounded|fat display/],
  ["wide", /wide geometric|extended|condensed|compressed|athletic/],
  ["geometric", /geometric/],
  ["humanist", /humanist/],
  ["grotesque", /grotesque|grotesk|sans/],
];
export const STYLES = STYLE_RULES.map(([k]) => k);
// Lettering that is only in the picture's small print says nothing about the design's voice.
const NOT_THE_VOICE = /caption|running head|\(header\)|placeholder|in imagery|\(cjk\)|small sans labels|logo wordmarks/;

export function styleOf(words: string): string | null {
  const c = words.toLowerCase();
  if (NOT_THE_VOICE.test(c)) return null;
  const t = c.replace(/sans[- ]serif/g, "sans");
  return STYLE_RULES.find(([, re]) => re.test(t))?.[0] ?? null;
}
export const stylesOf = (classes: unknown): string[] =>
  [...new Set((Array.isArray(classes) ? classes : []).map((c) => styleOf(String(c))).filter((k): k is string => !!k))];

// A captured page is read as a whole, so its type is a sentence ("Headlines are in a high-contrast serif, body text in a
// neutral grotesque sans"): the phrases that name a kind of letter, in the order they are said.
const LETTER = /(?:[a-z][\w-]*,? ){0,3}(?:sans(?:[- ]serif)?|serifs?|grotesque|grotesk|slab|script|blackletter|monospaced?|pixel fonts?|display face)\b/gi;
export const stylesInWords = (text: unknown): string[] =>
  [...new Set((String(text ?? "").match(LETTER) ?? []).map(styleOf).filter((k): k is string => !!k))].slice(0, 3);

// ---- Colour, in CIELAB: the hue family of a colour, and a palette's tones.
export function lab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function lch(hex: string): [number, number, number] {
  const [l, a, b] = lab(hex);
  return [l, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
}
export function family(hex: string): string {
  const [l, c, h] = lch(hex);
  if (c < 9 || (c < 14 && l < 25)) return l < 24 ? "black" : l > 93 ? "white" : "grey";
  if (l < 13) return "black";
  if (h >= 340 || h < 18) return l > 52 ? "pink" : c > 30 ? "red" : "purple";
  if (h < 45) return c > 32 && l < 62 ? "red" : l >= 62 ? "pink" : "brown";
  if (h < 82) return c < 30 && l > 66 ? "beige" : l < 50 || c < 34 ? "brown" : "orange";
  if (h < 108) return c < 34 && l > 62 ? "beige" : l < 48 || c < 22 ? "brown" : "yellow";
  if (h < 168) return "green";
  if (h < 222) return "teal";
  return h < 293 ? "blue" : "purple";
}
type Swatch = [string, number]; // hex, share of the picture in %
export function tonesOf(p: Swatch[]): string[] {
  const c = p.map(([hex, share]) => ({ w: Math.max(share, 1), v: lch(hex) }));
  if (!c.length) return [];
  const out: string[] = [], sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const total = sum(c.map((x) => x.w)), light = sum(c.map((x) => x.w * x.v[0])) / total;
  // Square roots, so a large plain ground doesn't drown the colours set on it.
  const s = c.map((x) => ({ w: Math.sqrt(x.w), v: x.v })), S = sum(s.map((x) => x.w)), chroma = sum(s.map((x) => x.w * x.v[1])) / S;
  const earth = sum(s.filter(({ v: [l, ch, h] }) => h >= 35 && h <= 125 && ch >= 12 && ch <= 58 && l >= 18 && l <= 78).map((x) => x.w));
  if (earth / S > 0.42 && chroma < 42) out.push("Earthy");
  if (chroma > 8 && chroma < 23) out.push("Muted");
  if (chroma > 24 && c.some((x) => x.v[1] > 58 && x.w >= 4)) out.push("Vivid");
  if (light < 34) out.push("Dark");
  if (light > 86) out.push("Pale");
  const hued = s.filter((x) => x.v[1] > 14);
  if (!hued.length) return [...out, "Greys"];
  const pull = (test: (h: number) => boolean) => sum(hued.filter((x) => test(x.v[2])).map((x) => x.w * x.v[1])) / sum(hued.map((x) => x.w * x.v[1]));
  if (pull((h) => h < 105 || h > 335) > 0.8 && chroma > 11) out.push("Warm");
  if (pull((h) => h > 150 && h < 310) > 0.7 && chroma > 8) out.push("Cool");
  const rad = Math.PI / 180, mid = Math.atan2(sum(hued.map((x) => Math.sin(x.v[2] * rad))), sum(hued.map((x) => Math.cos(x.v[2] * rad)))) / rad;
  if (hued.length > 2 && hued.length >= s.length * 0.6 && hued.every((x) => Math.abs(((x.v[2] - mid + 540) % 360) - 180) < 20)) out.push("One hue");
  return out;
}

// ---- One save on the shelves.
const WHERE: Record<string, string> = { typography: "Specimens", palette: "Palettes", "brand-identity": "Brand", logo: "Brand", product: "Brand", packaging: "Brand",
  poster: "Print", editorial: "Print", "game-layout": "Print", "web-ui": "Websites", "app-ui": "Apps", dashboard: "Apps",
  illustration: "Illustration", photography: "Photos", interior: "Photos" };
export const PICTURE_KINDS = ["illustration", "photography", "interior"]; // off the shelves until Keith asks for them

export type SaveRow = { id: string; note_id: string; title: string; at: string | Date; kind: string | null; summary: string | null;
  palette: any; classes?: unknown; type_words?: string | null; guesses?: unknown; measured?: unknown; lettering?: unknown; feels: string[] | null; feels_by: string | null };

// What a save is set in: [name, how sure]. A measured page names its own typefaces ("page"); a picture's are the read's
// guesses, with its confidence. The names are as found: app/typefaces.js tidies them. Once hopper-type has compared the
// lettering (HOP-118), its answer replaces the guesses: a confirmed face, or the name it may be when nothing free matched.
export function fontsOf(r: Pick<SaveRow, "guesses" | "measured" | "lettering">): [string, string][] {
  const measured = (Array.isArray(r.measured) ? r.measured : []).filter((n) => typeof n === "string" && n).map((n): [string, string] => [n, "page"]);
  if (measured.length) return measured;
  const checked = letteringOf(r.lettering);
  if (checked.length) return checked.flatMap((l): [string, string][] => l.label === "confirmed" ? [[l.face!, "confirmed"]] : l.may_be ? [[l.may_be, "low"]] : []);
  return (Array.isArray(r.guesses) ? r.guesses : []).filter((g: any) => typeof g?.name === "string" && g.name).map((g: any): [string, string] => [g.name, g.confidence ?? "low"]);
}

// Each piece of lettering with its label, as the save's sheet shows it.
export type Checked = { words: string; label: "confirmed" | "lookalike" | "unknown" | "drawn"; face?: string; url?: string; evidence?: string; differs?: string; may_be?: string };
export const letteringOf = (raw: unknown): Checked[] => (Array.isArray(raw) ? raw : [])
  .filter((l: any) => l?.words && (["unknown", "drawn"].includes(l.label) || (["confirmed", "lookalike"].includes(l.label) && l.face)))
  .map(({ words, label, face, url, evidence, differs, may_be }: any) => ({ words, label, face, url, evidence, differs, may_be }));

export function shelve(r: SaveRow) {
  const p = (Array.isArray(r.palette) ? r.palette : []).filter((c: any) => /^#[0-9a-f]{6}$/i.test(c?.hex ?? ""))
    .map((c: any) => ({ hex: String(c.hex).toLowerCase(), role: c.role, share: Number(c.share) || 1 }));
  // The colour that speaks for the palette: the strongest one, weighed by how much of it there is and by its role.
  const loud = p.map((c) => ({ c, chroma: lch(c.hex)[1] })).filter((x) => x.chroma > 16)
    .map((x) => ({ hex: x.c.hex, w: Math.sqrt(x.c.share) * x.chroma * (["brand", "accent"].includes(x.c.role) ? 1.3 : 1) })).sort((a, b) => b.w - a.w)[0]?.hex ?? null;
  const picture = PICTURE_KINDS.includes(r.kind ?? ""), lettering = letteringOf(r.lettering);
  return {
    id: r.id, note: r.note_id, title: r.title, at: r.at, where: WHERE[r.kind ?? ""] ?? "Print", summary: r.summary || null,
    feels: r.feels ?? [], sorted: r.feels != null, mine: r.feels_by === "keith",
    styles: picture ? [] : r.classes ? stylesOf(r.classes) : stylesInWords(r.type_words), fonts: picture && !lettering.length ? [] : fontsOf(r), ...(lettering.length ? { lettering } : {}),
    palette: p.map((c): Swatch => [c.hex, c.share]), key: loud, hue: loud ? family(loud) : "neutral",
    light: Math.round(lch(loud ?? p[0]?.hex ?? "#808080")[0]),
    hues: [...new Set(p.filter((c) => c.share >= 3 || ["brand", "accent"].includes(c.role)).map((c) => family(c.hex)))],
    tones: tonesOf(p.map((c): Swatch => [c.hex, c.share])),
  };
}

// ---- One captured page on the Pages shelf (HOP-122). Section positions are px down the page at 1440 wide.
export type PagePart = { path: string; w: number; h: number };
const PAGE_W = 1440;
// The parts its sections were read from: a very tall page is read only so far down, and shown only that far.
export function partsShown(r: { parts: PagePart[]; s: any }): PagePart[] {
  const read = Array.isArray(r.s?.sections) && Array.isArray(r.s.parts) ? new Set(r.s.parts) : null;
  const some = read ? r.parts.filter((p) => read.has(p.path)) : r.parts;
  return some.length ? some : r.parts;
}
export function shelvePage(r: { id: string; note_id: string; url: string; at: string | Date; s: any; palette: any; summary: string | null; parts: PagePart[]; clip?: boolean }, urls: Record<string, string>) {
  const parts = partsShown(r).map((p) => ({ src: urls[p.path] ?? null, w: p.w, h: p.h }));
  if (parts.some((p) => !p.src || !p.w || !p.h)) return null;
  const height = Math.round(parts.reduce((sum, p) => sum + p.h * PAGE_W / p.w, 0));
  let name = r.url;
  try { const u = new URL(r.url); name = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, ""); } catch { /* shown as it is */ }
  const palette = (Array.isArray(r.palette) ? r.palette : []).filter((c: any) => /^#[0-9a-f]{6}$/i.test(c?.hex ?? "")).map((c: any): Swatch => [String(c.hex).toLowerCase(), Number(c.share) || 1]);
  const key = palette.map(([hex]) => ({ hex, c: lch(hex)[1] })).sort((a, b) => b.c - a.c)[0]?.hex ?? null;
  // A page photographed again at another height waits for a new read rather than showing the old cuts.
  const fits = Array.isArray(r.s?.sections) && Math.abs((r.s.height ?? 0) - height) < height * 0.02;
  return { id: r.id, note: r.note_id, url: r.url, name, at: r.at, summary: r.summary || null, height, parts, key, unusable: r.s?.unusable === true, clip: r.clip === true,
    sections: fits ? r.s.sections.map((x: any) => ({ kind: x.kind, name: x.name, top: x.top, bottom: Math.min(x.bottom, height), dark: !!x.dark, leftover: !!x.leftover })) : [] };
}
// A page's scroll recording (hopper-scroll), as the player needs it: where it is, and how far down the page it is when.
export function clipOf(c: any, urls: Record<string, string>) {
  const src = c?.path && urls[c.path];
  return src && Array.isArray(c.track) && c.track.length > 1 ? { src, seconds: c.seconds, height: c.height, reached: c.reached, track: c.track, every: c.every, at: c.at } : null;
}
