// Pure helpers over what the capture browser measured (app/api/_measure.js), shared by get_reference and
// compare_benchmark. No database, no network: tests/measured_check.mjs runs them under Node.

// HOP-83: a page's measured type in brief, at each width: families, body, the size scale and its ratios to the body,
// one treatment per role (the most used), and icon sizes. Treatments read "size/line-height weight tracking family".
export function typeSummary(t: any) {
  const at = (v: any) => {
    if (!v?.treatment_count) return "nothing measured";
    const roles = new Map<string, { uses: number; x: any }>();
    for (const x of v.treatments ?? []) {
      for (const r of x.roles ?? []) {
        const had = roles.get(r.role);
        if (!had || r.uses > had.uses) roles.set(r.role, { uses: r.uses, x });
      }
    }
    const fmt = (x: any) => [`${x.size_px}/${x.line_height}`, x.weight, x.tracking_em ? `${x.tracking_em}em` : null, x.family]
      .filter((y) => y != null && y !== "").join(" ");
    const byUse = [...roles.entries()].sort((p, q) => q[1].uses - p[1].uses).slice(0, 10);
    return {
      families: (v.families ?? []).join(", "), body: v.body ? `${v.body.size_px}/${v.body.line_height} ${v.body.family}` : undefined,
      scale_px: (v.sizes_px ?? []).join(" "), ratios_to_body: (v.scale_ratios ?? []).join(" "), treatments: v.treatment_count,
      roles: Object.fromEntries(byUse.map(([r, y]) => [r, fmt(y.x)])),
      icons: [...new Set((v.icons ?? []).map((i: any) => i.size))].slice(0, 6).join(", ") || undefined,
      // #77: page facts, one short value each (type_scale v2 and later).
      contrast: v.contrast_summary ? (v.contrast_summary.text_elements_below_aa
        ? `${v.contrast_summary.text_elements_below_aa} text uses below WCAG AA; worst ${v.contrast_summary.worst?.map((w: any) => `${w.ratio}:1 "${w.sample}"`).join(", ")}`
        : "all measured text meets WCAG AA") + (v.contrast_summary.over_image ? `; ${v.contrast_summary.over_image} over images, not measured` : "") : undefined,
      headings: v.facts?.headings ? `${v.facts.headings.count} headings, ${v.facts.headings.h1} h1, first ${v.facts.headings.first ?? "none"}` +
        (v.facts.headings.order_breaks?.length ? `; skips ${v.facts.headings.order_breaks.map((b: any) => `${b.from} to ${b.to}`).join(", ")}` : "; no skipped levels") : undefined,
      ctas_first_screen: v.facts?.ctas_above_fold ? v.facts.ctas_above_fold.list.filter((c: any) => !c.in_header).map((c: any) => c.text).join(" | ") || "none outside the header" : undefined,
      tap_targets: v.facts?.tap_targets ? `${v.facts.tap_targets.under_44} of ${v.facts.tap_targets.checked} under 44 px, ${v.facts.tap_targets.under_24} under 24 px` : undefined,
      banner: v.overlays && v.overlays.action !== "none" ? (v.overlays.clicked ? `declined ("${v.overlays.clicked}")` : "hidden") : undefined,
    };
  };
  return { at_1440: at(t?.at_1440), at_390: at(t?.at_390) };
}

// HOP-76: a page's design tokens in brief: the spacing scale and its base step, radii, shadows, colour roles, and
// one line per component look. full gives everything measured.
export function tokensSummary(t: any, full = false) {
  if (!t || t.error) return t?.error ? { error: t.error } : null;
  if (full) return t;
  const look = (c: any) => [c.kind, c.fill && `fill ${c.fill}`, c.text_colour && `text ${c.text_colour}`, c.border && `border ${c.border}`,
    c.shadow && "shadow", `radius ${c.radius}`, `padding ${c.padding}`, c.height && `${c.height}px tall`, c.type,
    c.states ? `changes on ${Object.keys(c.states).join(" and ")}` : null, c.text && `"${c.text}"`, c.count > 1 ? `x${c.count}` : null]
    .filter(Boolean).join(", ");
  const comp = t.components ?? {};
  return {
    spacing: `${t.spacing?.base_px ? `base ${t.spacing.base_px} px; ` : "no single base step; "}${(t.spacing?.scale_px ?? []).join(" ")}`,
    radii: (t.radii ?? []).slice(0, 5).map((r: any) => `${r.px} px (${r.uses})`).join(", ") || "none",
    shadows: (t.shadows ?? []).slice(0, 3).map((s: any) => s.shadow),
    colours: Object.fromEntries(Object.entries(t.colours ?? {}).filter(([k, v]) => k !== "text_colours" && v != null && !(Array.isArray(v) && !v.length))),
    buttons: (comp.buttons ?? []).slice(0, 3).map(look), inputs: (comp.inputs ?? []).slice(0, 2).map(look),
    cards: (comp.cards ?? []).slice(0, 2).map(look), chips: (comp.chips ?? []).slice(0, 2).map(look),
    states_read: t.states_read ? undefined : "no hover or focus rules could be read (the stylesheets are on another site)",
  };
}

