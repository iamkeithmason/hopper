// HOP-118: the measuring half of typeface identification (app/api/_faces.js) in a real browser. Words are drawn in some of the
// Library's own typefaces, squashed as JPEG, and must be told from all 119 of them. No network, no model.
// Run: (cd app && npm install --ignore-scripts --no-save puppeteer-core) then: node tests/faces_check.mjs   CHROME= sets the browser.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { FAMILIES, identify } from "../app/api/_faces.js";
import { itemsOf } from "../app/api/faces.js";
import { FREE } from "../app/typefaces.js";

const puppeteer = createRequire(new URL("../app/package.json", import.meta.url))("puppeteer-core");
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

const file = (f) => readFileSync(new URL(`../app${f.file}`, import.meta.url)).toString("base64");
const source = async () => ({ faces: FREE.map((f) => ({ family: f.name, weight: 400, data: file(f) })), missed: 0 });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/opt/pw-browsers/chromium", headless: true, args: ["--no-sandbox"] });

// The word at (60, 60) on a coloured ground, with another line close under it. -> the picture and the word's box in fractions
async function draw(name, text, { size = 48, ink = "#2b3a35", ground = "#d8cfc0", track = 0, slack = 0 } = {}) {
  const pg = await browser.newPage(), f = FREE.find((x) => x.name === name);
  const r = await pg.evaluate(async (d, text, size, ink, ground, track, slack) => {
    document.fonts.add(await new FontFace("t", `url(data:font/woff2;base64,${d})`).load());
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = 900; c.height = 260;
    g.fillStyle = ground; g.fillRect(0, 0, 900, 260);
    g.fillStyle = ink; g.font = `${size}px t`; g.letterSpacing = `${track * size}px`;
    const m = g.measureText(text), h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight - track * size;
    g.fillText(text, 60 + m.actualBoundingBoxLeft, 60 + m.actualBoundingBoxAscent);
    g.font = "14px sans-serif"; g.letterSpacing = "3px"; g.fillText("ANOTHER LINE BELOW IT", 60, 60 + h + 18);
    return { src: c.toDataURL("image/jpeg", 0.6), box: [(60 + slack) / 900, (60 + slack) / 260, (w - slack) / 900, (h - slack) / 260] };
  }, file(f), text, size, ink, ground, track, slack);
  await pg.close();
  return r;
}
async function best(name, text, how) {
  const { src, box } = await draw(name, text, how), pg = await browser.newPage();
  const out = await identify(pg, src, [{ text, box, also: ["Poppins"] }], { source });
  await pg.close();
  return out.words[0];
}

for (const [name, text, how, what] of [
  ["Fraunces", "Designer", {}, "a serif"], ["Poppins", "Everyday", { track: 0.08 }, "a widely tracked sans"], ["Cormorant Garamond", "Nocturne", { ink: "#f4ead2", ground: "#1c2430" }, "pale on dark"],
  ["Lora", "Japandi", { slack: 3 }, "a box a few pixels tight"]]) {
  const w = await best(name, text, how);
  check(w.found && w.ranked[0].family === name && w.ranked[0].score > 0.9, `${what}: ${name} comes first (${w.ranked[0]?.family} ${w.ranked[0]?.score}, then ${w.ranked[1]?.family} ${w.ranked[1]?.score})`);
}
{
  // Close cousins trade places when the type is small, which is why Claude looks at the finalists.
  const w = await best("EB Garamond", "frittered", { size: 26 });
  check(w.shown.slice(0, 3).some((x) => x.family === "EB Garamond"), `small type: EB Garamond is among the first three (${w.ranked.slice(0, 3).map((x) => x.family).join(", ")})`);
}
const w = await best("Fraunces", "Designer", {});
check(w.shown.length === 7 && w.shown[6].family === "Poppins", "a face Claude asked about joins the six finalists on the sheet");
check(Buffer.from(w.sheet, "base64").subarray(0, 2).toString("hex") === "ffd8", "the sheet is a JPEG");
check(w.px > 40 && w.px < 60, `the word's height is measured without the line below it (${w.px} px)`);
{
  const { src } = await draw("Lora", "Japandi"), pg = await browser.newPage();
  const { words: [none] } = await identify(pg, src, [{ text: "Nothing", box: [0.9, 0.8, 0.05, 0.1] }], { source });
  check(!none.found && none.sheet === null && !none.ranked.length, "an empty patch finds nothing and says so");
}
await browser.close();

check(FAMILIES.length > 1600 && FAMILIES.some(([f, w]) => f === "Bagel Fat One" && w.length === 1), `the list covers Google Fonts (${FAMILIES.length} families)`);
check(itemsOf([{ text: "ok", box: [0, 0, 1, 1] }, { text: "a", box: [0, 0, 1, 1] }, { text: "wide", box: [0, 0, 2, 1] }]).length === 1 && !itemsOf("x").length, "words with no letters to compare or a box outside the picture are refused");
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
