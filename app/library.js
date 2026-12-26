// The Library (HOP-121, 25 Dec 2026): saved designs browsed by feel, type and colour, the third place beside Projects
// and Notes. It is a view over the notes, nothing is filed twice: hopper-api's "library" gives each save its feels, type
// styles and palette, and this file draws the shelves. Keith approved the look on the third mock-up (25 Dec).
//   Feel    each feel as two gallery windows, Type and Colour; a window opens that feel's page
//   Type    the sixteen styles; a style opens its page. Or free typefaces, and free ones like the paid (typefaces.js)
//   Colour  every palette, by hue or by feel
//   Pages   captured web pages by section or by site (pages.js, HOP-122)
// A tap on anything opens one save's sheet, where its feels can be changed. app.js hands over the shared helpers.

import { createPages } from "./pages.js";
import { createTypefaces } from "./typefaces.js";

const STYLES = {
  oldstyle: ["Old-style serif", "Soft contrast and slanted stress, close to the pen."],
  transitional: ["Transitional serif", "Sharper and more upright. The bookish middle ground."],
  didone: ["High-contrast serif", "Hairlines against heavy stems. Fashion, titles, luxury."],
  slab: ["Slab serif", "Blunt, square feet. Sturdy and workmanlike."],
  grotesque: ["Grotesque sans", "Plain and even. The default voice of products."],
  geometric: ["Geometric sans", "Built from circles and straight lines."],
  humanist: ["Humanist sans", "A sans that keeps the rhythm of handwriting."],
  rounded: ["Rounded sans", "Soft ends. Friendly and informal."],
  wide: ["Wide and condensed", "Letters stretched or squeezed for impact."],
  uncial: ["Uncial and insular", "Round manuscript capitals, Celtic and early Christian."],
  blackletter: ["Blackletter", "Broken strokes and dense texture."],
  inscriptional: ["Inscriptional", "Capitals drawn from carving, often flared."],
  nouveau: ["Art Nouveau, Arts and Crafts", "Drawn letters with swelling, plant-like curves."],
  script: ["Script and brush", "Joined or gestural, written by hand."],
  mono: ["Monospaced", "Every letter the same width. Code and typewriters."],
  pixel: ["Pixel", "Letters built on a visible grid."],
};
const STYLE_GROUPS = [["Serif", ["oldstyle", "transitional", "didone", "slab"]], ["Sans", ["grotesque", "geometric", "humanist", "rounded", "wide"]],
  ["Historic", ["uncial", "blackletter", "inscriptional", "nouveau"]], ["Hand", ["script"]], ["Machine", ["mono", "pixel"]]];
const WHERE = ["Specimens", "Brand", "Print", "Websites", "Apps"];
// The dot beside each hue's name: a stand-in for the family, not a colour from anyone's palette.
const HUES = { red: "#c0392b", orange: "#e07b39", yellow: "#e3b832", green: "#4f8a55", teal: "#2f8f8b", blue: "#3b73b9", purple: "#7d5aa6",
  pink: "#dc87a5", brown: "#7b5236", beige: "#d9c3a0", black: "#1a1a1a", grey: "#8f8f8f", white: "#ffffff" };
