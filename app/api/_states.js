import { clearOverlays } from "./_overlays.js";

// States of a page (HOP-70): an open menu, a filled-in search, step two of a flow. A plain capture shows a page at rest,
// which often isn't what it was saved for. shot.js calls captureStates for { url, steps, view? }: the page is opened, the
// steps are done in order with a real mouse and keyboard, and each "capture" step photographs the screen as it then stands.
// The underscore keeps Vercel from serving this file as a route of its own.
//
// Steps: { do: "click" | "hover", on | selector }, { do: "type", text, on? | selector? }, { do: "press", key },
//   { do: "scroll", on | selector | px }, { do: "wait", ms | on | selector }, { do: "capture", label }.
// on names a thing by the words a reader sees on it (or its accessible name); selector is a CSS selector, for what has no
// words. With no steps the page is only looked at. A step that can't be done stops the run: the answer then has stuck
// { step, why } and no states, so half a flow is never kept. A look, or a stuck run, answers with look: the screen as it
// stands and the names of what can be pressed there, which is what the caller needs to write better steps.
// Safe by what it can't do: the browser is signed out and thrown away afterwards, it never types into a password, email,
// phone or card field, and it leaves any page that isn't on the public web.

export const VIEWS = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const MAX_STEPS = 20;
const MAX_STATES = 6;
const KEYS = ["Enter", "Escape", "Tab", "Space", "Backspace", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"];
// Vercel answers up to 4.5 MB; base64 adds a third.
const MAX_BYTES = 3_000_000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// The steps as this file runs them, or the first thing wrong with them in one line.
export function readSteps(raw) {
  if (raw == null) return { steps: [] };
  if (!Array.isArray(raw)) return { error: "steps must be a list" };
  if (raw.length > MAX_STEPS) return { error: `at most ${MAX_STEPS} steps` };
  const steps = [], labels = new Set();
  for (const [i, s] of raw.entries()) {
    const bad = (why) => ({ error: `step ${i + 1}: ${why}` });
    if (!s || typeof s !== "object") return bad("not a step");
    const step = { do: s.do };
    const on = words(s.on, 200), selector = String(s.selector ?? "").trim().slice(0, 400);
    if (on) step.on = on; else if (selector) step.selector = selector;
    const aimed = Boolean(on || selector);
    if (s.do === "click" || s.do === "hover") {
      if (!aimed) return bad(`${s.do} needs on (the words on the thing) or selector`);
    } else if (s.do === "type") {
      step.text = String(s.text ?? "").slice(0, 200);
      if (!step.text) return bad("type needs text");
    } else if (s.do === "press") {
      step.key = KEYS.find((k) => k.toLowerCase() === String(s.key ?? "").toLowerCase());
      if (!step.key) return bad(`press needs key, one of ${KEYS.join(", ")}`);
    } else if (s.do === "scroll") {
      if (!aimed) {
        if (s.px == null || !Number.isFinite(Number(s.px))) return bad("scroll needs on, selector or px (how far down the page)");
        step.px = Math.max(0, Math.round(Number(s.px)));
      }
    } else if (s.do === "wait") {
      if (!aimed) step.ms = Math.min(Math.max(Number(s.ms) || 1000, 100), 5000);
    } else if (s.do === "capture") {
      step.label = words(s.label, 80);
      if (!step.label) return bad("capture needs a label");
      if (labels.has(step.label.toLowerCase())) return bad(`two captures are called "${step.label}"`);
      labels.add(step.label.toLowerCase());
    } else return bad("do must be click, hover, type, press, scroll, wait or capture");
    steps.push(step);
  }
  if (steps.length && !labels.size) return { error: "no step captures anything: end with { do: \"capture\", label }" };
  if (labels.size > MAX_STATES) return { error: `at most ${MAX_STATES} captures at a time` };
  return { steps };
}

// What a step did, in words, for the picture's caption.
export function stepWords(s) {
  const what = s.on ? `"${s.on}"` : s.selector ? `the element ${s.selector}` : "";
  if (s.do === "click") return `clicked ${what}`;
  if (s.do === "hover") return `pointed at ${what}`;
  if (s.do === "type") return `typed "${s.text}"${what ? ` in ${what}` : ""}`;
  if (s.do === "press") return `pressed ${s.key}`;
  if (s.do === "scroll") return what ? `scrolled to ${what}` : `scrolled to ${s.px} px`;
  return null;
}

// Runs in the page. want { on } or { selector } returns the best element (or null); want { list: true } returns the names
// of what can be pressed or typed in, on screen first. Looks inside open shadow roots.
function lookup(want) {
  const roots = [document];
  for (let i = 0; i < roots.length && roots.length < 80; i++) {
    for (const el of roots[i].querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  };
  const all = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);
  if (want.selector) {
    let found; try { found = all(want.selector); } catch { return null; }
    return found.find(visible) ?? null;
  }
  const tidy = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
  // Case, accents, curly quotes and end punctuation don't matter.
  const fold = (t) => tidy(t).normalize("NFD").replace(/\p{M}/gu, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase().replace(/[\s.,:;…›»→↗+*]+$/u, "");
  const names = (el) => {
    const root = el.getRootNode();
    const by = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => root.getElementById?.(id)?.innerText).join(" ");
    const pic = el.querySelector?.("img[alt], svg[aria-label]");
    return [...new Set([el.getAttribute("aria-label"), by, ...[...(el.labels ?? [])].map((l) => l.innerText), el.innerText,
      el.placeholder, el.title, /^(submit|button|reset)$/.test(el.type ?? "") ? el.value : null,
      pic?.getAttribute("alt") || pic?.getAttribute("aria-label")].map(tidy).filter(Boolean))];
  };
  const PRESS = "a[href], button, input:not([type='hidden']), select, textarea, summary, label, [role='button'], [role='link'], [role='tab'], [role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox'], [role='option'], [role='combobox'], [role='searchbox'], [role='switch'], [role='checkbox'], [role='radio'], [role='gridcell'], [aria-haspopup], [aria-expanded], [contenteditable='true'], [onclick], [tabindex]:not([tabindex='-1'])";
  const onScreen = (r) => r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  // Is it the thing a mouse would meet there, or does an open panel cover it? Off screen can't be told.
  const reachable = (el) => {
    const r = el.getBoundingClientRect();
    if (!onScreen(r)) return null;
    const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; }
    for (let e = hit; e; e = e.parentElement ?? e.getRootNode()?.host) if (e === el) return true;
    return Boolean(hit && el.contains(hit));
  };
  const pressable = all(PRESS).filter(visible);
  if (want.list) {
    const seen = new Set(), here = [], below = [];
    for (const el of pressable) {
      if (el.matches("label") && el.control) continue; // its field is listed by the same name
      const name = names(el)[0]?.slice(0, 60);
      if (!name || seen.has(name)) continue;
      const at = reachable(el);
      if (at === false) continue;
      seen.add(name);
      (at ? here : below).push(name);
    }
    return { on_screen: here.slice(0, 60), further_down: below.slice(0, 20) };
  }
  const aim = fold(want.on);
  if (!aim) return null;
  const grade = (name) => {
    const n = fold(name);
    if (n === aim) return 0;
    if (n.startsWith(aim) && !/[\p{L}\p{N}]/u.test(n[aim.length] ?? "")) return 1;
    const i = n.indexOf(aim);
    return i > 0 && !/[\p{L}\p{N}]/u.test(n[i - 1]) && !/[\p{L}\p{N}]/u.test(n[i + aim.length] ?? "") ? 2 : null;
  };
  // The closest name wins; then what the mouse can reach over what is covered; then the shorter name, the smaller thing.
  const best = (els) => {
    const hits = [];
    for (const el of els) {
      const g = names(el).map((n) => [grade(n), n.length]).filter(([x]) => x != null).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
      if (!g || (g[0] > 0 && g[1] > 400)) continue;
      const at = reachable(el), r = el.getBoundingClientRect();
      hits.push({ el, covered: at === false ? 1 : 0, grade: g[0], away: at == null ? 1 : 0, long: g[1], size: r.width * r.height });
    }
    hits.sort((a, b) => a.covered - b.covered || a.grade - b.grade || a.away - b.away || a.long - b.long || a.size - b.size);
    return hits[0]?.el ?? null;
  };
  // Something made to be pressed first; else the smallest thing with those words (a div with a script on it).
  return best(pressable) ?? best(all("body *").filter((el) => el.children.length < 4 && !el.matches("script, style, noscript, template") && visible(el)));
}

