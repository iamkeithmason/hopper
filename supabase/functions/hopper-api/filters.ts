// HOP-65: filtering notes by the site a link is from, how the note arrived, and what it holds. Each is a chip, like the
// steps of a search (HOP-92), so they combine with words, times, kinds, colours and projects.
// Pure: tests/filters_check.mjs runs it under Node.

export type Facts = { route: string | null; hosts: string[] | null; link_kind: string | null; pictures: number; clip: boolean };
export type FilterKind = "site" | "route" | "holds";
export const FILTER_KINDS: FilterKind[] = ["site", "route", "holds"];

// Sites that go by several addresses, under one name.
const FAMILIES: [string, string, RegExp][] = [
  ["pinterest", "Pinterest", /(^|\.)pinterest\.[a-z.]+$|^pin\.it$/],
  ["x", "X", /(^|\.)(x|twitter)\.com$|^t\.co$/],
  ["youtube", "YouTube", /(^|\.)youtube(-nocookie)?\.com$|^youtu\.be$/],
  ["substack", "Substack", /(^|\.)substack\.com$/],
  ["amazon", "Amazon", /(^|\.)amazon\.[a-z.]+$|^(amzn|a)\.(eu|to|co)$/],
  ["wikipedia", "Wikipedia", /(^|\.)wikipedia\.org$/],
  ["instagram", "Instagram", /(^|\.)instagram\.com$/],
  ["linkedin", "LinkedIn", /(^|\.)linkedin\.com$|^lnkd\.in$/],
  ["artstation", "ArtStation", /(^|\.)artstation\.com$/],
  ["behance", "Behance", /(^|\.)behance\.net$/],
  ["deviantart", "DeviantArt", /(^|\.)deviantart\.com$/],
  ["figma", "Figma", /(^|\.)figma\.com$/],
  ["reddit", "Reddit", /(^|\.)reddit\.com$|^redd\.it$/],
  ["medium", "Medium", /(^|\.)medium\.com$/],
];
export function siteOf(host: string): { v: string; label: string } {
  const h = host.toLowerCase().replace(/^(www\d?|m|mobile)\./, "");
  const f = FAMILIES.find(([, , re]) => re.test(h));
  return f ? { v: f[0], label: f[1] } : { v: h, label: h };
}

// How a note arrived, in Keith's words. The app's own two routes are one.
export const ROUTES: { v: string; label: string; routes: string[] }[] = [
  { v: "share", label: "Shared from my phone", routes: ["share"] },
  { v: "app", label: "Added in Hopper", routes: ["app", "new"] },
  { v: "extension", label: "Browser extension", routes: ["extension"] },
  { v: "mcp", label: "Saved by Claude", routes: ["mcp"] },
  { v: "keep-import", label: "From Google Keep", routes: ["keep-import"] },
  { v: "blog-import", label: "From my blog", routes: ["blog-import"] },
  { v: "notion-clip", label: "From Notion", routes: ["notion-clip"] },
];
const routeOf = (f: Facts) => ROUTES.find((r) => r.routes.includes(f.route ?? ""))?.v ?? null;

// What a note holds, one answer each, in the order of the card's corner icon (mediaKinds); a post's clip is a video.
export const HOLDS: { v: string; label: string }[] = [
  { v: "video", label: "Video" }, { v: "audio", label: "Audio" }, { v: "pdf", label: "PDF" },
  { v: "set", label: "Several pictures" }, { v: "link", label: "Link" }, { v: "picture", label: "One picture" },
  { v: "note", label: "Words only" },
];
export function holdsOf(f: Facts): string {
  if (f.link_kind && ["video", "audio", "pdf"].includes(f.link_kind)) return f.link_kind;
  if (f.clip) return "video";
  if (f.pictures > 1) return "set";
  if (f.link_kind || f.hosts?.length) return "link";
  return f.pictures === 1 ? "picture" : "note";
}

const sites = (f: Facts) => new Map((f.hosts ?? []).filter(Boolean).map((h) => { const s = siteOf(h); return [s.v, s.label]; }));
export function passes(f: Facts | undefined, c: { t: string; v?: string }): boolean {
  if (!f) return false;
  if (c.t === "site") return sites(f).has(c.v!);
  if (c.t === "route") return routeOf(f) === c.v;
  if (c.t === "holds") return holdsOf(f) === c.v;
  return true;
}
export function validFilter(c: { t: string; v?: string }): boolean {
  return c.t === "site" ? !!c.v && c.v.length < 100 : c.t === "route" ? ROUTES.some((r) => r.v === c.v) : HOLDS.some((h) => h.v === c.v);
}

// The choices for the filter sheet, each with how many notes it would leave. A group's counts keep the other two
// groups' picks but not its own, so its other choices can still be switched to. Sites most used first; the rest in
// their own order; nothing with no notes, except what is picked now.
export function choices(all: Facts[], picked: { t: string; v?: string; label: string }[]) {
  const out: Record<FilterKind, { t: FilterKind; v: string; label: string; count: number }[]> = { site: [], route: [], holds: [] };
  for (const t of FILTER_KINDS) {
    const others = picked.filter((c) => FILTER_KINDS.includes(c.t as FilterKind) && c.t !== t);
    const left = all.filter((f) => others.every((c) => passes(f, c)));
    const n = new Map<string, number>(), names = new Map<string, string>();
    const add = (v: string | null, label?: string) => { if (v) { n.set(v, (n.get(v) ?? 0) + 1); if (label) names.set(v, label); } };
    for (const f of left) {
      if (t === "site") for (const [v, label] of sites(f)) add(v, label);
      else add(t === "route" ? routeOf(f) : holdsOf(f));
    }
    const mine = picked.find((c) => c.t === t);
    if (mine?.v && !n.has(mine.v)) { n.set(mine.v, 0); names.set(mine.v, mine.label); }
    out[t] = t === "site"
      ? [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v, count]) => ({ t, v, label: names.get(v)!, count }))
      : (t === "route" ? ROUTES : HOLDS).filter((x) => n.has(x.v)).map((x) => ({ t, v: x.v, label: x.label, count: n.get(x.v)! }));
  }
  return out;
}
