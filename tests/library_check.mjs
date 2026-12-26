// HOP-121: how the Library shelves a save (hopper-api/library.ts) and how the feels sort reads and checks its reply
// (hopper-design/feels.ts). Pure, no network, no model.  Run: node --experimental-strip-types tests/library_check.mjs
import { family, fontsOf, shelve, styleOf, stylesInWords, stylesOf, tonesOf, partsShown, shelvePage, clipOf } from "../supabase/functions/hopper-api/library.ts";
import { buildFeelsTool, feelFacts, feelsFrom, feelsPrompt } from "../supabase/functions/hopper-design/feels.ts";
import { existsSync } from "node:fs";
import { FREE, OTHERS, faceName, facesOf } from "../app/typefaces.js";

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

// Captured pages (HOP-122)
const two = [{ path: "a", w: 1440, h: 1000 }, { path: "b", w: 720, h: 500 }], sec = { kind: "hero", name: "Top", top: 0, bottom: 2005, dark: true };
const pageRow = { id: "p", note_id: "n", url: "https://www.example.com/work/", at: "2026-12-01", s: { height: 2000, parts: ["a", "b"], sections: [sec] }, palette: [{ hex: "#FFFFFF", share: 90 }, { hex: "#2d62a8", share: 10 }], summary: "", parts: two };
const shelf = shelvePage(pageRow, { a: "A", b: "B" });
same([shelf.name, shelf.height, shelf.key, shelf.summary], ["example.com/work", 2000, "#2d62a8", null], "a page is named by its address, measured at 1440 across its parts, and keyed by its strongest colour");
same(shelf.sections, [{ kind: "hero", name: "Top", top: 0, bottom: 2000, dark: true, leftover: false }], "a section never runs past the foot of the page");
same(shelvePage(pageRow, { a: "A" }), null, "a page with a missing picture stays off the shelf");
same(shelvePage({ ...pageRow, s: { ...pageRow.s, height: 3000 } }, { a: "A", b: "B" }).sections, [], "sections read from an older capture of another height are not shown");
same(shelvePage({ ...pageRow, clip: true }, { a: "A", b: "B" }).clip, true, "a page says whether it has a recording");
same(clipOf({ path: "scrolls/x.mp4", track: [0, 9], every: 0.5, seconds: 1, height: 900, reached: 900, at: "t", bytes: 5 }, { "scrolls/x.mp4": "V" }), { src: "V", seconds: 1, height: 900, reached: 900, track: [0, 9], every: 0.5, at: "t" }, "a recording comes with its address and its track");
same([clipOf({ failed: 2, error: "x" }, {}), clipOf(null, {})], [null, null], "a failed or missing recording is none at all");
same(shelvePage({ ...pageRow, s: null }, { a: "A", b: "B" }).sections, [], "a page not read yet still shelves");
same([partsShown(pageRow).length, partsShown({ parts: two, s: { sections: [], parts: ["b"] } }).map((x) => x.path), partsShown({ parts: two, s: { sections: [], parts: ["gone"] } }).length], [2, ["b"], 2], "a page shows the pictures its sections were read from, or all of them if those are gone");

// Typefaces (app/typefaces.js)
same([fontsOf({ measured: ["Inter", ""], guesses: [{ name: "Jost", confidence: "high" }] }), fontsOf({ guesses: [{ name: "Jost", confidence: "high" }, { name: "Lora" }, {}] }), fontsOf({ measured: [] })],
  [[["Inter", "page"]], [["Jost", "high"], ["Lora", "low"]], []], "a measured page names its typefaces; otherwise the read's guesses stand, with how sure it was");
// Lettering compared with Google's typefaces (HOP-118)
const seen = [{ words: "Ritüel", label: "confirmed", face: "Bagel Fat One", url: "https://fonts.google.com/specimen/Bagel+Fat+One", score: 0.97 }, { words: "Nocturne", label: "lookalike", face: "Cormorant", differs: "The t.", may_be: "Canela" }, { words: "x", label: "lookalike" }, { label: "unknown" }];
same(fontsOf({ guesses: [{ name: "Jost", confidence: "high" }], lettering: seen }), [["Bagel Fat One", "confirmed"], ["Canela", "low"]], "once compared, a confirmed face stands and a lookalike never counts as the typeface");
same(fontsOf({ measured: ["Inter"], lettering: seen }), [["Inter", "page"]], "a page's own word still comes first");
same([shelve({ ...row, lettering: seen }).lettering.map((l) => l.label), "score" in shelve({ ...row, lettering: seen }).lettering[0], "lettering" in shelve(row)], [["confirmed", "lookalike"], false, false], "a save carries its checked lettering, without half-made entries");
same(shelve({ ...row, kind: "illustration", lettering: seen }).fonts.length, 2, "a picture with lettering says what it is set in");
same(FREE.filter((f) => !existsSync(new URL(`../app${f.file}`, import.meta.url)) || !f.feels.length || f.feels.includes(undefined)).map((f) => f.name), [], "every free typeface has its file and its feels");
same([new Set(FREE.map((f) => f.name)).size, Object.values(OTHERS).flatMap((o) => o[2]).filter((n) => !FREE.some((f) => f.name === n))], [FREE.length, []], "none is listed twice, and every lookalike is one of them");
for (const [raw, want] of [["__DM_Serif_Display_32f7f2", "DM Serif Display"], ["Geist-b25708523fe0f759", "Geist"], ["Inter Variable", "Inter"], ["bigShoulders", "Big Shoulders"], ["robotobold", "Roboto"], ["sohne-var", "Söhne"],
  ["ABC Diatype Medium", "ABC Diatype"], ["Aeonik Black", "Aeonik"], ["SF Pro (system UI)", "SF Pro"], ["Avenir Next Condensed", "Avenir Next Condensed"], ["Futura Extra Bold Oblique", "Futura"], ["Michroma / Orbitron-style extended display", "Michroma"],
  ["Madeup Tall", "Madeup Tall"], ["-apple-system", null], ["Line Rounded Icons", null], ["qxsr-n4", null], ["", null]]) same(faceName(raw), want, `${raw || "nothing"} is ${want}`);
same(facesOf({ where: "Specimens", title: "Specimen for 'Kent'", summary: "Set in Tolkienesque.", fonts: [["Lora", "low"]] }), [["Kent", "named"], ["Tolkienesque", "named"], ["Lora", "low"]], "a specimen that gives its own name is believed");
same(facesOf({ where: "Websites", title: "A Workman of Kent", fonts: [["Inter Display", "page"], ["Inter", "page"]] }), [["Inter", "page"]], "a page's title isn't read for names, and a typeface counts once");

console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