// An easing short enough to read: a long linear() curve (Framer springs run to 50 stops) becomes its stop count.
export const easingName = (e: unknown) => {
  const x = String(e ?? "");
  return x.length > 60 && x.startsWith("linear(") ? `linear() curve of ${x.split(",").length} stops (a spring or bounce)` : x;
};

// HOP-58: a page's measured motion in brief, without the 60 raw animations.
export function motionBrief(m: any) {
  if (!m) return null;
  if (m.error) return { error: m.error };
  const phase = (p: any) => !p?.count ? "none" : [`${p.count} animations`, p.duration_ms && `median ${p.duration_ms.median} ms (${p.duration_ms.min} to ${p.duration_ms.max})`,
    p.delay_ms?.max ? `delays up to ${p.delay_ms.max} ms` : null, p.easings?.length && `easing ${p.easings.map((e: any) => easingName(e.easing)).join(", ")}`,
    p.travel_px && `travel ${p.travel_px.median_y || p.travel_px.median_x} px`, p.fades ? `${p.fades} fades` : null,
    p.staggers?.length ? `staggers ${p.staggers.map((s: any) => `${s.items} items every ${s.step_ms} ms`).join(", ")}` : null,
    p.looping ? `${p.looping} looping` : null].filter(Boolean).join("; ");
  return {
    moves: !!m.moves, trigger: m.trigger, libraries: m.libraries?.length ? m.libraries : undefined,
    entrance: phase(m.entrance), scroll_reveals: phase(m.scroll_reveals),
    reduced_motion: m.reduced_motion ? (m.reduced_motion.honoured == null ? "nothing to reduce" : m.reduced_motion.honoured ? "honoured" : `not honoured: ${m.reduced_motion.still_moving?.join(", ") || "still moving"}`) : undefined,
  };
}

// A page path on its site: "/work/dialpad" (no trailing slash, "/" for the home page).
export function pathOf(url: string) {
  try { return new URL(url).pathname.replace(/\/index\.html?$/, "/").replace(/(.)\/$/, "$1") || "/"; } catch (_) { return null; }
}
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