const find = async (page, want) => {
  const h = await page.evaluateHandle(lookup, { on: want.on, selector: want.selector });
  return h.asElement();
};

// Where to press an element, scrolled into view when it isn't.
async function aimAt(page, el) {
  await el.evaluate((e) => {
    // A link that opens a new tab would leave this one as it was.
    for (const a of [e.closest("a[target]"), ...e.querySelectorAll("a[target]")]) a?.removeAttribute("target");
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) e.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  });
  await wait(150);
  return await el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y: Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1), native: e.tagName === "SELECT" };
  });
}

// The field the keyboard is in, and why it can't be typed in, if so.
const focused = (page) => page.evaluate(() => {
  let e = document.activeElement;
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  if (!e || !(e.isContentEditable || e.matches("textarea, input:not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit']):not([type='file'])"))) return { why: "nothing there can be typed in" };
  const about = [e.type, e.name, e.id, e.autocomplete, e.inputMode].join(" ").toLowerCase();
  if (/password|\bemail\b|\btel\b|\bcc-|card.?(number|no)|cvv|cvc|passcode|one-time-code/.test(about)) return { why: "Hopper doesn't type into password, email, phone or card fields" };
  return { ok: true };
});

// Lets the page answer a step: its requests settle, then a moment for it to draw.
async function settle(page, until) {
  const left = until - Date.now();
  if (left > 400) await page.waitForNetworkIdle({ idleTime: 350, timeout: Math.min(3000, left) }).catch(() => {});
  await wait(350);
}

