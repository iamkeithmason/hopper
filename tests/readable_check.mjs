// Reading a fetched page (supabase/functions/hopper-api/readable.ts): the article's text (HOP-113) and its own pictures
// with the paragraph each follows (HOP-49). Pure, no network.
// Run: node --experimental-strip-types tests/readable_check.mjs
import { readableParts, INLINE_MAX } from "../supabase/functions/hopper-api/readable.ts";

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const para = (n) => `<p>Paragraph ${n}. ${"Words that make an article long enough to count as one. ".repeat(3)}</p>`;

const html = `<html><body><header><img src="/logo.png" width="300"></header><article>
  <img src="/hero.jpg" alt="The &amp; hero">
  ${para(0)}
  <p>${"Text beside a picture. ".repeat(3)}<img data-src="/lazy.jpg" src="data:image/gif;base64,R0lG" alt="Lazy"></p>
  <figure><img srcset="/small.jpg 400w, /big.jpg 1600w" src="/small.jpg"><figcaption>Fig</figcaption></figure>
  ${para(2)}
  <img src="/avatar-keith.jpg"><img src="/tiny.png" width="40" height="40"><img src="/diagram.svg"><img src="https://t.co/pixel.gif" width="1" height="1">
  <img src="/hero.jpg">
  ${para(3)}
</article><footer><img src="/footer.jpg"></footer></body></html>`;
const r = readableParts(html);
check(r.text?.startsWith("Paragraph 0.") && r.text.split("\n\n").length === 4, "text kept, four paragraphs", r.text?.slice(0, 60));
check(JSON.stringify(r.images.map((i) => [i.src, i.after])) === JSON.stringify([["/hero.jpg", -1], ["/lazy.jpg", 1], ["/big.jpg", 1]]),
  "pictures in order with their paragraphs; lazy src and widest srcset; logo, avatar, tiny, svg, pixel, repeats and footer left out",
  r.images.map((i) => [i.src, i.after]));
check(r.images[0].alt === "The & hero" && r.images[2].alt === null, "alt text decoded, missing alt is null", r.images.map((i) => i.alt));
const many = `<article>${para(0)}${para(5)}${para(6)}${Array.from({ length: 40 }, (_, i) => `<img src="/p${i}.jpg">`).join("")}${para(1)}</article>`;
check(readableParts(many).images.length === INLINE_MAX * 2, "candidates capped at twice the keep limit (some fail to download)", readableParts(many).images.length);
check(readableParts(`<main><p>Short.</p><img src="/x.jpg"></main>`).images.length === 0 && !readableParts(`<main><p>Short.</p></main>`).text,
  "no article text, no pictures", null);

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