// HOP-109: a partial sitemap from a note's captured pages of one site. Paths come from each page's nav links and the
// site's own links (page text v2, from 21 Dec 2026); for pages read earlier, nav labels are matched to the held pages'
// addresses by their last part. Lists the pages Hopper holds, the nav, and the pages linked to but not held.
// pages: [{ url, copy }] where copy is type_scale.at_1440.copy.
export function siteMap(pages: any[]) {
  const held = pages.map((p) => ({ url: p.url, path: pathOf(p.url), copy: p.copy })).filter((p) => p.path);
  if (held.length < 2) return null;
  let host = "";
  try { host = new URL(held[0].url).hostname.replace(/^www\./, ""); } catch (_) { /* keep empty */ }
  const nodes = new Map<string, { label?: string; held: boolean; nav: boolean; from: Set<string> }>();
  const node = (path: string) => {
    if (!nodes.has(path)) nodes.set(path, { held: false, nav: false, from: new Set() });
    return nodes.get(path)!;
  };
  for (const h of held) node(h.path!).held = true;
  let fromLinks = false;
  const navOrder: string[] = [];
  for (const h of held) {
    const c = h.copy ?? {};
    for (const nav of c.navs ?? []) {
      if (nav.where === "footer") continue;
      if (nav.links?.length) {
        fromLinks = true;
        for (const l of nav.links) {
          const n = node(l.path);
          n.nav = true;
          n.label ??= l.label;
          if (l.path !== h.path) n.from.add(h.path!);
          if (!navOrder.includes(l.path)) navOrder.push(l.path);
        }
      } else {
        // Before 21 Dec 2026 a nav kept labels only: match a label to a held page whose address ends in it.
        for (const label of nav.labels ?? []) {
          // Held pages and their parents ("Work" is /work above /work/dialpad).
          const paths = [...new Set(held.flatMap((x) => {
            const parts = x.path!.split("/").filter(Boolean);
            return parts.map((_, i) => "/" + parts.slice(0, i + 1).join("/")).concat("/");
          }))];
          const match = paths.find((x) => slug(x.split("/").pop() || "home") === slug(label) || (x === "/" && /^(home|index)$/i.test(label)));
          if (!match) continue;
          const n = node(match);
          n.nav = true;
          n.label ??= label;
          if (!navOrder.includes(match)) navOrder.push(match);
        }
      }
    }
    for (const l of c.site_links ?? []) {
      fromLinks = true;
      if (l.path === h.path) continue;
      const n = node(l.path);
      n.label ??= l.label;
      n.from.add(h.path!);
    }
  }
  // Each held page's parents ("/work" above "/work/dialpad") stand in the tree even when nothing links to them.
  for (const h of held) {
    const parts = h.path!.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) node("/" + parts.slice(0, i).join("/"));
    node("/");
  }
  // Keep the tree readable: held pages, the nav and their parents first, then the most-linked other pages.
  const keep = new Set<string>([...nodes].filter(([, n]) => n.held || n.nav).map(([p]) => p));
  const rest = [...nodes].filter(([p]) => !keep.has(p) && !/\.(pdf|jpe?g|png|gif|zip|xml)$/i.test(p))
    .sort((a, b) => b[1].from.size - a[1].from.size || a[0].localeCompare(b[0]));
  for (const [p] of rest.slice(0, Math.max(0, 40 - keep.size))) keep.add(p);
  for (const p of [...keep]) {
    const parts = p.split("/").filter(Boolean);
    for (let i = 0; i < parts.length; i++) keep.add(i ? "/" + parts.slice(0, i).join("/") : "/");
  }
  const sorted = [...keep].sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
  const tree = sorted.map((p) => {
    const n = nodes.get(p) ?? { held: false, nav: false, from: new Set<string>() };
    const depth = p === "/" ? 0 : p.split("/").filter(Boolean).length;
    const marks = [n.held ? "held" : null, n.nav ? "in nav" : null, !n.held && n.from.size ? `linked from ${n.from.size} held page${n.from.size > 1 ? "s" : ""}` : null]
      .filter(Boolean).join(", ");
    return `${"  ".repeat(depth)}${p}${n.label ? ` "${n.label}"` : ""}${marks ? ` (${marks})` : ""}`;
  });
  const notHeld = navOrder.filter((p) => !nodes.get(p)?.held);
  return {
    site: host, pages_held: held.length, built_from: fromLinks ? "links" : "nav labels and addresses",
    nav: navOrder.map((p) => nodes.get(p)?.label ?? p).join(" | ") || undefined,
    nav_pages_not_held: notHeld.length ? notHeld : undefined,
    other_pages_linked: [...nodes].filter(([p, n]) => !n.held && !n.nav && n.from.size && p !== "/").length,
    tree, more: rest.length > 40 ? `${rest.length - 40} more linked pages left out` : undefined,
  };
}

type Measured = { type?: any; motion?: any; tokens?: any };

// HOP-58: the differences worth naming between a benchmark page and another page, from their measurements.
export function differences(bench: Measured, mine: Measured) {
  return pairs(bench, mine).map(([what, b, m]) =>
    JSON.stringify(b) !== JSON.stringify(m) ? `${what}: benchmark ${b}, yours ${m}` : `${what}: the same (${b})`);
}

// HOP-78: what changed on one page between two measurements of it (last month's and this month's), naming only the
// changes, as "was …, now …".
// Counts of moving things and durations wobble between two loads of the same page (lazy loading, timers, a carousel),
// so a count or a duration is named only when it moves a lot; sizes, families, easings and the like whenever they change.
export function changesSince(before: Measured, after: Measured) {
  return pairs(before, after).filter(([what, b, m]) => JSON.stringify(b) !== JSON.stringify(m) && notWobble(what, b, m))
    .map(([what, b, m]) => `${what}: was ${b}, now ${m}`);
}