class Stuck extends Error {}

async function doStep(page, s, until) {
  const missing = () => new Stuck(s.on ? `nothing on the page is called "${s.on}"` : `nothing matches ${s.selector}`);
  const get = async (ms = 2500) => {
    // Panels draw late: look again for a moment before giving up.
    const end = Math.min(until, Date.now() + ms);
    for (;;) {
      const el = await find(page, s).catch(() => null);
      if (el) return el;
      if (Date.now() >= end) throw missing();
      await wait(200);
    }
  };
  const press = async (el) => {
    const at = await aimAt(page, el);
    if (at.native) throw new Stuck(`"${s.on ?? s.selector}" is a plain drop-down: the browser draws its list outside the page, so it can't be photographed`);
    if (page.viewport()?.hasTouch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
  };
  if (s.do === "click") await press(await get());
  else if (s.do === "hover") { const at = await aimAt(page, await get()); await page.mouse.move(at.x, at.y, { steps: 4 }); }
  else if (s.do === "type") {
    if (s.on || s.selector) { await press(await get()); await wait(400); }
    const f = await focused(page);
    if (!f.ok) throw new Stuck(f.why);
    await page.keyboard.type(s.text, { delay: 35 });
  } else if (s.do === "press") await page.keyboard.press(s.key);
  else if (s.do === "scroll") {
    if (s.px != null) await page.evaluate((t) => window.scrollTo({ top: t, behavior: "instant" }), s.px);
    else await (await get()).evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  } else if (s.do === "wait") { if (s.ms) await wait(Math.min(s.ms, Math.max(0, until - Date.now()))); else await get(8000); return; }
  await settle(page, until);
}

// How much of the screen differs between neighbouring frames, on a blank page of the same browser.
async function changes(browser, frames) {
  const sheet = await browser.newPage();
  try {
    return await sheet.evaluate(async (frames) => {
      const small = [];
      for (const f of frames) {
        const im = new Image(); im.src = `data:image/jpeg;base64,${f}`; await im.decode();
        const c = document.createElement("canvas"); c.width = 360; c.height = Math.round((360 * im.height) / im.width);
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0, c.width, c.height);
        small.push(g.getImageData(0, 0, c.width, c.height).data);
      }
      return small.slice(1).map((d, k) => {
        const was = small[k]; let n = 0;
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - was[i]) + Math.abs(d[i + 1] - was[i + 1]) + Math.abs(d[i + 2] - was[i + 2]) > 48) n++;
        return Math.round((n / (d.length / 4)) * 1000) / 10;
      });
    }, frames);
  } finally { await sheet.close().catch(() => {}); }
}