const HUE_WALLS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "beige", "black", "neutral"];
const TONES = ["Earthy", "Muted", "Vivid", "Dark", "Pale", "Warm", "Cool", "One hue", "Greys"];
// Every save with a feel is on its page; these only decide which come first in it, after the saves the feel leads.
const TYPICAL = {
  "Old-world": [["oldstyle", "blackletter", "uncial", "inscriptional", "nouveau"], ["Earthy", "Warm", "Muted"]],
  Crafted: [["nouveau", "script", "uncial", "oldstyle", "slab"], ["Earthy", "Warm", "Muted"]],
  Warm: [["oldstyle", "transitional", "slab", "rounded", "humanist", "didone"], ["Warm", "Earthy"]],
  Quiet: [["transitional", "humanist", "grotesque", "geometric"], ["Muted", "Pale"]],
  Scholarly: [["oldstyle", "transitional", "inscriptional"], ["Earthy", "Muted"]],
  Refined: [["didone", "inscriptional", "transitional"], ["Muted", "One hue", "Dark"]],
  Confident: [["grotesque", "wide", "slab", "geometric"], ["Vivid", "Dark"]],
  Playful: [["script", "rounded", "nouveau", "pixel"], ["Vivid", "Warm"]],
  Precise: [["geometric", "grotesque", "mono"], ["Cool", "One hue"]],
  Mystical: [["uncial", "blackletter", "inscriptional", "didone"], ["Dark", "One hue"]],
};
const NO_FEEL = "none"; // the page of saves no feel fits
const PAGE = 60;        // tiles drawn before Show all
const FRESH_MS = 10 * 60 * 1000;

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
const lum = (hex) => { const [r, g, b] = rgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function lab(hex) {
  const [r, g, b] = rgb(hex), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function createLibrary({ $, el, icon, api, toast, plural, copyHex, fmtDate, openNote, closeOverlay, onPlace }) {
  const lib = { feels: [], saves: null, pictures: null, at: 0, place: { shelf: "feel" }, by: "hue", pics: false,
    where: null, hue: null, tone: null, feel: null, all: {}, scroll: {} };
  const keyOf = (p) => [p.shelf, p.feel, p.style, p.part, p.by, p.kind, p.site].filter(Boolean).join("/");

  // ---- which saves
  const withType = () => lib.saves.filter((s) => s.styles.length);
  const withColour = () => (lib.pics && lib.pictures ? lib.saves.concat(lib.pictures) : lib.saves).filter((s) => s.palette.length > 1);
  const has = (s, feel) => (feel === NO_FEEL ? !s.feels.length : s.feels.includes(feel));
  function ranked(list, feel, type) {
    const [styles, tones] = TYPICAL[feel] || [[], []];
    const score = (s) => (s.feels[0] === feel ? 8 : 0) - s.feels.length / 10
      + (type ? (s.image ? 4 : 0) + (styles.includes(s.styles[0]) ? 2 : 0) : (s.palette.length > 2 ? 4 : 0) + (s.key ? 2 : 0) + s.tones.filter((t) => tones.includes(t)).length);
    return list.filter((s) => has(s, feel)).map((s) => [score(s), s]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  }
  const typeOf = (feel) => ranked(withType(), feel, true);
  const colourOf = (feel) => ranked(withColour(), feel, false);
  // For a window: saves not already showing in another, and one a note.
  function pick(list, n, used) {
    const out = [], notes = new Set();
    for (const s of [...list.filter((x) => !used.has(x.id)), ...list.filter((x) => used.has(x.id))]) {
      if (out.length === n) break;
      if (notes.has(s.note)) continue;
      out.push(s); notes.add(s.note); used.add(s.id);
    }
    return out;
  }
  // Palettes close to this one: each colour to its nearest in the other, large areas counting for more.
  const labs = (s) => (s.labs ??= s.palette.map(([hex, share]) => [lab(hex), Math.sqrt(share || 1)]));
  const gap = (A, B) => { let sum = 0, w = 0; for (const [a, k] of A) { sum += k * Math.min(...B.map(([b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))); w += k; } return sum / w; };
  function alike(s, from, n) {
    if (!s.palette.length) return [];
    const notes = new Set([s.note]);
    return from.filter((x) => x.note !== s.note && x.palette.length).map((x) => [gap(labs(s), labs(x)) + gap(labs(x), labs(s)), x]).sort((a, b) => a[0] - b[0])
      .filter(([, x]) => !notes.has(x.note) && notes.add(x.note)).slice(0, n).map((x) => x[1]);
  }

  // ---- pieces
  const ink = (s) => s?.key || s?.palette[0]?.[0] || "var(--brand-blue)";
  const strip = (s) => el("span", { class: "lib-strip", "aria-hidden": "true" }, s.palette.map(([hex, share]) => el("i", { style: `background:${hex};flex-grow:${Math.sqrt(share || 1).toFixed(2)}` })));
  const styleName = (s) => (s.styles[0] ? STYLES[s.styles[0]][0] : "");
  const plate = (s) => el("span", { class: "lib-plate" }, s.image
    ? el("img", { src: s.image, alt: "", loading: "lazy", onerror: (e) => e.target.replaceWith(el("span", { class: "lib-word" }, styleName(s) || s.title)) })
    : el("span", { class: "lib-word" }, styleName(s) || s.title));
  const typeTile = (s, want) => el("button", { type: "button", class: "lib-tile", "data-save": s.id, style: `--pc:${ink(s)}`, onclick: () => show(s, "type") },
    plate(s), el("span", { class: "lib-t" }, s.title),
    el("span", { class: "lib-m" }, want && s.styles[0] !== want ? `${STYLES[want][0]}, in support` : styleName(s), ` · ${s.where}`));
  const palTile = (s) => el("button", { type: "button", class: "lib-pal", "data-save": s.id, style: `--pc:${ink(s)}`, onclick: () => show(s, "colour") }, strip(s), el("span", { class: "lib-pt" }, s.title));
  const wall = (id, list, tile, cls, n = PAGE) => [
    el("div", { class: cls }, (lib.all[id] ? list : list.slice(0, n)).map(tile)),
    !lib.all[id] && list.length > n ? el("button", { type: "button", class: "chip-btn lib-more", onclick: () => { lib.all[id] = true; render(true); } }, `Show all ${list.length}`) : null];
  const chips = (label, names, now, set, count) => {
    const shown = names.filter((x) => x === now || count(x));
    return shown.length ? el("div", { class: "lib-chips", role: "group", "aria-label": label }, el("span", { class: "lib-k" }, label),
      shown.map((x) => el("button", { type: "button", class: "bk-pill", "aria-pressed": String(x === now), onclick: () => { set(x === now ? null : x); lib.all = {}; render(true); } },
        label === "Hue" ? el("i", { class: "lib-dot", style: `background:${HUES[x]}` }) : null, cap(x), el("span", { class: "n" }, String(count(x)))))) : null;
  };
  const seg = (label, opts, now, set) => el("span", { class: "seg", role: "group", "aria-label": label },
    opts.map(([v, t, n]) => el("button", { type: "button", "aria-pressed": String(v === now), onclick: () => v !== now && set(v) }, t, n != null ? el("span", { class: "n" }, String(n)) : null)));
  const picsToggle = () => el("div", { class: "lib-chips", role: "group", "aria-label": "Also" }, el("span", { class: "lib-k" }, "Also"),
    el("button", { type: "button", class: "bk-pill", "aria-pressed": String(lib.pics), onclick: togglePics }, "Illustration and photos"));
  const none = (text) => el("p", { class: "muted lib-none" }, text);
  const group = (name, n, ...kids) => el("section", { class: "lib-group" }, el("h3", {}, name, n == null ? null : el("span", { class: "lib-m" }, String(n))), ...kids);

  // ---- shelves
  // A gallery window: one large pane and two small, the same size however many saves are behind it.
  function win(name, list, used, go, cell) {
    const three = pick(list, 3, used);
    return el("button", { type: "button", class: "lib-win", style: `--pc:${ink(three[0])}`, onclick: go },
      el("span", { class: three.length < 3 ? "lib-pane few" : "lib-pane" }, three.map(cell)), el("span", { class: "lib-cap" }, el("b", {}, name), el("span", { class: "lib-m" }, String(list.length))));
  }
  function feelShelf() {
    const usedT = new Set(), usedC = new Set(), loose = lib.saves.filter((s) => !s.feels.length).length;
    const rows = lib.feels.map((f) => ({ f, t: typeOf(f.name), c: colourOf(f.name) })).filter((x) => x.t.length || x.c.length);
    return [
      el("div", { class: "lib-feels" }, rows.map(({ f, t, c }) => el("section", { "data-feel": f.name }, el("h3", {}, f.name),
        el("div", { class: "lib-wins" },
          t.length ? win("Type", t, usedT, () => go({ shelf: "feel", feel: f.name, part: "type" }), plate) : null,
          c.length ? win("Colour", c, usedC, () => go({ shelf: "feel", feel: f.name, part: "colour" }), strip) : null)))),
      loose ? el("p", { class: "lib-loose muted" }, `${plural(loose, "save")} ${loose === 1 ? "has" : "have"} no feel. `,
        el("button", { type: "button", class: "linkish", onclick: () => go({ shelf: "feel", feel: NO_FEEL, part: "type" }) }, "See them")) : null];
  }
  const back = (label, place) => el("button", { type: "button", class: "lib-back", onclick: () => go(place) }, icon("back"), label);
  function feelPage({ feel, part }) {
    const f = lib.feels.find((x) => x.name === feel), t = typeOf(feel), c = colourOf(feel);
    const okC = (s, hue, tone) => (!hue || s.hues.includes(hue) || s.hue === hue) && (!tone || s.tones.includes(tone));
    const list = part === "type" ? t.filter((s) => !lib.where || s.where === lib.where) : c.filter((s) => okC(s, lib.hue, lib.tone));
    return [
      el("div", { class: "lib-dock" }, back("All feels", { shelf: "feel" }),
        seg(feel === NO_FEEL ? "No feel" : feel, [["type", "Type", t.length], ["colour", "Colour", c.length]], part, (p) => go({ shelf: "feel", feel, part: p }, true))),
      el("div", { class: "lib-lead" }, el("h2", {}, feel === NO_FEEL ? "No feel yet" : feel), el("p", { class: "muted" }, f ? f.description : "None of the ten fits these, or Hopper hasn't sorted them yet. Open one to choose.")),
      part === "type" ? chips("Where", WHERE, lib.where, (v) => { lib.where = v; }, (x) => t.filter((s) => s.where === x).length)
        : [chips("Hue", Object.keys(HUES), lib.hue, (v) => { lib.hue = v; }, (x) => c.filter((s) => okC(s, x, lib.tone)).length),
           chips("Tone", TONES, lib.tone, (v) => { lib.tone = v; }, (x) => c.filter((s) => okC(s, lib.hue, x)).length), picsToggle()],
      list.length ? wall("page", list, part === "type" ? (s) => typeTile(s) : palTile, part === "type" ? "lib-grid" : "lib-wall")
        : none(lib.where || lib.hue || lib.tone ? "Nothing here has all of that. Take one filter off." : `No ${part === "type" ? "type" : "palettes"} here yet.`),
      part === "type" && f ? faces.few({ feel }) : null];
  }
  function typeShelf() {
    const all = withType(), used = new Set();
    return [faces.top("style"), STYLE_GROUPS.map(([name, ids]) => {
      const have = ids.map((id) => [id, all.filter((s) => s.styles[0] === id), all.filter((s) => s.styles.slice(1).includes(id))]).filter(([, lead, also]) => lead.length + also.length);
      return have.length ? group(name, null, el("div", { class: "lib-styles" }, have.map(([id, lead, also]) => {
        const face = pick([...lead.filter((s) => s.where === "Specimens" && s.image), ...lead.filter((s) => s.image), ...also.filter((s) => s.image), ...lead], 1, used)[0];
        return el("button", { type: "button", class: "lib-tile", "data-style": id, style: `--pc:${ink(face)}`, onclick: () => go({ shelf: "type", style: id }) },
          face ? plate(face) : el("span", { class: "lib-plate" }), el("span", { class: "lib-t" }, STYLES[id][0]), el("span", { class: "lib-d muted" }, STYLES[id][1]),
          el("span", { class: "lib-m" }, `${lead.length} lead · ${also.length} in support`));
      }))) : null;
    })];
  }
  function stylePage({ style }) {
    const all = withType().filter((s) => s.styles.includes(style)).sort((a, b) => a.styles.indexOf(style) - b.styles.indexOf(style));
    const ok = (s, feel, where) => (!feel || s.feels.includes(feel)) && (!where || s.where === where);
    const list = all.filter((s) => ok(s, lib.feel, lib.where));
    return [
      el("div", { class: "lib-dock" }, back("All styles", { shelf: "type" })),
      el("div", { class: "lib-lead" }, el("h2", {}, STYLES[style][0]), el("p", { class: "muted" }, STYLES[style][1])),
      chips("Feel", lib.feels.map((f) => f.name), lib.feel, (v) => { lib.feel = v; }, (x) => all.filter((s) => ok(s, x, lib.where)).length),
      chips("Where", WHERE, lib.where, (v) => { lib.where = v; }, (x) => all.filter((s) => ok(s, lib.feel, x)).length),
      list.length ? wall("page", list, (s) => typeTile(s, style), "lib-grid") : none("Nothing here has both. Take one filter off."), faces.few({ style })];
  }
  function colourShelf() {
    const all = withColour(), ok = (s, feel, hue, tone) => (!feel || s.feels.includes(feel)) && (!hue || s.hues.includes(hue) || s.hue === hue) && (!tone || s.tones.includes(tone));
    let list = all.filter((s) => ok(s, lib.feel, lib.hue, lib.tone));
    if (lib.hue) list = [...list.filter((s) => s.hue === lib.hue), ...list.filter((s) => s.hue !== lib.hue)];
    const plain = !lib.feel && !lib.hue;
    const walls = !plain ? null : lib.by === "hue"
      ? HUE_WALLS.map((h) => [h, h === "neutral" ? "Neutrals" : cap(h), list.filter((s) => s.hue === h).sort((a, b) => a.light - b.light)])
      : lib.feels.map((f) => [f.name, f.name, ranked(list, f.name, false)]);
    return [
      el("div", { class: "lib-tools" }, seg("Group palettes", [["hue", "By hue"], ["feel", "By feel"]], lib.by, (v) => { lib.by = v; lib.feel = lib.hue = null; lib.all = {}; render(true); })),
      chips("Feel", lib.feels.map((f) => f.name), lib.feel, (v) => { lib.feel = v; }, (x) => all.filter((s) => ok(s, x, lib.hue, lib.tone)).length),
      chips("Hue", Object.keys(HUES), lib.hue, (v) => { lib.hue = v; }, (x) => all.filter((s) => ok(s, lib.feel, x, lib.tone)).length),
      chips("Tone", TONES, lib.tone, (v) => { lib.tone = v; }, (x) => all.filter((s) => ok(s, lib.feel, lib.hue, x)).length), picsToggle(),
      !list.length ? none("No palette has all of that. Take one filter off.")
        : walls ? walls.filter(([, , items]) => items.length).map(([id, name, items]) => group(name, items.length, wall(id, items, palTile, "lib-wall", 12)))
        : wall("page", list, palTile, "lib-wall")];
  }

  // ---- drawing and moving about
  const flat = (kids) => kids.flat(4).filter(Boolean);
  function render(keep = false) {
    const { shelf, feel, style, kind, site } = lib.place, inside = !!(feel || style || kind || site), onPages = shelf === "pages";
    $("library").classList.toggle("inside", inside);
    $("lib-shelves").replaceChildren(...[["feel", "Feel"], ["type", "Type"], ["colour", "Colour"], ["pages", "Pages"]].map(([k, label]) =>
      el("button", { type: "button", "aria-pressed": String(k === shelf), onclick: () => (k !== shelf || inside) && go({ shelf: k }) }, label)));
    $("lib-meta").textContent = onPages ? pages.count() : lib.saves ? plural(lib.saves.length, "save") : "";
    if (!lib.saves && !onPages) { pages.stop(); return; }
    // A redraw after a filter keeps the page, each row of filters and the focus where they were.
    const box = $("lib-body"), y = scrollY, rows = keep ? [...box.querySelectorAll(".lib-chips")].map((r) => [r.getAttribute("aria-label"), r.scrollLeft]) : [];
    const at = keep && box.contains(document.activeElement) ? [document.activeElement.parentElement.getAttribute("aria-label"), document.activeElement.firstChild?.textContent || document.activeElement.textContent, document.activeElement.textContent.replace(/\d+$/, "")] : null;
    if (!onPages && !lib.saves.length) { box.replaceChildren(none("Nothing here yet. Pictures and pages you save for their design turn up here once Hopper has read them.")); return; }
    if (!onPages) pages.stop();
    box.replaceChildren(...flat([onPages ? pages.draw(lib.place) : feel ? feelPage(lib.place) : style ? stylePage(lib.place) : shelf === "type" ? (lib.place.by === "free" ? faces.page() : typeShelf()) : shelf === "colour" ? colourShelf() : feelShelf()]));
    if (!keep) return;
    for (const [label, x] of rows) { const r = [...box.querySelectorAll(".lib-chips")].find((c) => c.getAttribute("aria-label") === label); if (r) r.scrollLeft = x; }
    scrollTo({ top: y, behavior: "instant" });
    if (at) [...box.querySelectorAll(`[aria-label="${at[0]}"] button`)].find((b) => b.textContent.replace(/\d+$/, "") === at[2])?.focus({ preventScroll: true });
  }
  // Each page of the Library is a step Back undoes; switching Type | Colour inside a feel is not.
  function go(place, replace = false) {
    lib.scroll[keyOf(lib.place)] = scrollY;
    if (replace) history.replaceState({ ...history.state, library: place, save: undefined, mode: undefined, section: undefined, run: undefined }, ""); else history.pushState({ library: place }, "", "/");
    arrive(place);
  }
  function arrive(place, y = 0) {
    lib.place = place; lib.all = {}; lib.where = lib.hue = lib.tone = lib.feel = null; pages.clear(); faces.clear();
    render(); onPlace(); load();
    scrollTo({ top: y, behavior: "instant" });
  }
  async function load() {
    if (lib.place.shelf === "pages") { pages.load(); return; }
    if (lib.saves && Date.now() - lib.at < FRESH_MS) return;
    if (!lib.saves) $("lib-body").replaceChildren(none("Gathering your saved designs…"));
    if (lib.loading) return;
    lib.loading = true;
    try {
      const got = await api({ action: "library" });
      const first = !lib.saves;
      lib.feels = got.feels; lib.saves = got.saves; lib.pictures = null; lib.pics = false; lib.at = Date.now();
      if (lib.place.shelf === "pages") return; // Keith has moved on to Pages while these loaded
      render(!first);
      if (first && lib.wantY) scrollTo({ top: lib.wantY, behavior: "instant" });
      if (first && history.state?.save) ui.sheet(history.state);
    } catch (e) {
      if (!lib.saves && lib.place.shelf !== "pages") $("lib-body").replaceChildren(none(`Couldn't load the Library: ${e.message}`), el("button", { type: "button", class: "chip-btn lib-more", onclick: load }, "Try again"));
    } finally { lib.loading = false; }
  }
  async function togglePics() {
    if (!lib.pics && !lib.pictures) {
      try { lib.pictures = (await api({ action: "library", pictures: true })).saves; } catch (e) { toast(e.message); return; }
    }
    lib.pics = !lib.pics; lib.all = {}; render(true);
  }

  // ---- one save
  // The open sheet is a step of its own ({ library, save, mode }): Back closes it, and coming back from its note
  // finds it open again. Another save opened from inside it takes its place.
  let open = null; // { s, mode, save, picking }
  function show(s, mode, step = true) {
    const inside = !$("library-sheet").hidden;
    if (step) history[inside ? "replaceState" : "pushState"]({ library: lib.place, save: s.id, mode }, "", "/");
    open = { s, mode, save: null, picking: null };
    drawSave();
    $("library-sheet").hidden = false; $("library-sheet").querySelector(".sheet").scrollTop = 0;
    $("library-sheet").querySelector(".close").focus();
    const mine = open;
    api({ action: "library_save", id: s.id }).then(({ save }) => { if (open === mine) { open.save = save; drawSave(); } })
      .catch((e) => { if (open === mine) { open.failed = e.message; drawSave(); } });
  }
  const sect = (title, ...kids) => el("section", { class: "lib-sect" }, el("h3", {}, title), ...kids);
  const inWords = (feels) => (feels.length ? feels[0] + (feels.length > 1 ? `, with some ${feels.slice(1).map((f) => f.toLowerCase()).join(" and ")}` : "") : "No feel yet");
  function feelSection() {
    const { s, picking } = open;
    if (!picking) return sect("How it feels", el("p", {}, inWords(s.feels), ". ", s.mine ? el("span", { class: "muted" }, "Your choice. ") : null,
      el("button", { type: "button", class: "linkish", onclick: () => { open.picking = [...s.feels]; drawSave(); $("ls-feels").querySelector("button").focus(); } }, "Change")));
    const tap = (f) => {
      const at = picking.indexOf(f);
      if (at >= 0) picking.splice(at, 1); else if (picking.length === 3) { toast("Three at most. Take one off first."); return; } else picking.push(f);
      drawSave(); [...$("ls-feels").querySelectorAll(".bk-pill")].find((b) => b.dataset.feel === f)?.focus();
    };
    return sect("How it feels", el("p", { class: "muted" }, "Up to three. The first you tap leads."),
      el("div", { id: "ls-feels", class: "lib-feelset", role: "group", "aria-label": "Feels" }, lib.feels.map((f) => {
        const n = picking.indexOf(f.name) + 1;
        return el("button", { type: "button", class: "bk-pill", "data-feel": f.name, title: f.description, "aria-pressed": String(!!n), onclick: () => tap(f.name) }, f.name, n ? el("span", { class: "n" }, String(n)) : null);
      })),
      el("p", { class: "lib-go" }, el("button", { type: "button", class: "primary", onclick: () => { const v = open.picking; open.picking = null; setFeels(s, v); } }, "Save"),
        el("button", { type: "button", class: "linkish", onclick: () => { open.picking = null; drawSave(); } }, "Cancel")));
  }
  async function setFeels(s, feels, undo = false) {
    const was = [s.feels, s.mine];
    if (!undo && feels.join() === s.feels.join() && s.mine) { drawSave(); return; }
    s.feels = feels; s.mine = !undo;
    if (open?.s === s) drawSave();
    render(true);
    try {
      await api({ action: "set_feels", id: s.id, feels, ...(undo ? { undo: true } : {}) });
      if (!undo) toast(feels.length ? `Under ${feels[0]} now` : "Taken out of the feels", { label: "Undo", onclick: () => setFeels(s, was[0], !was[1]) });
    } catch (e) { [s.feels, s.mine] = was; if (open?.s === s) drawSave(); render(true); toast(e.message); }
  }
  function drawSave() {
    const { s, mode, save, failed } = open, type = mode === "type";
    const colours = (save?.palette?.length ? save.palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex)).map((c) => ({ hex: c.hex.toLowerCase(), name: c.name, role: c.role, share: c.share })) : s.palette.map(([hex, share]) => ({ hex, share })))
      .sort((a, b) => (b.share || 0) - (a.share || 0));
    const swatches = colours.length ? sect(type ? "Colours" : "The palette", el("div", { class: "lib-sws" }, colours.map((c) => el("button", { type: "button", class: "lib-sw", "aria-label": `Copy ${c.name ? c.name + ", " : ""}${c.hex}`, onclick: () => copyHex(c.hex, c.name) },
      el("i", { style: `background:${c.hex}` }), el("span", {}, el("b", {}, c.name ? cap(c.name) : c.hex), el("span", { class: "lib-m" }, [c.name ? c.hex : null, c.role].filter(Boolean).join(" · "))),
      c.share ? el("span", { class: "lib-m" }, `${Math.round(c.share) || "<1"}%`) : null)))) : null;
    // Pairs from the palette that small text can use (4.5:1), the clearest four.
    const pairs = []; const seen = new Set();
    for (const a of colours.slice(0, 4)) for (const b of colours) { const k = [a.hex, b.hex].sort().join(), r = contrast(a.hex, b.hex); if (r >= 4.5 && !seen.has(k)) { seen.add(k); pairs.push([a, b, r]); } }
    const pairSect = pairs.length ? sect("Pairs that read", el("div", { class: "lib-pairs" }, pairs.sort((a, b) => b[2] - a[2]).slice(0, 4).map(([a, b, r]) =>
      el("div", { class: "lib-pair", style: `background:${a.hex};color:${b.hex}` }, "Hopper", el("span", { class: "lib-m" }, `${r.toFixed(1)}:1`))))) : null;
    const pic = save?.picture, shot = pic || s.image ? el("div", { class: "lib-shot" }, el("img", { src: pic?.url || s.image, width: pic?.width, height: pic?.height, alt: s.summary || s.title })) : null;
    const css = () => ":root {\n" + colours.map((c, i) => `  --${(c.name || `colour-${i + 1}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}: ${c.hex};`).join("\n") + "\n}";
    const copyCss = async () => { try { await navigator.clipboard.writeText(css()); toast("Copied the palette as CSS"); } catch { toast("Copying is blocked here"); } };
    const head = el("div", { class: "lib-head" }, el("h2", { id: "ls-title" }, s.title), s.summary && s.summary !== s.title ? el("p", { class: "muted" }, s.summary) : null,
      el("div", { class: "lib-acts" }, el("button", { type: "button", class: "primary", onclick: () => { hide(); openNote(s.note); } }, "Open note"),
        colours.length ? el("button", { type: "button", class: "second", onclick: copyCss }, "Copy colours as CSS") : null));
    const t = save?.type, fams = type || s.lettering ? "" : (t?.families || []).map((f) => `${f.confidence === "high" ? "Looks like" : "May be"} ${f.name}.`).join(" ");
    const typeSect = s.styles.length ? sect("The type", el("p", {}, s.styles.map((x) => STYLES[x][0]).join(", "), "."), fams ? el("p", {}, fams) : null, t?.order ? el("p", { class: "muted" }, t.order) : null, t?.notes ? el("p", { class: "muted" }, t.notes) : null) : null;
    // The borrowing notes come numbered in one run: each on its own line.
    const borrow = type && save?.borrow ? sect("How to borrow it", save.borrow.split(/\s+(?=\d\.\s)/).map((x) => el("p", { class: "muted" }, x))) : null;
    const works = !type && save?.colour_notes ? sect("How the colours work", el("p", { class: "muted" }, save.colour_notes)) : null;
    const same = type ? withType().filter((x) => x.image && x.note !== s.note && x.styles[0] === s.styles[0]).map((x) => [x.feels.filter((f) => s.feels.includes(f)).length, x]).sort((a, b) => b[0] - a[0]).slice(0, 4).map((x) => x[1]) : [];
    const more = (title, list, tile, cls) => (list.length ? el("section", { class: "lib-sect lib-like" }, el("h3", {}, title), el("div", { class: cls }, list.map(tile))) : null);
    const wait = !save ? el("p", { class: "muted" }, failed ? `Couldn't load the rest: ${failed}` : "Loading the rest…") : null;
    const col = (asked, ...kids) => el("div", { class: asked ? "lib-col asked" : "lib-col" }, ...kids);
    $("ls-meta").textContent = [s.where, `saved ${fmtDate(s.at)}`].join(" · ");
    $("ls-body").replaceChildren(...[
      type ? col(false, shot, swatches, pairSect) : col(true, swatches, pairSect),
      type ? col(true, head, feelSection(), typeSect, faces.forSave(s), borrow, wait) : col(false, head, shot, feelSection(), works, typeSect, s.lettering ? faces.forSave(s) : null, wait),
      type ? more("More in this style", same, (x) => typeTile(x), "lib-row") : null,
      more("Palettes close to this one", alike(s, withColour(), 4), palTile, "lib-row"),
      type ? null : more("Type saved in colours like these", alike(s, withType().filter((x) => x.image), 4), (x) => typeTile(x), "lib-row"),
    ].filter(Boolean));
  }
  function hide() {
    const id = open?.s.id;
    closeOverlay("library-sheet"); open = null;
    if (id) $("lib-body").querySelector(`[data-save="${id}"]`)?.focus({ preventScroll: true });
  }
  // The Pages shelf draws inside the same body; its first load takes the page back to where it was.
  const pages = createPages({ $, el, icon, api, plural, fmtDate, openNote, closeOverlay, go, place: () => lib.place, back, seg, chips, none, sect,
    redraw(first) {
      if (lib.place.shelf !== "pages" || $("library").hidden) return;
      render(!first); onPlace();
      if (first && lib.wantY) scrollTo({ top: lib.wantY, behavior: "instant" });
      if (first && history.state?.section) ui.sheet(history.state);
    } });
  const faces = createTypefaces({ $, el, plural, go, seg, chips, group, none, sect, styles: STYLES, saves: () => lib.saves, feels: () => lib.feels, redraw: () => render(true) });
  const shut = () => (history.state?.save ? history.back() : hide());
  $("ls-close").addEventListener("click", shut);
  $("library-sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) shut(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("library-sheet").hidden) { e.preventDefault(); shut(); } });

  const ui = {
    // Called on arriving from elsewhere, and by Back with the page to return to.
    enter(place = { shelf: "feel" }, returning = false) {
      hide(); pages.hide();
      lib.wantY = returning ? lib.scroll[keyOf(place)] || 0 : 0;
      arrive(place, lib.wantY);
    },
    leave() { lib.scroll[keyOf(lib.place)] = scrollY; hide(); pages.hide(); pages.stop(); },
    // Makes the sheet match a step of history: open on its save or its section, or closed.
    sheet({ save, mode, section, run }) {
      if (section) pages.show(section, run, false); else pages.hide();
      if (!lib.saves) return; // load() does this once the saves are here
      const s = save && [...lib.saves, ...(lib.pictures || [])].find((x) => x.id === save);
      if (!s) hide(); else if (open?.s !== s) show(s, mode, false);
    },
    at: (place) => keyOf(place) === keyOf(lib.place),
    where: () => { const p = lib.place; return p.shelf === "pages" ? pages.where(p) : p.feel ? (p.feel === NO_FEEL ? "No feel yet" : p.feel) : p.style ? STYLES[p.style][0] : p.by === "free" ? "Free typefaces" : "Library"; },
  };
  return ui;
}
