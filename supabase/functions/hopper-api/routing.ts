// HOP-69 (22 Dec 2026): which capture a saved page gets. Every save gets the light one (address, title, the page's text,
// its headings, its preview picture). The full one (screenshots, section tiles, measured type and motion) costs up to
// two minutes of a real browser and a paid page read, so it runs only when the note calls for it, in this order:
// 1. asked for outright (page_screenshot, or "Capture the whole page" later), or ruled out the same way;
// 2. the medium: only a live web page can be photographed, and a post, a video or a gallery's picture is its own thing;
// 3. borrow, when Keith or Claude said it: what a picture alone can't teach needs the page;
// 4. otherwise his reason for saving it, when it names one of those things ("layout to borrow for..."). What it names is
//    kept as the note's borrow, marked inferred.
// The project isn't a signal: checked on 22 Dec 2026, it would have sent unrelated saves to a full capture.
// The reason is matched by plain words here; no model sees it. Pure: tests/routing_check.mjs runs it under Node.

export const MEDIA = ["web-page", "app-screen", "print-page", "book-page", "image", "video"];
export const BORROWS = ["layout", "type", "palette", "component", "voice", "motion", "illustration", "identity", "documentation", "mockup"];
// What only the live page can teach. Illustration, documentation and mockup are already in the light capture's picture.
export const NEEDS_PAGE = ["layout", "type", "palette", "component", "voice", "motion", "identity"];
// Hopper starts at most this many full captures a day by itself; ones asked for don't count.
export const AUTO_FULL_PER_DAY = 10;

const POSTS = /(^|\.)(x\.com|twitter\.com|youtube\.com|youtu\.be|vimeo\.com|instagram\.com|tiktok\.com|facebook\.com|threads\.net|threads\.com|bsky\.app|reddit\.com|linkedin\.com|pinterest\.[a-z.]+|pin\.it|behance\.net|dribbble\.com|artstation\.com)$/i;
const FILE = /\.(pdf|jpe?g|png|webp|gif|avif|svg|mp4|webm|mov|mp3|zip|epub)$/i;

const WORDS: [string, RegExp][] = [
  ["layout", /\b(layouts?|page structure|grid system|web ?design|page design|site design|design (reference|inspiration))\b/i],
  ["type", /\b(typograph\w*|typefaces?|typesetting|type scale|fonts?|lettering)\b/i],
  ["palette", /\b(palettes?|colou?r schemes?|colou?rs)\b/i],
  ["component", /\b(ui components?|component (kit|library|design)|buttons?|navigation|nav bar)\b/i],
  ["voice", /\b(copywriting|microcopy|tone of voice)\b/i],
  ["motion", /\b(animations?|animated|motion design|page transitions?|micro-?interactions?|scroll effects?)\b/i],
  ["illustration", /\b(illustrations?|engravings?)\b/i],
  ["identity", /\b(branding|brand identity|visual identity|logos?)\b/i],
];

// What a reason for saving names. "not the layout" doesn't count: the words after a "not", up to the next stop, are passed over.
export function borrowFrom(why?: string | null): string[] {
  const t = String(why ?? "").replace(/\b(?:not|never|rather than|ignore)\b[^.,;:!?\n]*/gi, " ");
  return WORDS.filter(([, re]) => re.test(t)).map(([k]) => k);
}

export type Decision = { tier: "light" | "full"; why: string; borrow: string[]; inferred: boolean };
export function decide(n: { url?: string | null; medium?: string | null; medium_inferred?: boolean; borrow?: string[] | null; borrow_inferred?: boolean;
  why_saved?: string | null; asked?: boolean | null }): Decision {
  const stated = n.borrow?.length && !n.borrow_inferred ? n.borrow : [];
  const borrow = stated.length ? stated : borrowFrom(n.why_saved);
  const inferred = !stated.length && borrow.length > 0;
  const light = (why: string): Decision => ({ tier: "light", why, borrow, inferred });
  const full = (why: string): Decision => ({ tier: "full", why, borrow, inferred });
  let u: URL;
  try { u = new URL(String(n.url ?? "")); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { return light("no web page to photograph"); }
  if (n.asked === true) return full("asked for");
  if (n.asked === false) return light("asked for light");
  if (n.medium === "video") return light("a video");
  if (n.medium && n.medium !== "web-page" && !n.medium_inferred) return light(`kept as ${/^[aeiou]/.test(n.medium) ? "an" : "a"} ${n.medium}, not a web page`);
  if (POSTS.test(u.hostname)) return light("a post, whose own pictures are kept");
  if (FILE.test(u.pathname)) return light("a file, not a page");
  const needs = borrow.filter((b) => NEEDS_PAGE.includes(b));
  if (needs.length) return full(`${inferred ? "the reason for saving names" : "to learn"} ${needs.join(", ")}`);
  return light(borrow.length ? "its picture holds what it was saved for" : "nothing says it was saved for its design");
}
