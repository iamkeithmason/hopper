// Light or full capture (HOP-69, supabase/functions/hopper-api/routing.ts) and the page outline (readable.ts). Pure, no network.
// Run: node --experimental-strip-types tests/routing_check.mjs
import { borrowFrom, decide } from "../supabase/functions/hopper-api/routing.ts";
import { readFileSync } from "node:fs";
import { outlineOf } from "../supabase/functions/hopper-api/readable.ts";

let failed = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const page = { url: "https://example.com/", medium: "web-page", medium_inferred: true, borrow: [] };
const tier = (x) => decide({ ...page, ...x }).tier;

same(tier({}), "light", "a page with no reason is light");
same(tier({ why_saved: "Gift idea for my sister" }), "light", "a reason that isn't about design is light");
same(tier({ why_saved: "Layout to borrow for the new site" }), "full", "a reason naming the layout is full");
same(decide({ ...page, why_saved: "Nice typography and colour palette" }).borrow, ["type", "palette"], "what the reason names becomes the borrow");
same(decide({ ...page, why_saved: "Nice typography" }).inferred, true, "marked inferred");
same(borrowFrom("Kept for its features, not its layout or fonts"), [], "what comes after a not is passed over");
same(borrowFrom("Emotion, transition to a new job, card game, landing pages we could write"), [], "words that only look like design are passed over");
same(tier({ borrow: ["illustration"] }), "light", "a stated borrow the picture holds is light");
same(tier({ borrow: ["illustration", "motion"] }), "full", "a stated borrow only the page can teach is full");
same(decide({ ...page, borrow: ["illustration"], why_saved: "love the layout" }).borrow, ["illustration"], "a stated borrow beats the reason");
same(decide({ ...page, borrow: ["type"], borrow_inferred: true, why_saved: "a recipe" }).tier, "light", "an inferred borrow follows the reason when it changes");
for (const url of ["https://x.com/a/status/1", "https://www.youtube.com/watch?v=1", "https://uk.pinterest.com/pin/1", "https://www.behance.net/gallery/1/a", "https://example.com/a.pdf"])
  same(tier({ url, why_saved: "Great layout" }), "light", `${new URL(url).host}${url.endsWith("pdf") ? " file" : ""} is light whatever the reason`);
same(tier({ url: "https://netflix.com/", why_saved: "Great layout" }), "full", "a site whose name ends like x.com is still a page");
same(tier({ medium: "print-page", medium_inferred: false, borrow: ["layout"] }), "light", "a print page linked for reference is light");
same(tier({ medium: "app-screen", medium_inferred: true, borrow: ["layout"] }), "full", "a guessed medium doesn't hold a page back");
same(tier({ asked: true }), "full", "asking for it is enough");
same(tier({ asked: true, url: "https://x.com/a/status/1" }), "full", "even for a post");
same(tier({ asked: false, borrow: ["layout"] }), "light", "asking for light holds it back");
same(tier({ asked: true, url: null }), "light", "without a web address there is nothing to photograph");
same(outlineOf(`<nav><h2>Menu</h2></nav><h1>Big <em>idea</em></h1><h2>One &amp; two</h2><h2>One &amp; two</h2><h4>Small</h4><h3>Deep</h3><footer><h2>Links</h2></footer>`),
  [{ level: 1, text: "Big idea" }, { level: 2, text: "One & two" }, { level: 3, text: "Deep" }], "the outline keeps h1 to h3 in order, without menus, footers or repeats");
// The API's save code has many locals; one named like the function that chooses the capture would hide it (22 Dec 2026: "route").
const api = readFileSync(new URL("../supabase/functions/hopper-api/index.ts", import.meta.url), "utf8");
same([/async function chooseCapture\(/.test(api), /(?:const|let|var) chooseCapture\b/.test(api), (api.match(/[^n] chooseCapture\(n\.id|\(chooseCapture\(n\.id/g) ?? []).length], [true, false, 3],
  "the save and both edits (app and Claude) reach the function that chooses the capture");
console.log(failed ? `\n${failed} failed` : "\nall passed"); process.exit(failed ? 1 : 0);