// opts: { view, ua, allowed(url), started, budget? }. -> { states: [{ label, image, top, after, url, changed_pct }], title,
// status, final_url, overlays } | { stuck: { step, why }, look, ... } | { look, ... } when there are no steps.
export async function captureStates(browser, url, steps, { view = "desktop", ua, allowed, started = Date.now(), budget = 50000 }) {
  const until = started + budget;
  const page = await browser.newPage();
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.setViewport(VIEWS[view]);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.setUserAgent(ua);
  await page.setExtraHTTPHeaders({ "accept-language": "en-GB,en;q=0.9" });
  const resp = await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 }).catch(() => null);
  if (!resp) await page.waitForNetworkIdle({ idleTime: 500, timeout: 4000 }).catch(() => {});
  if (page.url() === "about:blank" || page.url().startsWith("chrome-error:")) return { error: "the page didn't open" };
  const out = { status: resp?.status() ?? null, overlays: await clearOverlays(page) };
  await wait(600);

  const shoot = async () => Buffer.from(await page.screenshot({ type: "jpeg", quality: 80 }));
  const describe = async () => {
    const names = await page.evaluate(lookup, { list: true }).catch(() => null);
    return { image: (await shoot()).toString("base64"), url: page.url(), ...(names ?? {}) };
  };
  const mark = () => page.evaluate(() => { const old = window.__hopperStates; window.__hopperStates = true; return Boolean(old); }).catch(() => false);
  const done = async (more) => ({ ...out, title: await page.title().catch(() => null), final_url: page.url(), ...more });
  await mark();
  if (!allowed(page.url())) return { error: "the page led somewhere that isn't on the public web" };
  if (!steps.length) return await done({ look: await describe() });

  const states = [], frames = [await shoot()];
  let after = [], bytes = 0;
  for (const [i, s] of steps.entries()) {
    if (Date.now() > until - 2000) return await done({ stuck: { step: i + 1, why: "out of time: the page is slow, so ask for fewer steps at once" } });
    try {
      if (s.do === "capture") {
        const pic = await shoot();
        bytes += pic.length;
        if (bytes > MAX_BYTES) return await done({ stuck: { step: i + 1, why: "these pictures are too big to send together: capture fewer at once" } });
        frames.push(pic);
        states.push({ label: s.label, after, top: await page.evaluate(() => Math.round(window.scrollY)), url: page.url() });
        after = [];
        continue;
      }
      // A step that opens another page can cut off whatever was being read from this one.
      await doStep(page, s, until).catch((e) => { if (e instanceof Stuck || !/context|detached|navigat|Target closed/i.test(String(e?.message))) throw e; });
      const did = stepWords(s);
      if (did) after.push(did);
      if (!(await mark())) {
        // A new page: it may bring a banner of its own.
        await page.waitForNetworkIdle({ idleTime: 500, timeout: Math.max(500, Math.min(8000, until - Date.now())) }).catch(() => {});
        if (!allowed(page.url())) return { error: `step ${i + 1} led somewhere that isn't on the public web` };
        await clearOverlays(page);
        await mark();
      }
    } catch (e) {
      const why = e instanceof Stuck ? e.message : `it failed (${String(e?.message ?? e).slice(0, 120)})`;
      return await done({ stuck: { step: i + 1, why }, look: await describe().catch(() => undefined) });
    }
  }
  const end = await done({});
  const moved = await changes(browser, frames.map((f) => f.toString("base64"))).catch(() => []);
  // The first state is compared with the page as it opened, each later one with the state before it.
  return { ...end, states: states.map((s, i) => ({ ...s, changed_pct: moved[i] ?? null, image: frames[i + 1].toString("base64") })) };
}