const COUNTED = /animations|reveals|sizes in use|tap targets|below WCAG|shadows in use/;
export function notWobble(what: string, b: unknown, m: unknown) {
  const x = parseFloat(String(b)), y = parseFloat(String(m));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  const d = Math.abs(x - y), rel = d / Math.max(Math.abs(x), Math.abs(y), 1);
  if (/duration/.test(what)) return d >= 100 && rel >= 0.3;
  if (COUNTED.test(what)) return (Math.min(x, y) === 0 && Math.max(x, y) >= 3) || (d >= 5 && rel >= 0.5);
  return true;
}

// The measured facts both comparisons read, as [what, first page's value, second page's value]; a fact one side lacks is left out.
function pairs(bench: Measured, mine: Measured) {
  const out: [string, unknown, unknown][] = [];
  const say = (what: string, b: unknown, m: unknown) => {
    if (b == null || m == null || b === "" || m === "") return;
    out.push([what, b, m]);
  };
  for (const w of ["at_1440", "at_390"] as const) {
    const b = bench.type?.[w], m = mine.type?.[w];
    if (!b?.treatment_count || !m?.treatment_count) continue;
    const label = w === "at_1440" ? "desktop" : "phone";
    say(`${label} body size`, b.body?.size_px && `${b.body.size_px} px`, m.body?.size_px && `${m.body.size_px} px`);
    say(`${label} body line height`, b.body?.line_height, m.body?.line_height);
    const big = (v: any) => (v.sizes_px?.length ? Math.max(...v.sizes_px) : null);
    say(`${label} largest text`, big(b) && `${big(b)} px`, big(m) && `${big(m)} px`);
    const ratio = (v: any) => (big(v) && v.body?.size_px ? Math.round((big(v)! / v.body.size_px) * 10) / 10 : null);
    say(`${label} largest to body`, ratio(b) && `${ratio(b)}x`, ratio(m) && `${ratio(m)}x`);
    say(`${label} sizes in use`, b.sizes_px?.length, m.sizes_px?.length);
    if (w === "at_1440") say("families", (b.families ?? []).join(", "), (m.families ?? []).join(", "));
    if (w === "at_1440") say("text below WCAG AA", b.contrast_summary?.text_elements_below_aa, m.contrast_summary?.text_elements_below_aa);
    if (w === "at_390") say("phone tap targets under 44 px", b.facts?.tap_targets?.under_44, m.facts?.tap_targets?.under_44);
  }
  const bm = bench.motion, mm = mine.motion;
  if (bm && mm && !bm.error && !mm.error) {
    say("motion trigger", bm.trigger, mm.trigger);
    say("entrance animations", bm.entrance?.count ?? 0, mm.entrance?.count ?? 0);
    say("entrance median duration", bm.entrance?.duration_ms?.median != null ? `${bm.entrance.duration_ms.median} ms` : null,
      mm.entrance?.duration_ms?.median != null ? `${mm.entrance.duration_ms.median} ms` : null);
    say("main entrance easing", bm.entrance?.easings?.[0]?.easing && easingName(bm.entrance.easings[0].easing), mm.entrance?.easings?.[0]?.easing && easingName(mm.entrance.easings[0].easing));
    say("scroll reveals", bm.scroll_reveals?.count ?? 0, mm.scroll_reveals?.count ?? 0);
    say("reduced motion honoured", bm.reduced_motion?.honoured, mm.reduced_motion?.honoured);
  }
  const bt = bench.tokens, mt = mine.tokens;
  if (bt && mt && !bt.error && !mt.error) {
    say("spacing base step", bt.spacing?.base_px != null ? `${bt.spacing.base_px} px` : "none", mt.spacing?.base_px != null ? `${mt.spacing.base_px} px` : "none");
    say("most used radius", bt.radii?.[0]?.px != null ? `${bt.radii[0].px} px` : "none", mt.radii?.[0]?.px != null ? `${mt.radii[0].px} px` : "none");
    say("shadows in use", bt.shadows?.length ?? 0, mt.shadows?.length ?? 0);
    const btn = (t: any) => t.components?.buttons?.find((b: any) => b.kind === "filled");
    const bb = btn(bt), mb = btn(mt);
    if (bb && mb) {
      say("main button radius", `${bb.radius} px`, `${mb.radius} px`);
      say("main button height", `${bb.height} px`, `${mb.height} px`);
      say("main button padding", bb.padding, mb.padding);
    }
    say("primary colour", bt.colours?.primary, mt.colours?.primary);
  }
  return out;
}

