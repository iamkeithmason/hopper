// HOP-118: how a comparison becomes a label (hopper-type/label.ts). Pure, no network, no model.
// Run: node --experimental-strip-types tests/type_check.mjs
import { isClear, isReadable, itemsFrom, pageOf, settle } from "../supabase/functions/hopper-type/label.ts";

let failed = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };

const raw = { words: " Our  life ", test: "life", left: 100, top: 50, width: 200, height: 40, made: "type", odd: "f", guesses: ["Gotham", "", "Inter"] };
const [it] = itemsFrom({ lettering: [raw] }, 1000, 500);
same([it.words, it.box, it.guesses], ["Our life", [0.1, 0.1, 0.2, 0.08], ["Gotham", "Inter"]], "a word's box becomes fractions of the picture");
same(itemsFrom({ lettering: [{ ...raw, left: 900 }] }, 1000, 500)[0].box[2], 0.1, "a box is cut at the picture's edge");
same(itemsFrom({ lettering: [{ ...raw, left: 1200 }, { ...raw, test: "I" }, { ...raw, width: "x" }, { ...raw, words: "" }] }, 1000, 500), [], "a box outside the picture, one letter, no size or no words is dropped");
same([itemsFrom({ lettering: [raw, raw, raw, raw] }, 1000, 500).length, itemsFrom(undefined, 1, 1), itemsFrom({ lettering: [{ ...raw, made: "drawn", test: "" }] }, 1000, 500).length], [3, [], 1], "three at most, none from no answer, and hand lettering needs no test word");

const word = (scores, more = {}) => { const ranked = scores.map((score, i) => ({ family: ["Alpha", "Beta Sans", "Gamma"][i], weight: 400, score })); return { text: "life", found: true, px: 60, contrast: 200, ranked, shown: ranked, sheet: "x", ...more }; };
const says = (label, face = 1, differs = "") => ({ word: 1, label, face, evidence: "The f.", differs });
const l = (w, v, i = it) => { const r = settle(i, w, v); return [r.label, r.face ?? null, r.by ?? null, r.may_be ?? null]; };

same([isClear(word([0.97, 0.74])), isClear(word([0.97, 0.94])), isClear(word([0.9, 0.5])), isClear(word([0.97, 0.74], { px: 16 }))], [true, false, false, false], "only a high score, far ahead, on readable lettering settles it alone");
same(l(word([0.97, 0.74])), ["confirmed", "Alpha", "measure", null], "a clear winner is confirmed by the measure");
same(l(word([0.95, 0.94]), says("confirmed", 2)), ["confirmed", "Beta Sans", "claude", null], "between close ones the judge picks");
same(l(word([0.86, 0.85]), says("confirmed")), ["lookalike", "Alpha", "claude", "Gotham"], "the judge can't confirm a face that overlaps poorly");
same(settle(it, word([0.86, 0.85]), says("confirmed")).differs, "The letters look alike, but the overlap is too low to be sure.", "and says why");
same(l(word([0.95, 0.94], { px: 16 }), says("confirmed")), ["lookalike", "Alpha", "claude", "Gotham"], "nor one from very small lettering");
same(l(word([0.92, 0.9]), says("lookalike", 1, "The t.")), ["lookalike", "Alpha", "claude", "Gotham"], "a lookalike keeps the paid name it may be");
same(settle({ ...it, guesses: ["alpha", "Gotham"] }, word([0.92, 0.9]), says("lookalike")).may_be, "Gotham", "but never its own");
same([l(word([0.92, 0.9]), says("unknown", 0)), l(word([0.92, 0.9]), says("lookalike", 9)), l(word([0.92, 0.9]))].map((x) => x[0]), ["unknown", "unknown", "unknown"], "no verdict, a finalist that isn't there, or none close is unknown");
same([l(word([0.5, 0.4]), says("confirmed"))[0], isReadable(word([0.5]))], ["unknown", false], "nothing near is unknown, and isn't sent to the judge");
same([l(word([0.97, 0.7], { px: 9 }))[0], l(word([], { found: false }))[0], l(undefined)[0], l(word([0.97, 0.7], { contrast: 10 }))[0]], ["unknown", "unknown", "unknown", "unknown"], "lettering too small, missing or faint is unknown");
same(l(undefined, undefined, { ...it, made: "drawn" }), ["drawn", null, null, null], "hand lettering is said to be drawn");
same(pageOf("Bagel Fat One"), "https://fonts.google.com/specimen/Bagel+Fat+One", "a face links to its own page");

console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
