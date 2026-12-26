// The Library's Pages shelf (HOP-122, 25 Dec 2026): captured web pages, browsed by section (every hero, footer or price
// table side by side) or by site, where a steady scroll plays down the page and a timeline jumps between its sections.
// Keith approved the look on a mock-up (25 Dec): it opens on sections. A section is never a picture of its own: it is a
// window onto the page's stored picture (hopper-sections says where each starts), so browsing loads one small picture a
// page. library.js owns the shelves and history, and hands over its shared pieces.

const PAGE_W = 1440;
// Each kind's name, its name on a button, and how wide its tiles are: headers and logo rows are strips.
const KINDS = {
  hero: ["Heroes"], header: ["Headers", "strip"], features: ["Features"], work: ["Work and case studies"], cards: ["Lists and cards"], pricing: ["Pricing"],
  quotes: ["Testimonials"], logos: ["Logo rows", "strip"], figures: ["Figures"], about: ["About"], faq: ["Questions"], form: ["Forms"], cta: ["Calls to action"],
  footer: ["Footers"], media: ["Pictures and video"], text: ["Running text"] };
const FRESH_MS = 10 * 60 * 1000;
const PACE = 0.42; // the steady scroll, in frame widths a second

export function createPages({ $, el, icon, api, plural, fmtDate, openNote, closeOverlay, go, place, redraw, back, seg, chips, none, sect }) {
  const pg = { pages: null, at: 0, tone: null, full: new Map() };
  let stop = null; // stops the player on show

  const lower = (s) => s[0].toLowerCase() + s.slice(1);
  const pageOf = (id) => pg.pages?.find((p) => p.id === id);
  const all = () => pg.pages.filter((p) => !p.unusable).flatMap((p) => p.sections.map((s, i) => ({ ...s, p, i, id: `${p.id}:${i}` })));
  // Clean sections first, and one from each page before a second from any, so a row shows range.
  function mixed(list) {
    const turn = new Map();
    return list.map((s) => { const n = turn.get(s.p.id) || 0; turn.set(s.p.id, n + 1); return [(s.leftover ? 100 : 0) + n, s]; }).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  // ---- pieces
  // The page's picture, its stored parts one under another. big: the full-size ones, once fetched.
  const roll = (p, big) => p.parts.map((x, i) => el("img", { src: big?.[i] || x.src, alt: "", loading: "lazy", draggable: "false", style: `aspect-ratio:${x.w}/${x.h}` }));
  function cut(p, top, bottom, big) {
    const h = Math.max(1, bottom - top);
    return el("span", { class: "pg-cut", style: `aspect-ratio:${PAGE_W}/${h}` }, el("span", { class: "pg-roll", style: `top:${(-100 * top / h).toFixed(3)}%` }, roll(p, big)));
  }
  const tile = (s, inSite) => el("button", { type: "button", class: "pg-sec", "data-section": s.id, style: `--pc:${s.p.key || "var(--brand-blue)"}`,
    "aria-label": `${s.name}, ${s.p.name}`, onclick: (e) => show(s.id, orderFrom(e.currentTarget)) },
    el("span", { class: "pg-pic" }, cut(s.p, s.top, s.bottom)), el("span", { class: "lib-t" }, s.name), el("span", { class: "lib-m" }, inSite ? KINDS[s.kind][0] : s.p.name, s.leftover ? " · notice in the way" : ""));
  // Turning from one section to the next follows what is on show around it.
  const orderFrom = (b) => [...(b.closest("[data-run]") || $("lib-body")).querySelectorAll("[data-section]")].map((x) => x.dataset.section);
  const byLine = (now) => el("div", { class: "lib-tools" }, seg("Browse pages", [["section", "By section"], ["site", "By site"]], now, (v) => go(v === "site" ? { shelf: "pages", by: "site" } : { shelf: "pages" }, true)));

  // ---- the shelf
  function sections() {
    const list = all();
    if (!list.length) return [byLine("section"), none("Hopper hasn't named the sections of your saved pages yet. They're all under By site.")];
    return [byLine("section"), Object.entries(KINDS).map(([k, [name, shape]]) => {
      const some = mixed(list.filter((s) => s.kind === k));
      return some.length ? el("section", { class: "lib-group", "data-kind": k }, el("h3", {}, name,
        some.length > 3 ? el("button", { type: "button", class: "linkish pg-all", onclick: () => go({ shelf: "pages", kind: k }) }, `See all ${some.length}`) : el("span", { class: "lib-m" }, String(some.length))),
        el("div", { class: shape ? "pg-row strip" : "pg-row", "data-run": "" }, some.slice(0, 3).map((s) => tile(s)))) : null;
    })];
  }
  function kindPage(k) {
    const list = all().filter((s) => s.kind === k), is = (s, tone) => !tone || (tone === "Dark") === s.dark;
    const some = mixed(list.filter((s) => is(s, pg.tone)));
    return [el("div", { class: "lib-dock" }, back("All sections", { shelf: "pages" })),
      el("div", { class: "lib-lead" }, el("h2", {}, KINDS[k][0]), el("p", { class: "muted" }, `${plural(list.length, "section")} from ${plural(new Set(list.map((s) => s.p.id)).size, "page")}.`)),
      chips("Ground", ["Light", "Dark"], pg.tone, (v) => { pg.tone = v; }, (x) => list.filter((s) => is(s, x)).length),
      some.length ? el("div", { class: KINDS[k][1] ? "pg-cols strip" : "pg-cols", "data-run": "" }, some.map((s) => tile(s))) : none("Nothing here has that ground.")];
  }
  // Pages of one site stand as one tile, its home page in front (Keith, 26 Dec 2026). A subdomain joins the site above it
  // when that is saved too: schools.duolingo.com goes with duolingo.com, but two sites on one host stay apart.
  const hostOf = (p) => { try { return new URL(p.url).hostname.replace(/^www\./, ""); } catch { return p.name; } };
  const pathOf = (p) => { try { return new URL(p.url).pathname.replace(/\/$/, ""); } catch { return ""; } };
  function bySite() {
    const hosts = new Set(pg.pages.map(hostOf)), groups = new Map();
    for (const p of pg.pages) {
      const h = hostOf(p), host = [...hosts].filter((x) => h.endsWith(`.${x}`)).sort((a, b) => a.length - b.length)[0] || h;
      if (!groups.has(host)) groups.set(host, { host, pages: [] });
      groups.get(host).pages.push(p);
    }
    for (const g of groups.values()) g.pages.sort((a, b) => a.unusable - b.unusable || (hostOf(a) !== g.host) - (hostOf(b) !== g.host) || pathOf(a).split("/").length - pathOf(b).split("/").length || pathOf(a).localeCompare(pathOf(b)));
    return [...groups.values()];
  }
  // A page's name among its site's: "Home", "Customer onboarding", or the subdomain it lives on.
  function shortName(p, host) {
    const last = decodeURIComponent(pathOf(p).split("/").pop()).replace(/\.\w+$/, "").replace(/[-_]+/g, " ").trim(), h = hostOf(p);
    const name = last || (h === host ? "Home" : h.slice(0, -host.length - 1));
    return name[0].toUpperCase() + name.slice(1);
  }
  const groupTile = ({ host, pages }) => el("button", { type: "button", class: "pg-site", "data-site": pages[0].id, style: `--pc:${pages[0].key || "var(--brand-blue)"}`, onclick: () => go({ shelf: "pages", site: pages[0].id }) },
    el("span", { class: `pg-pic pg-set n${Math.min(3, pages.length)}` }, pages.slice(0, 3).map((p) => el("span", { class: "pg-win" }, el("span", { class: "pg-roll" }, roll(p))))),
    el("span", { class: "lib-t" }, host), el("span", { class: "lib-m" }, `${pages.length} pages · ${plural(pages.reduce((n, p) => n + p.sections.length, 0), "section")}`));
  const siteTile = (p) => el("button", { type: "button", class: "pg-site", "data-site": p.id, style: `--pc:${p.key || "var(--brand-blue)"}`, onclick: () => go({ shelf: "pages", site: p.id }) },
    el("span", { class: "pg-pic" }, el("span", { class: "pg-roll" }, roll(p))), el("span", { class: "lib-t" }, p.name),
    el("span", { class: "lib-m" }, p.unusable ? "Needs capturing again" : p.sections.length ? plural(p.sections.length, "section") : "Sections not named yet"));
  const sites = () => [byLine("site"), el("div", { class: "pg-sites" }, bySite().sort((a, b) => a.pages[0].unusable - b.pages[0].unusable).map((g) => (g.pages.length > 1 ? groupTile(g) : siteTile(g.pages[0]))))];

  // ---- one page: the player, then what can be taken from it
  function sitePage(p, start) {
    const secs = p.sections.map((s, i) => ({ ...s, p, i, id: `${p.id}:${i}` }));
    const site = bySite().find((g) => g.pages.includes(p));
    const others = site.pages.length > 1 ? el("div", { class: "lib-chips", role: "group", "aria-label": "Pages of this site" }, site.pages.map((x) =>
      el("button", { type: "button", class: "bk-pill", "aria-pressed": String(x === p), onclick: () => { if (x === p) return; go({ shelf: "pages", site: x.id }, true); $("lib-body").querySelector('.lib-chips [aria-pressed="true"]')?.focus({ preventScroll: true }); } }, shortName(x, site.host)))) : null;
    const facts = el("aside", { class: "pg-facts" });
    const view = el("div", { class: "pg-view", id: "pg-view", tabindex: "0", role: "region", "aria-label": `${p.name}, the whole page` }, el("div", { class: "pg-long" }, roll(p)));
    const line = secs.length ? el("div", { class: "pg-line", role: "group", "aria-label": "Jump to a section" }, secs.map((s) =>
      el("button", { type: "button", style: `flex-grow:${Math.max(s.bottom - s.top, p.height * 0.02)}`, "aria-label": s.name, title: s.name }, el("i", {}, el("b", {}))))) : null;
    const play = el("button", { type: "button", class: "pg-play", id: "pg-play" }), now = el("span", { class: "pg-now", "aria-live": "off" });
    const dev = el("span", { class: "pg-dev" });
    const film = p.clip ? el("video", { class: "pg-film", preload: "none", playsinline: "", "aria-hidden": "true", hidden: "" }) : null;
    const frame = el("div", { class: "pg-frame" }, p.clip ? el("div", { class: "pg-stage" }, view, film) : view, line, el("div", { class: "pg-ctl" }, play, now, dev));
    drawFacts(facts, p, null);
    player({ p, secs, view, film, line, play, now, dev, start });
    fullOf(p).then((d) => { if (facts.isConnected) drawFacts(facts, p, d); }).catch(() => { if (facts.isConnected) drawFacts(facts, p, { failed: true }); });
    return [el("div", { class: "lib-dock" }, back("All sites", { shelf: "pages", by: "site" })),
      el("div", { class: "lib-lead pg-lead" }, el("div", {}, el("h2", {}, p.name), p.summary ? el("p", { class: "muted" }, p.summary) : null),
        el("div", { class: "lib-acts" }, el("button", { type: "button", class: "primary", onclick: () => openNote(p.note) }, "Open note"),
          el("a", { class: "second", href: p.url, target: "_blank", rel: "noreferrer" }, "Visit the site"))),
      others,
      p.unusable ? el("p", { class: "pg-warn" }, "A pop-up covers most of this capture. Capture the page again to see its design.") : null,
      el("div", { class: "pg-one" }, frame, facts),
      secs.length ? el("section", { class: "lib-group pg-under" }, el("h3", {}, "Sections", el("span", { class: "lib-m" }, String(secs.length))), el("div", { class: "pg-cols", "data-run": "" }, secs.map((s) => tile(s, true)))) : null];
  }
  // The full pictures, phone screen and page read, fetched once a page.
  function fullOf(p) {
    if (!pg.full.has(p.id)) {
      const got = api({ action: "library_page", id: p.id }).then((r) => r.page);
      pg.full.set(p.id, got); got.catch(() => pg.full.delete(p.id));
    }
    return pg.full.get(p.id);
  }
  function drawFacts(box, p, d) {
    const colours = (d?.palette || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex || ""));
    box.replaceChildren(...[
      colours.length ? sect("Colours", el("span", { class: "lib-strip", "aria-hidden": "true" }, colours.map((c) => el("i", { style: `background:${c.hex};flex-grow:${Math.sqrt(c.share || 1).toFixed(2)}` })))) : null,
      d?.type ? sect("Type and colour", el("p", { class: "muted" }, d.type)) : null,
      d?.borrow ? sect("How to borrow it", ...d.borrow.split(/\s+(?=\d\.\s)/).map((x) => el("p", { class: "muted" }, x))) : null,
      sect("Saved", el("p", { class: "muted" }, fmtDate(p.at))),
      !d ? el("p", { class: "muted" }, "Loading the rest…") : d.failed ? el("p", { class: "muted" }, "Couldn't load the rest of this page.") : null].filter(Boolean));
  }
  function player({ p, secs, view, film, line, play, now, dev, start }) {
    let on = false, raf = 0, last = 0, pos = 0, hold = 0, phone = false, mine = false;
    const long = view.firstChild, bars = line ? [...line.querySelectorAll("b")] : [];
    const scale = () => view.clientWidth / PAGE_W, max = () => Math.max(0, view.scrollHeight - view.clientHeight);
    // The section being read: the one a third of the way down the frame, or the last at the very end.
    const at = () => {
      if (max() > 0 && view.scrollTop >= max() - 2) return secs.length - 1;
      const y = (view.scrollTop + view.clientHeight / 3) / scale();
      return Math.max(0, secs.findLastIndex((s) => s.top <= y));
    };
    function paint() {
      if (phone) { now.textContent = "First phone screen"; return; }
      if (!secs.length) { now.textContent = "Whole page"; return; }
      const i = jumped ?? at(), y = max() ? (view.scrollTop / max()) * p.height : 0;
      // The site has changed since: the picture's section names would be wrong for it.
      const today = film && !film.hidden && !clip.same;
      now.textContent = today ? "As the site looks today" : secs[i].name;
      bars.forEach((b, j) => { b.style.scale = `${Math.max(0, Math.min(1, (y - secs[j].top) / (secs[j].bottom - secs[j].top))).toFixed(3)} 1`; const btn = b.parentElement.parentElement; if (j === i && !today) btn.setAttribute("aria-current", "true"); else btn.removeAttribute("aria-current"); });
    }
    // A jump near the foot of the page can't bring its section to the top: the label still names the one asked for.
    let jumped = null;
    // A page with a recording plays that, laid over its picture and fetched only when asked for. The picture keeps pace
    // underneath, so a touch, a scroll or a jump along the timeline carries on from the same place.
    let clip = null; // { track, every, height, same }: same when the site is still as tall as the picture, so its sections still fit
    const reach = () => clip.track.at(-1);
    const clipY = (t) => { const k = Math.min(clip.track.length - 1, t / clip.every), a = Math.floor(k), b = Math.min(clip.track.length - 1, a + 1); return clip.track[a] + (clip.track[b] - clip.track[a]) * (k - a); };
    const clipT = (y) => { const b = clip.track.findIndex((v) => v >= y); if (b <= 0) return b < 0 ? film.duration || 0 : 0; const a = clip.track[b - 1]; return (b - 1 + (y - a) / (clip.track[b] - a || 1)) * clip.every; };
    const toPage = (y) => (clip.same ? y * scale() : (y / Math.max(1, clip.height - clip.view)) * max());
    const toClip = (top) => (clip.same ? top / scale() : (top / Math.max(1, max())) * (clip.height - clip.view));
    const away = () => { if (film && !film.hidden) { film.hidden = true; film.pause(); paint(); } };
    async function runFilm() {
      now.textContent = "Loading the recording";
      const d = await fullOf(p);
      if (!d.clip) throw new Error("no recording");
      if (!clip) { clip = { ...d.clip, view: d.clip.reached - d.clip.track.at(-1), same: Math.abs(d.clip.height - p.height) < p.height * 0.02 }; film.muted = true; film.src = d.clip.src; }
      const y = toClip(view.scrollTop);
      if (film.readyState < 1) await new Promise((ok, no) => { film.onloadedmetadata = ok; film.onerror = no; film.load(); });
      const from = y >= reach() - 2 ? 0 : clipT(y);
      if (Math.abs(film.currentTime - from) > 0.3) film.currentTime = from;
      await film.play();
      if (!on || !view.isConnected) { film.pause(); return; }
      film.hidden = false; cancelAnimationFrame(raf);
      raf = requestAnimationFrame(follow);
    }
    function follow() {
      if (!on || !view.isConnected) return;
      mine = true; view.scrollTop = toPage(clipY(film.currentTime)); paint();
      if (film.ended) { set(false); return; }
      raf = requestAnimationFrame(follow);
    }
    const jump = (i) => { set(false); away(); view.scrollTop = secs[i].top * scale(); jumped = i; mine = true; paint(); };
    function set(v) {
      on = v; cancelAnimationFrame(raf); last = 0; pos = view.scrollTop;
      play.replaceChildren(icon(v ? "pause" : "play")); play.setAttribute("aria-label", v ? "Pause" : "Play the scroll");
      if (film && !v) film.pause();
      if (v && film && !phone) { jumped = null; runFilm().catch(() => { if (on && view.isConnected) { film = null; set(true); } }); return; }
      if (v) { jumped = null; if (pos >= max() - 2) pos = 0; hold = 500; raf = requestAnimationFrame(step); }
    }
    function step(t) {
      if (!on || !view.isConnected) return;
      const dt = last ? Math.min(50, t - last) : 0; last = t;
      if (hold > 0) hold -= dt; else pos = Math.min(max(), pos + dt * view.clientWidth * PACE / 1000);
      mine = true; view.scrollTop = pos; paint();
      if (max() > 0 && pos >= max() - 0.5) { set(false); return; }
      raf = requestAnimationFrame(step);
    }
    const drawDev = (has) => dev.replaceChildren(...(has ? [seg("Screen", [["desktop", "Desktop"], ["phone", "Phone"]], phone ? "phone" : "desktop", (v) => {
      set(false); away(); phone = v === "phone"; jumped = null;
      view.classList.toggle("phone", phone); view.replaceChildren(phone ? el("img", { class: "pg-phone", src: has, alt: `${p.name} on a phone` }) : long);
      if (line) line.hidden = phone; play.hidden = phone; view.scrollTop = 0; drawDev(has); paint();
      dev.querySelector('[aria-pressed="true"]').focus();
    })] : []));
    play.onclick = () => set(!on);
    line?.querySelectorAll("button").forEach((b, i) => { b.onclick = () => jump(i); });
    // Any touch of the page itself takes over from the player.
    for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) view.addEventListener(ev, () => { jumped = null; if (on) set(false); away(); }, { passive: true });
    view.addEventListener("scroll", () => { if (mine) { mine = false; return; } if (!on) { jumped = null; paint(); } });
    set(false); paint();
    stop = () => set(false);
    requestAnimationFrame(() => {
      if (!view.isConnected) return;
      if (start != null && secs[start]) jump(start); else if (!film && !matchMedia("(prefers-reduced-motion: reduce)").matches) set(true);
    });
    fullOf(p).then((d) => {
      if (!view.isConnected) return;
      drawDev(d.phone);
      // Each full picture takes over once it is ready to paint, so the page never blinks.
      [...long.children].forEach((img, i) => { if (!d.parts[i]) return; const big = new Image(); big.src = d.parts[i]; big.decode().then(() => { img.src = big.src; }).catch(() => {}); });
    }).catch(() => {});
  }

  // ---- one section, large. The open sheet is a step of its own, as a save's is: Back closes it.
  let open = null; // { id, run }
  function find(id) { const [page, i] = id.split(":"), p = pageOf(page); return p?.sections[i] ? { ...p.sections[i], p, i: +i, id } : null; }
  function show(id, run, step = true) {
    const s = find(id), box = $("section-sheet"), inside = !box.hidden;
    if (!s) { hide(); return; }
    if (step) history[inside ? "replaceState" : "pushState"]({ library: place(), section: id, run }, "", "/");
    stop?.();
    open = { id, run: run?.includes(id) ? run : [id] };
    const at = open.run.indexOf(id), n = open.run.length, turn = (d) => () => { show(open.run[(at + d + n) % n], open.run); $(d < 0 ? "ss-prev" : "ss-next").focus(); };
    $("ss-title").textContent = s.name; $("ss-meta").textContent = `${s.p.name} · ${KINDS[s.kind][0]}`;
    $("ss-prev").hidden = $("ss-next").hidden = n < 2; $("ss-prev").onclick = turn(-1); $("ss-next").onclick = turn(1);
    $("ss-count").textContent = n > 1 ? `${at + 1} of ${n}` : "";
    const here = place().site === s.p.id;
    $("ss-pic").replaceChildren(cut(s.p, s.top, s.bottom));
    $("ss-acts").replaceChildren(
      el("button", { type: "button", class: "primary", onclick: () => { hide(); if (here) jumpHere(s.i); else go({ shelf: "pages", site: s.p.id, at: s.i }, true); } }, "See it in the page"),
      ...(place().kind === s.kind ? [] : [el("button", { type: "button", class: "second", onclick: () => { hide(); go({ shelf: "pages", kind: s.kind }, true); } }, `All ${lower(KINDS[s.kind][0])}`)]),
      el("button", { type: "button", class: "second", onclick: () => { hide(); openNote(s.p.note); } }, "Open note"));
    box.hidden = false; box.querySelector(".sheet").scrollTop = 0;
    if (!inside) $("ss-close").focus();
    fullOf(s.p).then((d) => { if (open?.id !== id) return; [...$("ss-pic").querySelectorAll("img")].forEach((img, i) => { if (d.parts[i]) img.src = d.parts[i]; }); }).catch(() => {});
  }
  // From a page's own list the page is already underneath: step back to it, then jump.
  function jumpHere(i) {
    addEventListener("popstate", () => requestAnimationFrame(() => { $("lib-body").querySelectorAll(".pg-line button")[i]?.click(); scrollTo({ top: 0, behavior: "instant" }); }), { once: true });
    history.back();
  }
  function hide() {
    if ($("section-sheet").hidden) return;
    const id = open?.id; open = null; closeOverlay("section-sheet");
    if (id) $("lib-body").querySelector(`[data-section="${id}"]`)?.focus({ preventScroll: true });
  }
  const shut = () => (history.state?.section ? history.back() : hide());
  $("ss-close").addEventListener("click", shut);
  $("section-sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) shut(); });
  addEventListener("keydown", (e) => {
    if ($("section-sheet").hidden) return;
    if (e.key === "Escape") { e.preventDefault(); shut(); }
    else if (e.key === "ArrowLeft" && open.run.length > 1) $("ss-prev").click();
    else if (e.key === "ArrowRight" && open.run.length > 1) $("ss-next").click();
  });

  async function load(force) {
    if (!force && pg.pages && Date.now() - pg.at < FRESH_MS) return;
    const first = !pg.pages;
    try {
      const got = await api({ action: "library_pages" });
      pg.pages = got.pages; pg.at = Date.now(); pg.full.clear(); pg.failed = null;
      redraw(first);
    } catch (e) { if (first) { pg.failed = e.message; redraw(true); } }
  }

  return {
    load, hide, show,
    stop: () => { stop?.(); stop = null; },
    clear: () => { pg.tone = null; },
    count: () => (pg.pages ? plural(pg.pages.length, "page") : ""),
    draw(at) {
      stop?.(); stop = null;
      if (!pg.pages) return pg.failed ? [none(`Couldn't load your saved pages: ${pg.failed}`), el("button", { type: "button", class: "chip-btn lib-more", onclick: () => { pg.failed = null; redraw(true); load(true); } }, "Try again")] : [none("Gathering your saved pages…")];
      if (!pg.pages.length) return [none("Nothing here yet. Web pages you save for their design turn up here once Hopper has photographed them.")];
      const p = at.site && pageOf(at.site);
      return p ? sitePage(p, at.at) : at.site || at.by === "site" ? sites() : at.kind && KINDS[at.kind] ? kindPage(at.kind) : sections();
    },
    where: (at) => (at.site ? pageOf(at.site)?.name || "Pages" : at.kind ? KINDS[at.kind]?.[0] || "Pages" : "Pages"),
  };
}