// HOP-68: a page's words and outline, with plain counts on its voice. The counts are free; the written voice read
// (HOP-108, hopper-design) is made from this same summary.
export function pageText(c: any, full: boolean) {
  const blocks: any[] = c.blocks ?? [];
  const prose = blocks.filter((b) => ["p", "li", "quote", "caption", "h1", "h2", "h3"].includes(b.role)).map((b) => String(b.text)).join(" ");
  const sentences = prose.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => /[\p{L}]/u.test(x));
  const wordList = prose.match(/[\p{L}][\p{L}'’-]*/gu) ?? [];
  const syll = (w: string) => Math.max(1, (w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g) ?? []).length);
  const syllables = wordList.reduce((n, w) => n + syll(w), 0);
  const count = (re: RegExp) => (prose.match(re) ?? []).length;
  const buttons = blocks.filter((b) => b.role === "button").map((b) => String(b.text));
  const verbs = new Map<string, number>();
  for (const t of [...buttons, ...(c.ctas?.primary ?? []), ...(c.ctas?.secondary ?? [])]) {
    const v = String(t).split(/\s+/)[0]?.replace(/[^\p{L}'’-]/gu, "").toLowerCase();
    if (v) verbs.set(v, (verbs.get(v) ?? 0) + 1);
  }
  const grade = sentences.length && wordList.length
    ? Math.round((0.39 * (wordList.length / sentences.length) + 11.8 * (syllables / wordList.length) - 15.59) * 10) / 10 : null;
  const voice = {
    words: wordList.length, sentences: sentences.length,
    words_per_sentence: sentences.length ? Math.round((wordList.length / sentences.length) * 10) / 10 : null,
    reading_grade: grade, // Flesch-Kincaid: about the US school grade that reads it comfortably
    person: { we: count(/\b(we|our|us|we're|we've)\b/gi), you: count(/\b(you|your|you're|yours)\b/gi), i: count(/\b(I|my|me|I'm|I've)\b/g) },
    questions: count(/\?/g), exclamations: count(/!/g),
    button_verbs: [...verbs.entries()].sort((p, q) => q[1] - p[1]).slice(0, 10).map(([v, k]) => k > 1 ? `${v} (${k})` : v),
  };
  const outline = {
    nav: (c.navs ?? []).map((v: any) => `${v.where}: ${v.labels.join(" | ")}`),
    sections: (c.sections ?? []).map((x: any) => `${x.kind}${x.heading ? `: ${x.heading}` : ""} (${x.words} words)`),
    ctas_first_screen: c.ctas, footer_groups: (c.footer_groups ?? []).map((g: any) => `${g.name}: ${g.links.join(", ")}`),
    links: c.links, lang: c.lang || undefined,
  };
  if (full) return { outline, voice, blocks: blocks.map((b) => ({ role: b.role, text: b.text, top: b.top })) };
  return { outline, voice, headings_and_buttons: blocks.filter((b) => /^h[1-3]$|^button$/.test(b.role)).slice(0, 40).map((b) => `${b.role}: ${b.text}`) };
}

// HOP-108: what the voice read sees of a page: its counts, outline, headings and buttons, and the first stretch of its
// running text (up to about 6,000 characters), in page order. Text only: no pictures, so the call stays cheap.
export function voiceInput(c: any) {
  const t = pageText(c, false);
  const blocks: any[] = c.blocks ?? [];
  const sample: string[] = [];
  let size = 0;
  for (const b of blocks) {
    if (!["h1", "h2", "h3", "p", "li", "quote", "button", "label", "helper", "caption"].includes(b.role)) continue;
    const line = `${b.role}: ${String(b.text).replace(/\s+/g, " ").trim().slice(0, 600)}`;
    if (size + line.length > 6000) break;
    sample.push(line);
    size += line.length + 1;
  }
  return {
    counts: t.voice, nav: t.outline.nav, sections: t.outline.sections, ctas_first_screen: t.outline.ctas_first_screen,
    lang: t.outline.lang, text: sample.join("\n"), words_sent: sample.join(" ").split(/\s+/).filter(Boolean).length,
  };
}

// HOP-78: what changed in a page's words between two readings of its copy: the main headline, the amount of text,
// the navigation, the first screen's calls to action, the section headings and the reading grade. Small wording
// shifts in running text are left out; they show only through the word count.
export function copyChanges(before: any, after: any) {
  if (!before?.blocks || !after?.blocks) return [] as string[];
  const out: string[] = [];
  const clip = (t: string) => { const x = String(t).replace(/\s+/g, " ").trim(); return x.length > 90 ? `${x.slice(0, 89)}…` : x; };
  const h1 = (c: any) => (c.blocks as any[]).find((b) => b.role === "h1")?.text ?? null;
  const hb = h1(before), ha = h1(after);
  if (hb && ha && clip(hb) !== clip(ha)) out.push(`headline: was "${clip(hb)}", now "${clip(ha)}"`);
  else if (!hb && ha) out.push(`headline added: "${clip(ha)}"`);
  else if (hb && !ha) out.push(`headline gone: was "${clip(hb)}"`);
  const vb = pageText(before, false).voice, va = pageText(after, false).voice;
  if (Math.abs(va.words - vb.words) >= Math.max(30, vb.words * 0.1)) out.push(`words: was ${vb.words}, now ${va.words}`);
  if (vb.reading_grade != null && va.reading_grade != null && Math.abs(va.reading_grade - vb.reading_grade) >= 1.5)
    out.push(`reading grade: was ${vb.reading_grade}, now ${va.reading_grade}`);
  const listChange = (what: string, b: string[], a: string[]) => {
    const fold = (x: string) => clip(x).toLowerCase();
    const B = new Set(b.map(fold)), A = new Set(a.map(fold));
    const added = [...new Set(a.map(clip))].filter((x) => !B.has(x.toLowerCase()));
    const gone = [...new Set(b.map(clip))].filter((x) => !A.has(x.toLowerCase()));
    // A page that changes its content each visit (listings, a feed) would list dozens: past six in all, give counts and a few.
    const many = added.length + gone.length > 6;
    const part = (n: string, xs: string[]) => !xs.length ? "" : many
      ? `${n} ${xs.length} (${xs.slice(0, 2).map((x) => `"${x.length > 50 ? `${x.slice(0, 49)}…` : x}"`).join(", ")}${xs.length > 2 ? ", …" : ""})`
      : `${n} ${xs.map((x) => `"${x}"`).join(", ")}`;
    const said = [part("adds", added), part("drops", gone)].filter(Boolean).join("; ");
    if (said) out.push(`${what} ${said}`);
  };
  const navs = (c: any) => (c.navs ?? []).flatMap((v: any) => v.labels ?? []).map(String);
  listChange("navigation", navs(before), navs(after));
  const ctas = (c: any) => [...(c.ctas?.primary ?? []), ...(c.ctas?.secondary ?? [])].map(String);
  listChange("first-screen calls to action", ctas(before), ctas(after));
  const heads = (c: any) => (c.sections ?? []).map((x: any) => x.heading).filter(Boolean).map(String);
  listChange("sections", heads(before), heads(after));
  return out;
}

// HOP-78: the same words in the same order, so a voice read made from the old copy still holds for the new one.
export function sameCopy(before: any, after: any) {
  const words = (c: any) => (c?.blocks ?? []).map((b: any) => `${b.role}:${String(b.text).replace(/\s+/g, " ").trim()}`).join("\n");
  return !!before?.blocks && !!after?.blocks && words(before) === words(after);
}

// HOP-78: a re-measure that came back much thinner than the page's last one (a consent wall, a bot check, a page
// that failed to load) is not trusted to replace it. Returns why, or null when the new measurement looks whole.
export function thinMeasure(before: any, after: any) {
  const b = before?.at_1440, a = after?.at_1440;
  if (!a?.treatment_count) return "no text was measured";
  if (!b) return null;
  if (b.treatment_count >= 6 && a.treatment_count < b.treatment_count * 0.3) return `only ${a.treatment_count} text treatments, was ${b.treatment_count}`;
  const wb = b.copy?.blocks ? pageText(b.copy, false).voice.words : 0, wa = a.copy?.blocks ? pageText(a.copy, false).voice.words : 0;
  if (wb >= 100 && wa < wb * 0.3) return `only ${wa} words, was ${wb}`;
  return null;
}
