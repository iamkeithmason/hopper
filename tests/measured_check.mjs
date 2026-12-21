// Measured-page helpers in hopper-mcp (HOP-58, HOP-76, HOP-109): the partial sitemap from a note's captured pages, the
// tokens summary, the voice read input (HOP-108), the motion brief and the differences compare_benchmark lists. Pure functions, no database.
// Run: node --experimental-strip-types tests/measured_check.mjs
import { differences, motionBrief, pageText, siteMap, tokensSummary, voiceInput } from "../supabase/functions/hopper-mcp/measured.ts";

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got, null, 1)}`}`); if (!ok) failed++; };

// Pages read from 21 Dec 2026 carry nav links with paths and the site's own links.
const v2 = siteMap([
  { url: "https://ex.com/", copy: { v: 2, navs: [{ where: "header", labels: ["Work", "About", "Contact"],
    links: [{ label: "Work", path: "/work" }, { label: "About", path: "/about" }, { label: "Contact", path: "/contact" }] }],
    site_links: [{ path: "/work/alpha", label: "Alpha" }, { path: "/work/beta", label: "Beta" }, { path: "/", label: "Home" }] } },
  { url: "https://ex.com/work/alpha/", copy: { v: 2, navs: [{ where: "header", labels: ["Work", "About", "Contact"],
    links: [{ label: "Work", path: "/work" }, { label: "About", path: "/about" }, { label: "Contact", path: "/contact" }] }],
    site_links: [{ path: "/work/beta", label: "Next: Beta" }] } },
]);
check(v2?.site === "ex.com" && v2.pages_held === 2 && v2.built_from === "links", "sitemap from links", v2);
check(v2?.nav === "Work | About | Contact" && v2.nav_pages_not_held?.join() === "/work,/about,/contact", "nav in order, with the nav pages not held", v2);
check(v2?.tree?.[0]?.startsWith("/ ") && v2.tree.some((l) => /^    \/work\/alpha "Alpha" \(held\)/.test(l)), "tree nests held pages under their parents", v2?.tree);
check(v2?.tree?.some((l) => /\/work\/beta .*linked from 2 held pages/.test(l)), "a page not held counts the held pages linking to it", v2?.tree);

// Pages read before: nav labels only, matched to the held pages' addresses.
const v1 = siteMap([
  { url: "https://www.tedgoas.com", copy: { v: 1, navs: [{ where: "header", labels: ["Home", "Work", "Bio"] }] } },
  { url: "https://www.tedgoas.com/bio", copy: { v: 1, navs: [{ where: "header", labels: ["Home", "Work", "Bio"] }] } },
  { url: "https://www.tedgoas.com/work/dialpad/", copy: { v: 1, navs: [] } },
]);
check(v1?.built_from === "nav labels and addresses" && v1.nav === "Home | Work | Bio", "older pages: labels matched to held addresses and their parents", v1);
check(v1?.tree?.some((l) => /^  \/work "Work" \(in nav\)$/.test(l)) && v1.tree.some((l) => /\/work\/dialpad \(held\)/.test(l)), "older pages: parents from addresses", v1?.tree);
check(siteMap([{ url: "https://ex.com/", copy: { v: 2 } }]) === null, "no sitemap for one page", null);

const tokens = { v: 1, spacing: { base_px: 8, scale_px: [8, 16, 24], uses: {} }, radii: [{ px: "12", uses: 3 }], shadows: [{ shadow: "rgba(0, 0, 0, 0.2) 0px 2px 8px 0px", uses: 3 }],
  colours: { page: "#ffffff", text: "#111111", primary: "#0066cc", surfaces: [], text_colours: [] },
  components: { buttons: [{ kind: "filled", fill: "#0066cc", radius: 8, padding: "12 20", height: 44, type: "16px 600", text: "Start", count: 2, states: { hover: ["background"] } }], inputs: [], cards: [], chips: [] },
  states_read: true };
