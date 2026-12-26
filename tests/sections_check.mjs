// HOP-122: how a captured page is cut into sections (hopper-sections/cut.ts). Pure, no network, no model.
// Run: node --experimental-strip-types tests/sections_check.mjs
import { isDark, measuredHints, planSlices, sectionsFrom, snap } from "../supabase/functions/hopper-sections/cut.ts";

let failed = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };

// A made-up page picture: bands of colour, each [rows, grey], with a busy line of "text" where asked.
function page(width, bands, busy = []) {
  const height = bands.reduce((s, [h]) => s + h, 0), data = new Uint8ClampedArray(width * height * 4).fill(255);
  let y = 0;
  for (const [h, grey] of bands) { for (let i = y * width * 4; i < (y + h) * width * 4; i += 4) data[i] = data[i + 1] = data[i + 2] = grey; y += h; }
  for (const r of busy) for (let x = 0; x < width; x++) if (x % 8 < 4) data.fill(0, (r * width + x) * 4, (r * width + x) * 4 + 3);
  return { width, height, data };
}
const p = page(640, [[400, 250], [500, 20], [300, 250]]);

same(planSlices([{ height: 2000 }], 900).map((s) => [s.from, s.rows]), [[0, 667], [667, 666], [1333, 667]], "a page is cut into even slices");
same(planSlices([{ height: 500 }, { height: 700 }], 900).map((s) => [s.part, s.at]), [[0, 0], [1, 500]], "a page kept in two parts keeps them apart");
same([snap(p, 393), snap(p, 906)], [400, 900], "a start moves to the change of ground");
same(snap(page(640, [[600, 250]]), 300), 300, "with nothing to move to, it stays");
same(snap(page(640, [[600, 250]], [300, 301, 302]), 306), 303, "a start just under a line of text comes up to its foot");
same([isDark(p, 400, 900), isDark(p, 0, 400)], [true, false], "dark and light sections are told apart");

const slices = planSlices([p], 900); // two slices of 600 rows
const got = sectionsFrom({ sections: [{ slice: 1, y: 6, kind: "hero", name: " Big  words " }, { slice: 1, y: 396, kind: "features", name: "Dark band", leftover: true },
  { slice: 2, y: 303, kind: "footer", name: "Footer" }, { slice: 9, y: 0, kind: "cta", name: "Nowhere" }, { slice: 1, y: 20, kind: "carousel", name: "Unknown kind" }, { slice: 1, y: 500, kind: "cta", name: "" }] }, [p], slices);
same(got, [{ kind: "hero", name: "Big words", top: 0, bottom: 900, dark: false, leftover: false }, { kind: "features", name: "Dark band", top: 900, bottom: 2025, dark: true, leftover: true },
  { kind: "footer", name: "Footer", top: 2025, bottom: 2700, dark: false, leftover: false }], "sections run on from each other, at full page size, and bad entries are dropped");
same(sectionsFrom({ sections: [{ slice: 1, y: 0, kind: "header", name: "Bar" }, { slice: 1, y: 5, kind: "hero", name: "Hero" }] }, [page(640, [[600, 250]])]).map((s) => [s.kind, s.top, s.bottom]), [["hero", 0, 1350]], "two starts on one spot leave one section");
same(sectionsFrom({}, [p]), [], "no reply, no sections");
const two = sectionsFrom({ sections: [{ slice: 1, y: 0, kind: "hero", name: "A" }, { slice: 2, y: 100, kind: "footer", name: "B" }] }, [page(640, [[500, 250]]), page(320, [[400, 250]])]);
same(two.map((s) => [s.top, s.bottom]), [[0, 1575], [1575, 2925]], "parts of different widths join at full page size");

const blocks = [{ top: 0, height: 900, heading: "Hello" }, { top: 900, height: 1100 }, { top: 2000, height: 700, heading: "End" }];
same(measuredHints(blocks, 2700), "0: Hello\n900: (no heading)\n2000: End", "measured blocks help when the page is the one in the picture");
same([measuredHints(blocks, 5000), measuredHints(null, 900)], [null, null], "and are left out when it has changed height, or there are none");
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
