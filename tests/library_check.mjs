// HOP-121: how the Library shelves a save (hopper-api/library.ts) and how the feels sort reads and checks its reply
// (hopper-design/feels.ts). Pure, no network, no model.  Run: node --experimental-strip-types tests/library_check.mjs
import { family, shelve, styleOf, stylesInWords, stylesOf, tonesOf } from "../supabase/functions/hopper-api/library.ts";
import { buildFeelsTool, feelFacts, feelsFrom, feelsPrompt } from "../supabase/functions/hopper-design/feels.ts";

let failed = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };

// Styles
for (const [words, want] of [["transitional serif", "transitional"], ["geometric sans-serif", "geometric"], ["neo-grotesque sans", "grotesque"], ["high-contrast serif", "didone"],
  ["old-style serif", "oldstyle"], ["slab serif", "slab"], ["monospace", "mono"], ["blackletter", "blackletter"], ["insular uncial", "uncial"], ["rounded sans", "rounded"],
  ["condensed sans", "wide"], ["brush script", "script"], ["humanist sans", "humanist"], ["pixel font", "pixel"], ["small caps (caption)", null], ["numerals", null]]) same(styleOf(words), want, `${words} is ${want}`);
same(stylesOf(["old-style serif", "garalde", "grotesque"]), ["oldstyle", "grotesque"], "each style once, in the read's order");
same(stylesOf(null), [], "no classifications, no styles");
same(stylesInWords("Headlines are in a high-contrast serif, with italics for taglines. Body text and UI are in a neutral grotesque sans."), ["didone", "grotesque"], "a page's sentence names its styles in order");
same(stylesInWords("One rounded geometric sans throughout. Feature headings are lowercase."), ["rounded"], "a page set in one face has one style");
same(stylesInWords("Colour is mostly white."), [], "a sentence with no type in it");

// Colours
for (const [hex, want] of [["#c0392b", "red"], ["#e07b39", "orange"], ["#4f8a55", "green"], ["#3b73b9", "blue"], ["#1a1a1a", "black"], ["#ffffff", "white"], ["#d9c3a0", "beige"], ["#7b5236", "brown"]]) same(family(hex), want, `${hex} is ${want}`);
same(tonesOf([]), [], "an empty palette has no tones");
same(tonesOf([["#111111", 80], ["#777777", 20]]), ["Dark", "Greys"], "near-black and grey");
same(tonesOf([["#fdf9f0", 75], ["#8f2a2a", 5]]).includes("Pale"), true, "cream paper is pale");

const row = { id: "a", note_id: "n", title: "T", at: "2026-12-01", kind: "web-ui", summary: "S", palette: [{ hex: "#FFFFFF", role: "background", share: 90 }, { hex: "#5acc02", role: "brand", share: 2 }, { hex: "nope" }],
  classes: ["geometric sans"], feels: ["Playful"], feels_by: "keith" };
const s = shelve(row);
same([s.key, s.hue, s.where, s.styles, s.mine, s.sorted, s.palette.length], ["#5acc02", "green", "Websites", ["geometric"], true, true, 2], "a save finds its key colour, place and style");
same([shelve({ ...row, kind: "illustration" }).styles, shelve({ ...row, feels: null }).sorted], [[], false], "pictures carry no type, and an unsorted save says so");
same([shelve({ ...row, palette: null }).hue, shelve({ ...row, palette: null }).tones], ["neutral", []], "a save with no palette still shelves");

// The feels sort
const FEELS = [{ name: "Warm", description: "Cosy." }, { name: "Quiet", description: "Hushed." }, { name: "Precise", description: "Exact." }, { name: "Playful", description: "Bright." }];
const got = feelsFrom({ saves: [{ n: 1, feels: ["Warm", "Warm", "Cosy", "Quiet", "Precise", "Playful"] }, { n: 2, feels: [] }, { n: 2, feels: ["Warm"] }, { n: 9, feels: ["Warm"] }, { n: "x", feels: ["Warm"] }, { n: 3 }] }, 3, FEELS);
same([...got], [[1, ["Warm", "Quiet", "Precise"]], [2, []]], "known names, three at most, each save once; an empty list means none fits; a skipped save waits");
same([...feelsFrom(undefined, 3, FEELS)], [], "no reply sorts nothing");
const facts = feelFacts({ design: { summary: "A poster", mood: ["calm"], palette: [{ name: "cream" }], relevance_to_owner: "private", how_to_borrow: "long" } });
same(facts, { shows: "A poster", mood: ["calm"], colours: ["cream"] }, "the sort gets the read's words, never the reason for saving");
same(feelFacts({ page: { summary: "A page", type_and_colour: "Serif" } }).kind, "web page", "a captured page is described by its page read");
same(buildFeelsTool(FEELS).input_schema.properties.saves.items.properties.feels.items.enum.length, 4, "the sort may only use the listed feels");
same(feelsPrompt(FEELS).includes("- Quiet: Hushed."), true, "the list's own meanings are what the sort is given");

console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