const ts = tokensSummary(tokens);
check(ts.spacing === "base 8 px; 8 16 24" && ts.radii === "12 px (3)" && ts.colours.primary === "#0066cc" && !("surfaces" in ts.colours), "tokens summary", ts);
check(/filled, fill #0066cc.*radius 8.*44px tall.*changes on hover.*"Start", x2/.test(ts.buttons[0]), "a button look in one line", ts.buttons);
check(tokensSummary(tokens, true) === tokens && tokensSummary(null) === null, "full gives everything; nothing gives null", null);

const motion = { moves: true, trigger: "load", libraries: ["gsap"], entrance: { count: 6, looping: 0, duration_ms: { median: 600, min: 400, max: 900 }, delay_ms: { median: 0, max: 300 },
  easings: [{ easing: "ease-out", uses: 6 }], travel_px: { median_y: 24, median_x: 0, max: 40 }, fades: 6, staggers: [{ items: 4, step_ms: 80 }] },
  scroll_reveals: { count: 0 }, reduced_motion: { honoured: false, still_moving: ["h1"] } };
const mb = motionBrief(motion);
check(/6 animations; median 600 ms \(400 to 900\); delays up to 300 ms; easing ease-out; travel 24 px; 6 fades; staggers 4 items every 80 ms/.test(mb.entrance)
  && mb.scroll_reveals === "none" && mb.reduced_motion === "not honoured: h1", "motion brief", mb);

const spring = "linear(" + Array.from({ length: 50 }, (_, i) => `${i / 49} ${i * 2}%`).join(", ") + ")";
const sb = motionBrief({ ...motion, entrance: { ...motion.entrance, easings: [{ easing: spring, uses: 3 }] } });
check(/easing linear\(\) curve of 50 stops/.test(sb.entrance) && sb.entrance.length < 300, "a long linear() easing is shortened", sb.entrance);
const type = (body, big) => ({ at_1440: { treatment_count: 5, body: { size_px: body, line_height: 1.5 }, sizes_px: [big, body], families: ["Inter"], contrast_summary: { text_elements_below_aa: 0 } } });
const diff = differences({ type: type(18, 72), motion, tokens }, { type: type(16, 48), motion: { ...motion, entrance: { ...motion.entrance, duration_ms: { median: 300 } } },
  tokens: { ...tokens, components: { buttons: [{ ...tokens.components.buttons[0], radius: 4 }] } } });
check(diff.includes("desktop body size: benchmark 18 px, yours 16 px") && diff.includes("desktop largest to body: benchmark 4x, yours 3x"), "type differences", diff);
check(diff.includes("families: the same (Inter)") && diff.includes("entrance median duration: benchmark 600 ms, yours 300 ms"), "same values said as the same; motion differences", diff);
check(diff.includes("main button radius: benchmark 8 px, yours 4 px"), "token differences", diff);

// HOP-108: the voice read sees counts, outline and the running text, capped, in page order.
const copy = { v: 2, lang: "en", ctas: { primary: ["Start free"], secondary: [] }, navs: [{ where: "header", labels: ["Work", "About"] }],
  sections: [{ kind: "hero", heading: "We build calm tools", words: 12 }],
  blocks: [{ role: "h1", text: "We build calm tools" }, { role: "p", text: "You get   your evenings back. We promise!" },
           { role: "button", text: "Start free" }, { role: "nav a", text: "Work" }, ...Array.from({ length: 40 }, () => ({ role: "p", text: "x".repeat(400) }))] };
const vi = voiceInput(copy);
check(vi.text.startsWith("h1: We build calm tools\np: You get your evenings back. We promise!\nbutton: Start free"), "voice input keeps page order and tidies spaces", vi.text.slice(0, 120));
check(!vi.text.includes("nav a") && vi.text.length <= 6000, "voice input leaves out nav links and stays under 6,000 characters", vi.text.length);
check(vi.counts.person.we === 2 && vi.counts.person.you === 2 && vi.counts.exclamations === 1 && vi.counts.button_verbs[0] === "start (2)", "voice counts come along", vi.counts);
check(pageText(copy, false).headings_and_buttons[0] === "h1: We build calm tools", "pageText still gives headings and buttons", null);

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
