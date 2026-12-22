// Reading a fetched page's HTML (hopper-api's pageMeta): HTML entities, the readable article text (HOP-113) and the
// article's own pictures with their places (HOP-49). Pure: tests/readable_check.mjs runs it under Node.

export const PAGE_TEXT_MAX = 100_000; // characters of a page's text kept (the extension's limit too, HOP-66)
export const decode = (t: string) => t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

// HOP-113 (19 Dec 2026, Keith chose full text plus a stored picture): a shared article keeps its whole readable text,
// not just the page's description. The text is read from the page's own HTML: the <article> if it holds the text,
// else <main>, else the body, without scripts, navigation, headers, footers, asides and forms. Headings, paragraphs,
// list items, quotes and preformatted blocks are kept in order, one to a paragraph. Under READABLE_MIN characters it
// isn't an article (a home page, an app), and the description stands. Pages that need a signed-in browser get their
// text from the extension instead (HOP-66). The tagger reads at most 4,000 characters and search embeds 800, so the
// longer text costs no more Claude credit; it costs about 10 KB of database a typical article.
export const READABLE_MIN = 500;
export const entity = (t: string) => t
  .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return " "; } })
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return " "; } })
  .replace(/&nbsp;/g, " ").replace(/&rsquo;|&lsquo;/g, "'").replace(/&rdquo;|&ldquo;/g, '"').replace(/&mdash;/g, "—")
  .replace(/&ndash;/g, "–").replace(/&hellip;/g, "…");
// HOP-49 (21 Dec 2026, Keith chose pictures that load only with "Read the whole text"): the article's own pictures,
// in reading order, each with the paragraph it follows (-1: before the first). Icons, logos, avatars, tracking pixels
// and anything marked under INLINE_MIN_PX wide are left out; at most INLINE_MAX are kept (see keepInline).
export type InlinePic = { src: string; alt: string | null; after: number };
export const INLINE_MAX = 12, INLINE_MIN_PX = 200;
const INLINE_SKIP = /avatar|logo|icon|emoji|gravatar|badge|sprite|pixel|spacer|tracking|placeholder|blank\.gif|1x1/i;
function inlinePic(tag: string, after: number): InlinePic | null {
  const attr = (k: string) => tag.match(new RegExp(`\\s${k}=["']([^"']*)["']`, "i"))?.[1];
  let src = attr("data-src") ?? attr("data-lazy-src") ?? attr("data-original") ?? attr("src");
  const set = attr("data-srcset") ?? attr("srcset");
  if (set) {
    // The widest candidate in a srcset ("a.jpg 640w, b.jpg 1280w"), else src.
    const best = set.split(",").map((c) => c.trim().split(/\s+/)).map(([u, w]) => ({ u, w: parseInt(w ?? "0") || 0 }))
      .filter((c) => c.u).sort((a, b) => b.w - a.w)[0];
    if (best && (!src || src.startsWith("data:") || best.w >= 600)) src = best.u;
  }
  if (!src || src.startsWith("data:") || /\.svg(\?|$)/i.test(src)) return null;
  const w = parseInt(attr("width") ?? ""), h = parseInt(attr("height") ?? "");
  if ((w && w < INLINE_MIN_PX) || (h && h < 60)) return null;
  if (INLINE_SKIP.test(`${src} ${attr("class") ?? ""} ${attr("alt") ?? ""}`)) return null;
  const alt = attr("alt");
  return { src: decode(src), alt: alt ? decode(entity(alt)).slice(0, 300) || null : null, after };
}
// HOP-69: the page's outline, its headings in order with their levels (h1 to h3), for the light capture. Site furniture
// (navigation, footer, asides, forms) is left out; a page with none simply has no outline.
export type Heading = { level: number; text: string };
export function outlineOf(html: string): Heading[] {
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|nav|footer|aside|form|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const out: Heading[] = [];
  for (const m of clean.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const text = decode(entity(m[2].replace(/<[^>]+>/g, " "))).slice(0, 160);
    if (text.length >= 2 && text !== out[out.length - 1]?.text) out.push({ level: Number(m[1]), text });
    if (out.length >= 60) break;
  }
  return out;
}

export function readableParts(html: string): { text?: string; images: InlinePic[] } {
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|nav|header|footer|aside|form|button|select|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const region = (tag: string) => clean.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*)<\\/${tag}>`, "i"))?.[1];
  const blocks = (part: string) => {
    const out: string[] = [], images: InlinePic[] = [];
    const pic = (tag: string) => {
      if (images.length >= INLINE_MAX * 2) return;
      const p = inlinePic(tag, out.length - 1);
      if (p && !images.some((x) => x.src === p.src)) images.push(p);
    };
    for (const m of part.matchAll(/<(h[1-6]|p|li|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1>|<img\b[^>]*>/gi)) {
      if (!m[1]) { pic(m[0]); continue; }
      const t = decode(entity(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")));
      if (t.length >= 2 && t !== out[out.length - 1]) out.push(m[1].toLowerCase() === "li" ? `• ${t}` : t);
      for (const img of m[2].matchAll(/<img\b[^>]*>/gi)) pic(img[0]);
    }
    return { text: out.join("\n\n"), images };
  };
  let got = { text: "", images: [] as InlinePic[] };
  for (const part of [region("article"), region("main"), region("body") ?? clean]) {
    if (!part) continue;
    got = blocks(part);
    if (got.text.length >= READABLE_MIN) break;
  }
  return got.text.length >= READABLE_MIN ? { text: got.text.slice(0, PAGE_TEXT_MAX), images: got.images } : { images: [] };
}

