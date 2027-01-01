import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { createLibrary } from "./library.js";
import { createStudy } from "./study.js";

const SUPABASE_URL = "https://hhfjfbuiuhhdhwhfwlpv.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_GU1FVCM8tIsiGP8Zy_wZOQ_qac1hgnt"; // public by design
const API = `${SUPABASE_URL}/functions/v1/hopper-api`;

const FORMATS = ["note", "list", "quote", "bookmark", "image", "scratch", "reference", "component"];
const COLOURS = ["RED", "ORANGE", "YELLOW", "GREEN", "TEAL", "BLUE", "CERULEAN", "PURPLE", "PINK", "BROWN", "GRAY"];

const sb = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

const $ = (id) => document.getElementById(id);
const state = { projects: [], project: null, topic: null, topics: [], q: "", chips: [], typed: "", narrow: [], archived: false, bin: false, binOffset: 0, oldest: null, loading: false, done: false, share: null, note: null, tagOptions: null,
  stacked: (() => { try { return localStorage.getItem("hopper-stacked") === "1"; } catch { return false; } })(), stack: null, boards: false, all: null, kind: null, kinds: [] };

// ---------- helpers ----------
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
function icon(name) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", `#i-${name}`); s.append(u); return s; }
// An icon set inline in text: the text's own size and colour (style.css .t-icon). With a label, screen readers say it.
function inlineIcon(name, label) {
  const s = icon(name); s.classList.add("t-icon");
  if (label) { s.setAttribute("role", "img"); s.setAttribute("aria-label", label); } else s.setAttribute("aria-hidden", "true");
  return s;
}
// Project inks and icons (8 Dec 2026, Keith picked "A · Overprint"): each project prints a Phosphor duotone icon
// (app/icons/ph, MIT) in one of 16 Risograph inks, two plates like a riso pull: the icon's light shape in the
// project's ink, its outline in the page's ink a touch out of register. hopper-api picks both when a project is made;
// one not picked yet takes an ink from its name (the same rule as the server) and a plain stack.
const INKS = [["blue", "Blue"], ["orange", "Orange"], ["green", "Green"], ["teal", "Teal"], ["federal-blue", "Federal blue"],
  ["burgundy", "Burgundy"], ["purple", "Purple"], ["bright-red", "Bright red"], ["sunflower", "Sunflower"], ["flat-gold", "Flat gold"],
  ["hunter-green", "Hunter green"], ["brick", "Brick"], ["aqua", "Aqua"], ["fluorescent-pink", "Fluorescent pink"],
  ["medium-blue", "Medium blue"], ["marine-red", "Marine red"]];
const nameHash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const inkOf = (p) => p?.ink || INKS[nameHash(p?.name || "") % INKS.length][0];
const iconOf = (p) => p?.icon || "stack";
function projIcon(p, cls) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("class", cls ? `pi ${cls}` : "pi"); s.setAttribute("aria-hidden", "true");
  s.style.setProperty("--pc", `var(--riso-${inkOf(p)})`);
  for (const [id, c] of [["f", "pf"], ["l", "pl"]]) {
    const u = document.createElementNS(NS, "use"); u.setAttribute("href", `/icons/ph/${iconOf(p)}.svg#${id}`); u.setAttribute("class", c); s.append(u);
  }
  return s;
}
const projectNamed = (name) => state.projects.find((p) => p.name === name);
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtTime = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
// A toast can carry one action button (the "Add note" after a share); it then stays up longer, and a tap on the
// action hides it. ms 0 keeps it up until the next toast.
function toast(msg, action = null, ms = action ? 7000 : 2600) {
  const t = $("toast");
  t.replaceChildren(...[
    el("span", {}, msg),
    action ? el("button", { type: "button", class: "toast-act", onclick: () => { t.hidden = true; action.onclick(); } }, action.label) : null,
  ].filter(Boolean));
  t.hidden = false; clearTimeout(toast.t);
  if (ms) toast.t = setTimeout(() => (t.hidden = true), ms);
}
// Grows a textarea to fit its words. It measures a hidden twin rather than collapsing the textarea to "auto" first:
// the collapse shortened the sheet or note for a moment and its scroll position was clipped (scroll anchoring can't
// undo that, in Chrome or Safari), so every keystroke in a long note threw the view away from the words being typed.
const TWIN_STYLE = ["font-family", "font-size", "font-weight", "font-style", "font-variation-settings", "font-feature-settings",
  "line-height", "letter-spacing", "word-spacing", "text-transform", "text-indent", "tab-size", "white-space", "overflow-wrap",
  "word-break", "padding-top", "padding-bottom", "padding-left", "padding-right", "border-top-width", "border-bottom-width",
  "border-left-width", "border-right-width", "border-style", "box-sizing"];
function autosize(t) {
  if (!t.isConnected || !t.offsetWidth) return;
  let m = autosize.twin;
  if (!m) {
    m = autosize.twin = document.createElement("textarea");
    m.tabIndex = -1; m.setAttribute("aria-hidden", "true");
    m.style.cssText = "position:fixed;top:0;left:-9999px;visibility:hidden;pointer-events:none;height:auto;min-height:0;overflow:hidden;resize:none";
    document.body.append(m);
  }
  const cs = getComputedStyle(t);
  for (const k of TWIN_STYLE) m.style.setProperty(k, cs.getPropertyValue(k));
  m.rows = t.rows || 1; m.style.width = `${t.offsetWidth}px`; m.value = t.value || t.placeholder; // a suggested title shows in full, not cut to one line
  const h = Math.max(m.scrollHeight, parseFloat(cs.minHeight) || 0);
  const grew = h - t.offsetHeight;
  if (Math.abs(grew) < 1) return;
  t.style.height = `${h}px`;
  // Typing at the end of a long note: keep the line being written above the phone's keyboard.
  if (grew > 0 && document.activeElement === t && t.selectionEnd === t.value.length) keepCaretInView(t);
}
function keepCaretInView(t) {
  const vv = window.visualViewport;
  const visibleBottom = vv ? vv.offsetTop + vv.height : innerHeight;
  const below = t.getBoundingClientRect().bottom - (visibleBottom - 16);
  if (below <= 0) return;
  let box = t.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  (box || document.scrollingElement).scrollTop += below;
}
const colourClass = (c) => (c ? `c-${c}` : "");

// No signal (Keith, 20 Dec 2026: a note written in a moving car wouldn't send, and the sheet it came back on held the
// app until the signal returned). A call that can't reach Hopper throws this, so a save can wait on the phone instead.
class NoSignal extends Error { constructor() { super("No signal"); this.offline = true; } }
const noSignal = (e) => !!e?.offline || !navigator.onLine;
// Recent notes on the phone (HOP-116, Keith 20 Dec 2026: "could you view and amend recent notes offline too?").
// Each projects, feed, topics and note answer that comes back is kept on the phone ("hopper-data" cache, newest 120,
// none older than a fortnight); with no signal the same call gets the kept answer, so Hopper opens on the notes it
// last showed and any note opened lately opens again. Locked notes are never kept (the API sends only their title
// anyway). Edits made offline wait in the outbox (hopper-edits) and are laid over a kept note when it opens.
const KEEP_ACTIONS = new Set(["projects", "feed", "topics", "note"]);
const KEPT = "hopper-kept", KEPT_MAX = 120, KEPT_DAYS = 14;
const keptKey = (body) => `/kept/${body.action}?${encodeURIComponent(JSON.stringify(body))}`;
const keptIndex = () => { try { return JSON.parse(localStorage.getItem(KEPT) || "{}") || {}; } catch { return {}; } };
async function keepAnswer(key, body, j) {
  if (!("caches" in window)) return;
  let keep = j;
  if (body.action === "note") { if (!j?.note || j.note.locked || j.note.deleted_at) return dropKept(key); }
  else if (Array.isArray(j?.notes)) keep = { ...j, notes: j.notes.filter((n) => !n.locked) };
  try {
    const cache = await caches.open("hopper-data");
    await cache.put(key, new Response(JSON.stringify(keep), { headers: { "content-type": "application/json" } }));
    const idx = keptIndex(); idx[key] = Date.now();
    const old = Date.now() - KEPT_DAYS * 86400000;
    const order = Object.entries(idx).sort((a, b) => b[1] - a[1]);
    for (const [k, at] of order.slice(KEPT_MAX).concat(order.filter(([, at]) => at < old))) { delete idx[k]; cache.delete(k); }
    localStorage.setItem(KEPT, JSON.stringify(idx));
  } catch { /* storage full or unavailable: nothing kept */ }
}
async function keptAnswer(key) {
  try { const r = await (await caches.open("hopper-data")).match(key); return r ? await r.json() : null; } catch { return null; }
}
async function dropKept(key) {
  const idx = keptIndex(); delete idx[key];
  try { localStorage.setItem(KEPT, JSON.stringify(idx)); (await caches.open("hopper-data")).delete(key); } catch {}
}
// A saved edit is laid over the kept copy of its note, so it opens offline as it was left.
async function patchKept(id, fields) {
  const key = keptKey({ action: "note", id }), j = await keptAnswer(key);
  if (j?.note) { Object.assign(j.note, fields); keepAnswer(key, { action: "note", id }, j); }
}
// Everything kept goes when Keith signs out on this device.
function forgetKept() {
  try { localStorage.removeItem(KEPT); } catch {}
  if ("caches" in window) { caches.delete("hopper-data").catch(() => {}); caches.delete("hopper-pics-v1").catch(() => {}); }
}
function showingKept() {
  if (showingKept.on) return;
  showingKept.on = true;
  toast("No signal: showing the notes kept on your phone", null, 5000);
}
// The signal's back after kept notes were shown: bring the board up to date, unless a note or the sheet is open.
addEventListener("online", () => {
  if (!showingKept.on) return;
  showingKept.on = false;
  if (!booted || !$("detail").hidden || !$("capture").hidden) return;
  loadProjects().then(() => resetFeed()).catch(() => {});
});
async function api(body) {
  const key = KEEP_ACTIONS.has(body.action) ? keptKey(body) : null;
  try {
    const j = await apiLive(body);
    if (key) keepAnswer(key, body, j);
    return j;
  } catch (e) {
    if (!key || !noSignal(e)) throw e;
    const j = await keptAnswer(key);
    if (!j) throw e;
    showingKept();
    if (body.action === "note" && j.note) Object.assign(j.note, readEdits()[j.note.id] || {});
    return j;
  }
}
async function apiLive(body) {
  if (!navigator.onLine) throw new NoSignal();
  const { data: { session }, error } = await sb.auth.getSession();
  // An expired session refreshes over the network, so with no signal getSession comes back empty: that isn't a sign-out.
  if (!session) throw error && (!navigator.onLine || /fetch|network/i.test(error.message || "") || error.status === 0) ? new NoSignal() : new Error("signed out");
  let r;
  try {
    r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY },
      body: JSON.stringify(body),
    });
  } catch (e) { if (e?.name === "AbortError") throw e; throw new NoSignal(); } // fetch only throws when nothing came back
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) {
    // A 401 is either a dead session (signed out elsewhere, or expired) or a signed-in account that isn't the owner.
    // Ask Auth which: a dead session goes back to the sign-in screen with a plain reason.
    const { error } = await sb.auth.getUser();
    if (error) {
      signinNote = "You were signed out. Sign in again to carry on.";
      forgetKept(); await sb.auth.signOut({ scope: "local" });
      throw new Error("signed out");
    }
    throw new Error("This account isn't Hopper's owner.");
  }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

// ---------- screens ----------
function show(screen) { for (const s of ["signin", "home"]) $(s).hidden = s !== screen; }

let booted = false;
let signinNote = "";
// A sign-in link that failed comes back as ?error=...&error_code=... (or in the hash). Say why, then clear the address.
function linkError() {
  const p = new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, ""));
  const code = p.get("error_code") || p.get("error");
  if (!code) return "";
  history.replaceState({}, "", location.pathname === "/share" ? "/" : location.pathname);
  if (code === "otp_expired") return "That sign-in link has expired or was already used. Each new link cancels the ones before it, so use only the newest.";
  return `That sign-in link didn't work (${p.get("error_description") || code}). Request a new one.`;
}
function signinError(error) {
  if (error.status === 429 || /rate limit/i.test(error.message))
    return "Too many sign-in emails: Supabase sends at most 2 an hour. Try again in an hour, and use the newest link.";
  if (/code verifier/i.test(error.message))
    return "Open the link in the same browser you asked for it from (on Android, copy the link into Chrome).";
  return error.message;
}
const PENDING = "hopper.pendingShare";
async function boot() {
  if (booted) return;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  readShare();
  const bad = linkError();
  let session = null;
  try {
    const r = await sb.auth.getSession();
    session = r.data.session;
    if (r.error && !bad) signinNote = signinError(r.error);
  } catch (e) { signinNote = signinError(e); }
  if (bad) signinNote = bad;
  // With no signal an expired session can't refresh, but Keith is still signed in on this phone: open on what's kept.
  if (!session && !bad && !navigator.onLine && Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))) { session = true; signinNote = ""; }
  if (!session) {
    // Never leave a blank page: both screens start hidden, so always show one.
    $("signin-msg").textContent = signinNote;
    signinNote = "";
    // HOP-9: keep a share through sign-in. The magic link reloads the app, so park the share on this device.
    if (state.share) {
      try { localStorage.setItem(PENDING, JSON.stringify({ ...state.share, at: Date.now() })); } catch {}
      $("signin-msg").textContent = "Your share is kept. Sign in and it will be ready to save.";
    }
    show("signin"); return;
  }
  if (!state.share) {
    try {
      const p = JSON.parse(localStorage.getItem(PENDING) || "null");
      if (p && Date.now() - p.at < 86400000) state.share = { url: p.url || "", text: p.text || "", title: p.title || "", images: p.images || 0 };
    } catch {}
  }
  try { localStorage.removeItem(PENDING); } catch {}
  if (booted) return;
  booted = true;
  show("home");
  try {
    await loadProjects();
    track("open");
    route();
    if (state.share) { state.share.blobs = await sharedImages(state.share.images); saveShare(state.share); }
    sendWaiting(); // HOP-103: a note left mid-way when the app last closed, or one waiting for signal
  } catch (e) { $("status").textContent = e.message; }
}

sb.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN") boot();
  if (event === "SIGNED_OUT") { booted = false; $("signin-msg").textContent = signinNote; signinNote = ""; show("signin"); }
});

$("signin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("email").value.trim();
  // Back to the app's root: a parked share waits in localStorage (HOP-9), and an old ?error= must not ride along.
  const back = location.origin + "/";
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: back } });
  $("signin-msg").textContent = error ? signinError(error)
    : "Check your email. Type the code below, or open the link in this browser. Only the newest email works.";
  if (!error) $("code").focus();
});

$("code-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("email").value.trim(), token = $("code").value.replace(/\D/g, "");
  if (!email) { $("signin-msg").textContent = "Type your email above first."; return; }
  const { error } = await sb.auth.verifyOtp({ email, token, type: "email" });
  // Success fires SIGNED_IN, which boots the app.
  if (error) $("signin-msg").textContent = /expired|invalid/i.test(error.message)
    ? "That code has expired or is wrong. Use the code from the newest email." : signinError(error);
});

// ---------- projects and pills ----------
// Silent navigation count (hopper.ui_events): how often Keith switches project, to decide where the pills live.
// Fire and forget: a failed count never interrupts the app.
const device = () => (window.matchMedia("(max-width: 699px)").matches ? "phone" : "desktop");
function track(event, extra = {}) { api({ action: "event", event, device: device(), ...extra }).catch(() => {}); }

async function loadProjects() {
  const { projects, all = null, boards = [], books = null, look_back = null } = await api({ action: "projects" });
  state.projects = projects; state.all = all; state.kinds = boards; state.bookTile = books; state.lookBack = look_back;
  // Hopper opens on every note (15 Dec 2026, Keith: lean on Keep's ad hoc feel and on search); the project boards are
  // one tap away on the Projects | Notes switch.
  renderPills();
  if (state.boards && !$("boards").hidden) renderBoards();
  loadStatus();
}

// ---------- Through the hopper (8 Dec 2026, Keith) ----------
// While Hopper's background sweeps have work waiting, the boards home shows a progress bar for the slowest step
// ("Hopper has read 475 of 1,003 pictures · about 4 days to go"); it goes when nothing waits. A note shows its
// checkpoints only while one of its own steps still waits (Keith: finished notes stay clean).
const waitText = (h) => h < 1 ? "under an hour" : h < 36 ? `about ${plural(Math.round(h), "hour")}` : `about ${plural(Math.round(h / 24), "day")}`;
// Each step's line: the words before the count, and the thing counted (the count and thing go in bold).
const STATUS_TEXT = {
  filed: ["Hopper has filed", "notes"], searchable: ["Hopper has made searchable", "notes"],
  words: ["Hopper has read the words in", "pictures"], design: ["Hopper has read", "pictures"],
  book: ["Hopper has read", "book pages"], motion: ["Hopper has read the motion in", "clips"],
};
let statusAt = 0;
async function loadStatus() {
  if (Date.now() - statusAt < 60000) return renderStatus();
  statusAt = Date.now();
  try { state.status = await api({ action: "status" }); } catch { state.status = null; }
  renderStatus();
}
function renderStatus() {
  const box = $("hstat");
  const waiting = (state.status?.steps || []).filter((s) => s.waiting > 0).sort((a, b) => b.hours - a.hours);
  box.hidden = !waiting.length;
  if (!waiting.length) { box.replaceChildren(); return; }
  const s = waiting[0], n = (x) => Number(x).toLocaleString("en-GB");
  const pct = s.total ? Math.max(2, Math.round((100 * s.done) / s.total)) : 0;
  const [lead, thing] = STATUS_TEXT[s.key] || ["Hopper has done", "items"];
  box.title = waiting.map((w) => `${w.label}: ${n(w.waiting)} waiting, ${waitText(w.hours)}`).join("\n");
  box.replaceChildren(
    el("span", { class: "hs-bar", role: "progressbar", "aria-label": s.label,
      "aria-valuemin": "0", "aria-valuemax": String(s.total), "aria-valuenow": String(s.done) }, el("i", { style: `width: ${pct}%` })),
    el("span", { class: "hs-text" }, `${lead} `, el("b", {}, `${n(s.done)} of ${n(s.total)} ${thing}`),
      ` · ${waitText(s.hours)} to go`, waiting.length > 1 ? el("span", { class: "hs-more" }, ` · ${plural(waiting.length - 1, "other step")} waiting`) : null),
  );
}
function throughSteps(n) {
  const steps = n.through || [];
  if (!steps.length || steps.every((s) => s.done)) return null;
  const projects = (n.tags || []).filter((t) => t.kind === "project").map((t) => t.name);
  const section = (n.sections || []).find((x) => x.filed)?.name;
  const sub = (s) => !s.done ? waitText(s.hours)
    : s.key === "saved" ? fmtDate(s.at).replace(/ \d{4}$/, "")
    : s.key === "filed" ? ([projects[0], section].filter(Boolean).join(" · ") || (n.suggest_project ? `${n.suggest_project.name}?` : "no project"))
    : s.key === "searchable" ? "by meaning" : "read";
  return el("section", { class: "thru", "aria-label": "Through the hopper" },
    el("h3", { class: "thru-lab" }, "Through the hopper"),
    el("ol", { class: "steps", style: `--steps: ${steps.length}` }, steps.map((s) =>
      el("li", { class: `step ${s.done ? "done" : "wait"}` },
        el("span", { class: "c", "aria-hidden": "true" }, s.done ? icon("check") : null),
        el("span", { class: "t" }, s.label),
        el("span", { class: "s" }, sub(s))))));
}

// HOP-13: long-press a project pill (right-click on a computer) to pin it. Pinned pills come first, in the order they
// were pinned, with a pin mark; the rest stay in order of recent activity (the order comes from the projects action).
function renderPills() {
  const nav = $("pills"); nav.replaceChildren();
  const pill = (label, id) => el("button", { class: state.project === id ? "on" : "", onclick: () => { if (justPinned()) return; track("pill", { project_id: id }); pickProject(id); } }, label);
  const projectPill = (p) => {
    const b = el("button", { class: [state.project === p.id ? "on" : "", p.pinned ? "pinned" : ""].filter(Boolean).join(" "),
      title: p.pinned ? "Long-press or right-click to unpin" : "Long-press or right-click to pin",
      // A long-press that pinned the project doesn't also open it.
      onclick: () => { if (b.held || justPinned()) { b.held = false; return; } track("pill", { project_id: p.id }); pickProject(p.id); } },
      p.pinned ? icon("pinned") : null, projIcon(p), p.name);
    holdToPin(b, p);
    return b;
  };
  nav.append(el("button", { onclick: () => goBoards() }, "‹ Projects"), pill("All", null), ...state.projects.map(projectPill), el("button", { onclick: openProjects }, "All projects →"),
    el("button", { onclick: openNewProject }, "+ New project"), el("span", { class: "pills-end" }, stackSwitch()));
  renderBar(); renderHomeSwitch();
}

// The pills re-render (in a new order) once a pin is saved, so the tap that ends a long-press can land on a different
// pill: no pill opens for a moment after a long-press.
let pinPressAt = 0;
const justPinned = () => Date.now() - pinPressAt < 1200;
function holdToPin(b, p) { holdFor(b, () => togglePin(p)); }
// A long press on a touch screen, or a right-click, runs fn once; the click that ends a long press is ignored (b.held).
function holdFor(b, fn) {
  let timer = null, start = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  b.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return; // a mouse pins with right-click
    b.held = false; start = [e.clientX, e.clientY];
    timer = setTimeout(() => { b.held = true; timer = null; pinPressAt = Date.now(); fn(); }, 550);
  });
  b.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) cancel(); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, cancel);
  // Right-click pins instead of opening the browser menu. A touch long-press can also fire contextmenu: pin once.
  b.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (b.held) return;
    if (timer) { cancel(); b.held = true; pinPressAt = Date.now(); } // touch: the browser's own long-press got there first
    fn();
  });
}

async function togglePin(p) {
  const pinned = !p.pinned;
  try {
    await api({ action: "pin_project", project_id: p.id, pinned });
    toast(pinned ? `Pinned ${p.name}` : `Unpinned ${p.name}`);
    await loadProjects();
    if (!$("nav-sheet").hidden) renderNav();
  } catch (e) { toast(e.message); }
}

// Leaving a home (the boards, or every note) for a project or a board is a step the phone's back button undoes. The
// entry remembers which home it came from, so ‹ Projects goes back to the boards only when that was the way in.
function leaveHome(into = true) {
  if (state.boards) { state.boards = false; history.pushState({ feed: true, from: "boards" }, "", location.pathname); }
  else if (into && allNotes()) history.pushState({ feed: true, from: "notes" }, "", location.pathname);
}
async function pickProject(id) {
  leaveHome(!!id);
  state.project = id; state.kind = null; state.topic = null; clearSearch(); state.sortView = startView(id); state.unsorted = null;
  renderPills();
  const sub = $("subpills");
  state.topics = []; state.sectioned = false;
  if (id) renderTopicCards();
  if (!id) { sub.hidden = true; } else {
    sub.hidden = false; sub.replaceChildren();
    await loadTopics(id);
    if (state.project !== id) return; // picked another project while this one's topics loaded
  }
  resetFeed();
}
// A project's topic cards: its own sections when it has any (7 Dec 2026, Keith chose hybrid topics), otherwise the
// shared topics the AI gives notes.
async function loadTopics(id) {
  const { topics, sections } = await api({ action: "topics", project_id: id });
  if (state.project !== id) return;
  // The AI's topics show only where they divide the project: one that holds every note (all of a one-note project's
  // topics, say) is left out. Keith's own sections always show.
  const total = state.projects.find((x) => x.id === id)?.notes || 0;
  state.topics = sections ? topics : topics.filter((t) => !(t.notes >= total)); state.sectioned = !!sections;
  renderTopicCards();
  const tp = (label, name) => el("button", { class: state.topic === name ? "on" : "", onclick: () => { track("topic", { project_id: state.project, topic: name }); state.topic = name; pickTopic(); } }, label);
  $("subpills").replaceChildren(tp(allLabel(), null), ...topics.map((t) => tp(t.name, t.name)));
}
const allLabel = () => (state.sectioned ? "All sections" : "All topics");
function pickTopic() { for (const b of $("subpills").children) b.classList.toggle("on", b.textContent === (state.topic ?? allLabel())); renderTopicCards(); resetFeed(); }

// ---------- boards home (7 Dec 2026, Keith picked "A · Boards home") ----------
// After Pinterest's profile page: Hopper opens on a grid of project boards, All notes first. A cover is the newest three
// pictures, one large and two small; recent note titles fill a project with few pictures, and one with neither shows
// its cloth colour (the book stacks' palette, from a hash of the name). Inside a project its topics are cards.
function boardCover(items, key, cls = "bcover") {
  const k = hashOf(key) % 8;
  // A note title only fits the large place; a small one left over takes the cloth colour.
  const slots = (items || []).slice(0, cls === "bcover" ? 3 : 4).map((x, i) => x.image
    ? el("img", { src: x.image, alt: "", loading: "lazy", onerror: (e) => e.target.replaceWith(el("div", { class: `cloth cl-${k}` })) })
    : i === 0 && x.title ? el("div", { class: "tt" }, el("span", {}, x.title)) : el("div", { class: `cloth cl-${k}` }));
  if (!slots.length) return el("div", { class: `${cls} solo`, "aria-hidden": "true" }, el("div", { class: `cloth cl-${k}` }));
  // A topic card with one picture shows it whole, not beside three empty tiles.
  if (cls === "tc" && (items || []).filter((x) => x.image).length === 1 && items[0].image) return el("div", { class: `${cls} solo`, "aria-hidden": "true" }, slots[0]);
  while (slots.length < (cls === "bcover" ? 3 : 4)) slots.push(el("div", { class: `cloth cl-${k}` }));
  return el("div", { class: cls, "aria-hidden": "true" }, ...slots);
}
const plural = (n, w) => { n = Number(n) || 0; return `${n.toLocaleString("en-GB")} ${w}${n === 1 ? "" : "s"}`; };
function boardFor(p) {
  const b = el("button", { type: "button", class: "board", "data-project": p.id ?? "all",
    title: p.id ? (p.pinned ? "Long-press or right-click to unpin" : "Long-press or right-click to pin") : null,
    onclick: () => { if (b.held || justPinned()) { b.held = false; return; } track("board", { project_id: p.id ?? null }); pickProject(p.id ?? null); } },
    p.id && !(p.cover || []).length ? inkCover(p) : boardCover(p.cover, p.name),
    el("span", { class: "b-name" }, p.pinned ? icon("pinned") : null, p.id ? projIcon(p) : null, p.name),
    el("span", { class: "b-meta" }, ...(p.kind === "study" ? [el("span", { class: "b-study" }, "Study"), ` · ${p.notes ? plural(p.notes, "reference") : "No references yet"}${p.open ? ` · ${p.open} open` : ""}`] : []), p.kind === "study" ? "" : [p.id && !p.notes ? "No notes yet" : plural(p.notes || 0, "note"), p.suggested ? `${p.suggested.toLocaleString("en-GB")} suggested` : null, p.topics && (p.sections || p.topics < p.notes) ? plural(p.topics, p.sections ? "section" : "topic") : null].filter(Boolean).join(" · ")));
  if (p.id) { holdToPin(b, p); b.style.setProperty("--pc", `var(--riso-${inkOf(p)})`); } // its ink, for the cover and the hover plate
  return b;
}
// A project with nothing to show yet: its icon large on a halftone of its ink.
function inkCover(p) {
  const c = el("div", { class: "bcover solo ink-cover", "aria-hidden": "true" }, projIcon(p, "big"));
  c.style.setProperty("--pc", `var(--riso-${inkOf(p)})`);
  return c;
}
function renderBoards() {
  // All notes is the Notes side of the Projects | Notes switch rather than a board (Keith: phone 7 Dec, computers 8 Dec).
  const boards = state.projects;
  const cells = boards.map(boardFor);
  // On a phone the grid runs bottom-up like the feed: rows of two, first row lowest, so All notes lands bottom left by
  // the thumb. An odd last row (now the top one) keeps its board on the left with a gap beside it.
  let shown = cells;
  if (flipped()) {
    const rows = [];
    for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
    if (rows.at(-1).length === 1) rows.at(-1).push(el("span", { "aria-hidden": "true" }));
    shown = rows.reverse().flat();
  }
  $("boards-meta").textContent = `${plural(state.projects.length, "project")} · by last note added`;
  $("boards-grid").replaceChildren(...shown);
  renderKinds();
}
// Smart boards (7 Dec 2026): Hopper's own groupings by what a note is (app screens, type and lettering, palettes...),
// from its reads of each picture. Keith files nothing; a note can sit on several. They sit after the projects.
function kindBoard(k) {
  return el("button", { type: "button", class: "board kind", "data-kind": k.key,
    onclick: () => { track("board", { kind: k.key }); pickKind(k.key); } },
    boardCover(k.cover, `kind|${k.key}`),
    el("span", { class: "b-name" }, k.name),
    el("span", { class: "b-meta" }, plural(k.notes, "note")));
}
function renderKinds() {
  const books = state.bookTile ? booksBoard(state.bookTile) : null;
  const look = state.lookBack ? lookBackBoard(state.lookBack) : null;
  $("kinds").hidden = !state.kinds.length && !books && !look;
  $("kinds-grid").replaceChildren(...[look, books, ...state.kinds.map(kindBoard)].filter(Boolean));
}
// Look back (HOP-19, Keith chose the tile before Books): today's round of old notes. The cover is a line from the first
// note still waiting, set like a page; once the round is done it says so until tomorrow's.
// The done mark (Keith, 10 Dec 2026: riso, overcut): a block of Hopper blue with the tick knocked out to the paper,
// over a fluorescent pink plate printed a touch out of register. The plates are the mark's ::before and ::after.
// Every empty and done state wears the same mark (Keith chose "Build all eight as shown", 10 Dec 2026): the tick for
// done, a Phosphor icon's outline for empty, a project's own ink and icon for a project with nothing in it yet.
function risoTick(icon = "check-fat", { ink = null, small = false } = {}) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS(NS, "use"); u.setAttribute("href", `/icons/ph/${icon}.svg#${icon === "check-fat" ? "f" : "l"}`); s.append(u);
  const m = el("span", { class: `riso-tick${small ? " small" : ""}` }, s);
  if (ink) m.style.setProperty("--mark-ink", `var(--riso-${ink})`);
  return m;
}
// An empty or done state: the mark, a heading, a line, and a way on. Search's is smaller, under the bar.
function emptyState({ icon, ink, title, text, action, small = false }) {
  return el("div", { class: `empty-state${small ? " small" : ""}` }, ...[risoTick(icon, { ink, small }), el("h3", {}, title),
    el("p", { class: "muted" }, text), action ? el("button", { type: "button", class: "chip-btn", onclick: action[1] }, action[0]) : null].filter(Boolean));
}
function showEmpty(node) { $("empty").replaceChildren(...[node].filter(Boolean)); $("empty").hidden = !node; }
function lookBackBoard(t) {
  const done = !t.left;
  return el("button", { type: "button", class: `board kind look-tile${done ? " done" : ""}`, "data-kind": "look-back",
    onclick: () => { track("board", { kind: "look-back" }); openLookBack(); } },
    el("div", { class: "bcover lk-page", "aria-hidden": "true" },
      done ? risoTick() : el("q", {}, t.line || "Ten notes from before")),
    el("span", { class: "b-name" }, "Look back"),
    el("span", { class: "b-meta" }, done ? `Done today · ${t.kept} kept` : t.left < t.total ? `${t.left} of ${t.total} left today` : `${plural(t.total, "note")} from before`));
}
// The Books board's tile leads Hopper's own boards: the covers of the books mentioned most recently.
function booksBoard(t) {
  return el("button", { type: "button", class: "board kind", "data-kind": "books",
    onclick: () => { track("board", { kind: "books" }); openView("books"); } },
    el("div", { class: "bcover bk-shelf", "aria-hidden": "true" }, ...(t.cover || []).slice(0, 3).map((c, i) => el("img", { src: c.image, alt: "", loading: "lazy",
      onerror: (e) => e.target.replaceWith(coverFor({ key: `books|${i}`, title: "" })) }))),
    el("span", { class: "b-name" }, "Books"),
    el("span", { class: "b-meta" }, plural(t.count, "book")));
}
function pickKind(key) {
  leaveHome();
  state.kind = key; state.project = null; state.topic = null; state.topics = []; clearSearch();
  renderPills(); $("subpills").hidden = true;
  renderKindHead();
  resetFeed();
}
function renderKindHead() {
  const k = state.kinds.find((x) => x.key === state.kind);
  if (!k) return;
  $("ph-name").textContent = k.name;
  $("ph-desc").textContent = `${plural(k.notes, "note")} · gathered by Hopper from what's in each picture, across every project`;
  $("topic-cards").replaceChildren(); $("topic-cards").hidden = true;
}
function showBoards(on) {
  $("boards").hidden = !on;
  $("home").classList.toggle("on-boards", on);
  $("project-head").hidden = on || !(state.project || state.kind) || state.archived || state.bin || !!state.stack || !!state.q;
  $("home").classList.toggle("in-project", !$("project-head").hidden);
  if (on) { renderBoards(); loadStatus(); }
  renderHomeSwitch(on);
}
// Phone (7 Dec 2026, Keith): Projects | Notes switches the home between the boards and every note, by the bar.
// It replaces the All notes board and the New project button, which moved into +.
const allNotes = () => !state.boards && !state.project && !state.kind && !state.q && !state.archived && !state.bin && !state.stack && !state.books && !state.library;
function renderHomeSwitch(boards = !!state.boards) {
  const notes = allNotes();
  $("notes-head").hidden = !notes;
  // On a computer every note reads like the phone (8 Dec 2026, Keith): this head row replaces the pill row, so Free |
  // Stacked moves into it; the pills come back inside a project.
  document.body.classList.toggle("all-notes", notes);
  $("notes-stack").replaceChildren(notes ? stackSwitch() : "");
  $("notes-meta").textContent = state.all?.notes ? `${plural(state.all.notes, "note")} · newest first` : "Every note";
  const seg = (on) => el("span", { class: "seg", role: "group", "aria-label": "Show" },
    el("button", { type: "button", "aria-pressed": String(on === "projects"), onclick: () => on !== "projects" && goBoards() }, "Projects"),
    el("button", { type: "button", "aria-pressed": String(on === "notes"), onclick: () => on !== "notes" && goNotes() }, "Notes"),
    el("button", { type: "button", "aria-pressed": String(on === "library"), onclick: () => on !== "library" && goLibrary() }, "Library"));
  for (const h of document.querySelectorAll(".home-switch")) h.replaceChildren(seg(boards ? "projects" : notes ? "notes" : state.library ? "library" : null));
}
function goNotes() { if (state.library) setView(null); pickProject(null); }
// The Library (HOP-121): the third place. Its pages are history steps of their own ({ library: place }), as the boards
// are, so Back walks out of a feel, then out of the Library. app/library.js draws it.
const library = createLibrary({ $, el, icon, api, toast, plural, copyHex, fmtDate, openNote, closeOverlay, onPlace: () => renderBar() });
// A study (HOP-73) is a project that opens as its brief, questions and gaps; app/study.js draws it in the feed's place.
const isStudy = (id) => projectById(id)?.kind === "study";
const studyOn = () => inProjectHome() && !state.books && !state.library && isStudy(state.project);
const study = createStudy({ $, el, icon, api, toast, plural, fmtDate, autosize, projIcon, openNote, openSection, openLook, openDelete: openDeleteProject,
  onCounts: (open) => { const p = projectById(state.project); if (p && open != null) p.open = open; if (studyOn()) renderBar(); } }); // the phone bar's row names what the study holds
function goLibrary(place = { shelf: "feel" }, push = true) {
  if (push) history.pushState({ library: place }, "", "/");
  state.boards = false; state.project = null; state.kind = null; state.topic = null; state.topics = []; clearSearch();
  if (!state.library) { setView("library"); renderPills(); resetFeed(); }
  library.enter(place, !push);
}
function goBoards(push = true) {
  if (!state.boards && push && history.state?.from === "boards") { history.back(); return; } // the way in was a board: go back to it
  // Notes is the root now, so the boards are a step back undoes.
  if (push && !state.boards && !history.state?.boards) history.pushState({ boards: true }, "", "/");
  state.boards = true; state.project = null; state.kind = null; state.topic = null; state.topics = []; clearSearch();
  setView(null); renderPills(); resetFeed();
}
$("boards-new").addEventListener("click", openNewProject);
// The wordmark is the way home: every note, from anywhere (a note, a project, the boards, a search, Archived or the Bin).
for (const a of document.querySelectorAll(".wm-home")) a.addEventListener("click", async (e) => {
  e.preventDefault();
  if (state.note) { await closeDetail(); }
  // this history entry is the home now, so back from anything opened next returns here
  history.replaceState({}, "", "/");
  state.boards = false; setView(null);
  pickProject(null);
});

// Delete a project (7 Dec 2026). Its notes stay in Hopper unless Keith ticks the Bin for those in no other project.
async function openDeleteProject() {
  const id = state.project, p = state.projects.find((x) => x.id === id);
  if (!p) return;
  try {
    const { notes, only_here } = await api({ action: "delete_project", project_id: id, preview: true });
    state.deleting = id;
    $("pd-head").textContent = `Delete ${p.name}?`;
    $("pd-note").textContent = notes
      ? `Its ${plural(notes, "note")} stay in Hopper, in All notes${notes > only_here ? " and their other projects" : ""}. ${isStudy(id) ? "Its brief, questions and findings go" : "Its sections go"} with it.`
      : "It has no notes.";
    $("pd-bin").checked = false;
    $("pd-bin-row").hidden = !only_here;
    $("pd-bin-label").textContent = `Also move the ${only_here === 1 ? "note" : `${plural(only_here, "note")}`} in no other project to the Bin (you can restore ${only_here === 1 ? "it" : "them"} for 7 days)`;
    $("project-sheet").hidden = false;
  } catch (e) { toast(e.message); }
}
$("ph-more").addEventListener("click", openDeleteProject);
$("pd-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = state.deleting, p = state.projects.find((x) => x.id === id);
  $("pd-go").disabled = true;
  try {
    const { binned } = await api({ action: "delete_project", project_id: id, bin_notes: $("pd-bin").checked });
    closeOverlay("project-sheet");
    await loadProjects();
    goBoards(false);
    toast(`Deleted ${p?.name ?? "the project"}${binned ? `; ${plural(binned, "note")} moved to the Bin` : ""}`);
  } catch (err) { toast(err.message); } finally { $("pd-go").disabled = false; }
});
// Ink and icon (8 Dec 2026): from the icon by a project's name on a computer, or the phone's navigation sheet. A pick
// saves at once; Let Hopper choose asks Claude Haiku again, from the project's name and description.
const LOOK_START = ("castle-turret pen-nib mountains identification-card sword graduation-cap archive compass newspaper scroll tray "
  + "briefcase book-open books house map-trifold pencil-simple-line tree leaf flower-lotus feather anchor lighthouse campfire crown "
  + "dice-five music-notes camera film-strip puzzle-piece church bird fish key hourglass globe-hemisphere-west sun moon-stars star "
  + "flask palette plant boat tent coffee hammer paint-brush stamp printer lightbulb heart rocket shield users-three").split(" ");
let iconIndex = null;
async function loadIconIndex() {
  if (!iconIndex) iconIndex = fetch("/icons/ph/index.json").then((r) => r.json()).catch(() => { iconIndex = null; return []; });
  return iconIndex;
}
function openLook() {
  const p = state.projects.find((x) => x.id === state.project);
  if (!p) return;
  state.looking = p.id;
  $("lk-q").value = "";
  renderLook();
  $("look-sheet").hidden = false;
  loadIconIndex();
}
function renderLook() {
  const p = state.projects.find((x) => x.id === state.looking);
  if (!p) return;
  $("lk-name").textContent = p.name;
  $("lk-big").replaceChildren(projIcon(p, "big"));
  $("lk-inks").replaceChildren(...INKS.map(([key, label]) => {
    const b = el("button", { type: "button", class: "lk-ink", role: "radio", "aria-checked": String(inkOf(p) === key), "aria-label": label, title: label,
      onclick: () => setLook({ ink: key }) });
    b.style.setProperty("--pc", `var(--riso-${key})`);
    return b;
  }));
  renderLookIcons();
}
async function renderLookIcons() {
  const p = state.projects.find((x) => x.id === state.looking);
  if (!p) return;
  const q = $("lk-q").value.trim().toLowerCase();
  let names = LOOK_START;
  if (q) {
    const terms = q.split(/\s+/);
    names = (await loadIconIndex()).filter(([, words]) => terms.every((t) => words.includes(t))).map(([n]) => n).slice(0, 96);
    if ($("lk-q").value.trim().toLowerCase() !== q) return; // a newer search has drawn already
  }
  if (!names.includes(iconOf(p)) && !q) names = [iconOf(p), ...names];
  $("lk-icons").replaceChildren(...names.map((name) => el("button", { type: "button", class: iconOf(p) === name ? "lk-icon on" : "lk-icon",
    "aria-label": name.replace(/-/g, " "), title: name.replace(/-/g, " "), "aria-pressed": String(iconOf(p) === name), onclick: () => setLook({ icon: name }) },
    projIcon({ ink: inkOf(p), icon: name }))));
  $("lk-none").hidden = names.length > 0;
}
async function setLook(change) {
  const p = state.projects.find((x) => x.id === state.looking);
  if (!p) return;
  const was = { ink: p.ink, icon: p.icon };
  if (!change.auto) { Object.assign(p, { ink: inkOf(p), icon: iconOf(p) }, change); redrawLook(); }
  if (change.auto) $("lk-auto").disabled = true;
  try {
    const { project } = await api({ action: "style_project", project_id: p.id, ...change });
    Object.assign(p, { ink: project.ink, icon: project.icon });
    redrawLook();
  } catch (e) { Object.assign(p, was); redrawLook(); toast(e.message); }
  finally { $("lk-auto").disabled = false; }
}
function redrawLook() {
  if (!$("look-sheet").hidden) renderLook();
  renderPills();
  if (state.project) renderTopicCards();
  if (studyOn()) { const p = projectById(state.project); study.redraw({ ink: p.ink, icon: p.icon }); }
  if (state.boards && !$("boards").hidden) renderBoards();
  redrawChips();
}
$("ph-look").addEventListener("click", openLook);
$("lk-q").addEventListener("input", renderLookIcons);
$("lk-auto").addEventListener("click", () => setLook({ auto: true }));

function topicCards(onpick) {
  const p = state.projects.find((x) => x.id === state.project);
  const t = (name, label, meta, cover, section) => {
    const b = el("button", { type: "button", class: state.topic === name ? "tcard on" : "tcard", "data-section": section?.section_id ?? null,
      title: section ? "Long-press or right-click to rename" : null, "aria-pressed": String(state.topic === name),
      onclick: () => { if (b.held) { b.held = false; return; } track("topic", { project_id: state.project, topic: name }); onpick?.(); state.topic = name; pickTopic(); } },
      boardCover((cover || []).map((image) => ({ image })), `${p?.name}|${label}`, "tc"), el("span", { class: "t-name" }, label), el("span", { class: "t-meta" }, meta));
    if (section) holdFor(b, () => openSection(section));
    return b;
  };
  // Adding a section is the last card. The first one turns the project's shared topics into its own sections.
  const add = el("button", { type: "button", class: "tcard add", onclick: () => { onpick?.(); openSection(null); } },
    el("div", { class: "tc solo", "aria-hidden": "true" }, el("span", { class: "plus" }, "＋")),
    el("span", { class: "t-name" }, "Section"), el("span", { class: "t-meta" }, state.sectioned ? "Add one" : "Make your own"));
  // "All" is only a choice when there is something else to choose.
  const all = state.topics.length ? t(null, allLabel(), plural(p?.notes || 0, "note"), (p?.cover || []).filter((x) => x.image).map((x) => x.image)) : null;
  return [all,
    ...state.topics.map((x) => t(x.name, x.name, plural(x.notes, "note"), x.cover, state.sectioned ? x : null)), add].filter(Boolean);
}

// New section, or rename / delete a held one. Deleting keeps the notes in the project.
function openSection(sec) {
  state.editSection = sec;
  const p = state.projects.find((x) => x.id === state.project);
  const q = isStudy(state.project); // a study's sections are its questions
  $("sec-head").textContent = q ? (sec ? "Reword question" : "New question") : sec ? "Rename section" : `New section in ${p?.name ?? "this project"}`;
  $("sec-name").maxLength = q ? 120 : 40; $("sec-name").placeholder = q ? "What does the study need to answer?" : "Section name";
  $("sec-delete").textContent = q ? "Delete question" : "Delete section";
  $("sec-name").value = sec?.name ?? "";
  $("sec-note").textContent = q ? (sec ? `${plural(sec.notes, "reference")}. Deleting the question keeps them in the study.` : "File references under it from a note, or ask Claude to.")
    : sec ? `${plural(sec.notes, "note")}. Deleting the section keeps them in ${p?.name ?? "the project"}.`
    : state.sectioned ? "Hopper files new notes into sections by their name." : "Your own sections replace the AI's topics here. Hopper files new notes into them by their name.";
  $("sec-go").textContent = sec ? "Save" : "Add";
  $("sec-delete").hidden = !sec;
  $("new-section").hidden = false;
  $("sec-name").focus();
}
$("sec-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("sec-name").value.trim(), sec = state.editSection, id = state.project;
  if (!name) { toast("Give it a name"); return; }
  $("sec-go").disabled = true;
  try {
    await api(sec ? { action: "rename_section", section_id: sec.section_id, name } : { action: "create_section", project_id: id, name });
    closeOverlay("new-section");
    if (sec && state.topic === sec.name) state.topic = name;
    await Promise.all([loadTopics(id), loadProjects()]);
    if (studyOn()) study.refresh();
    if (!sec) toast(`Added ${name}`);
  } catch (err) { toast(err.message); } finally { $("sec-go").disabled = false; }
});
$("sec-delete").addEventListener("click", async () => {
  const sec = state.editSection, id = state.project;
  if (!sec) return;
  try {
    await api({ action: "delete_section", section_id: sec.section_id });
    closeOverlay("new-section");
    if (state.topic === sec.name) { state.topic = null; resetFeed(); }
    await Promise.all([loadTopics(id), loadProjects()]);
    if (studyOn()) study.refresh();
    toast(`Deleted ${sec.name}`);
  } catch (err) { toast(err.message); }
});
function renderTopicCards() {
  const p = state.projects.find((x) => x.id === state.project);
  $("ph-name").textContent = p?.name ?? "";
  $("ph-look").replaceChildren(...(p ? [projIcon(p)] : []));
  $("ph-look").hidden = !p;
  $("ph-desc").textContent = [p?.description, p ? [plural(p.notes || 0, "note"), state.topics.length ? plural(state.topics.length, state.sectioned ? "section" : "topic") : null].filter(Boolean).join(" · ") : null].filter(Boolean).join(" · ");
  $("topic-cards").replaceChildren(...(p ? topicCards() : []));
  $("topic-cards").hidden = !p;
  renderBar();
  renderSortHead();
}

// ---------- sorting notes into sections (7 Dec 2026, Keith chose "Build it as shown") ----------
// Inside a project with sections, with no section picked, the feed is an inbox: the notes in none of its sections.
// Each carries Hopper's guess as a chip ("→ Tkarum?"), from how close in meaning it is to each section's notes; a tap
// files it there, or drag the note onto any section card. A filed note leaves the inbox, its section's count and cover
// change at once, and Undo puts it back. All shows every note, sorted or not; an empty inbox says All sorted.
const inProjectFeed = () => !!(state.project && state.sectioned && !state.topic && !state.archived && !state.bin && !state.q && !state.kind && !state.stack && !state.boards);
const sorting = () => inProjectFeed() && state.sortView === "unsorted";
// Suggested projects (9 Dec 2026, Keith: "projects are conscious acts by me"). A project holds only what Keith filed,
// himself or by asking Claude. Where Hopper would have filed a note on its own it suggests instead: a dashed chip on the
// note, and a Suggested list inside the project (In project | Suggested, or Unsorted | All | Suggested where there are
// sections). Add files the note; ✕ refuses, and Hopper doesn't suggest that project for the note again.
const projectById = (id) => state.projects.find((p) => p.id === id);
const inProjectHome = () => !!(state.project && !state.topic && !state.archived && !state.bin && !state.q && !state.kind && !state.stack && !state.boards);
const suggesting = () => inProjectHome() && state.sortView === "suggested";
// A project with nothing filed yet but suggestions waiting opens on them. Otherwise a project opens on all its notes,
// sorted into sections or not (15 Dec 2026, Keith); the Unsorted inbox is one tap away.
const startView = (id) => { const p = projectById(id); return p && !isStudy(id) && !p.notes && p.suggested ? "suggested" : "all"; };
function renderSortHead() {
  const h = $("sort-head"), ph = $("project-head"), p = projectById(state.project);
  const sug = p?.suggested || 0;
  const on = inProjectHome() && (state.sectioned || sug > 0 || state.sortView === "suggested");
  h.hidden = !on;
  $("sort-empty").hidden = !(on && sorting() && state.unsorted === 0);
  ph.classList.toggle("sorting", on && sorting());
  if (!on) return;
  const n = state.unsorted ?? 0;
  const seg = (v, label) => el("button", { type: "button", class: state.sortView === v ? "on" : "", "aria-pressed": String(state.sortView === v),
    onclick: () => { if (state.sortView === v) return; state.sortView = v; resetFeed(); } }, label);
  const segs = state.sectioned
    ? [seg("all", p?.notes ? `All · ${p.notes.toLocaleString("en-GB")}` : "All"), seg("unsorted", n ? `Unsorted · ${n.toLocaleString("en-GB")}` : "Unsorted")]
    : [seg("all", `In project · ${(p?.notes || 0).toLocaleString("en-GB")}`)];
  if (sug || state.sortView === "suggested") segs.push(seg("suggested", sug ? `Suggested · ${sug.toLocaleString("en-GB")}` : "Suggested"));
  const hint = suggesting() ? (sug ? (flipped() ? "Hopper thinks these belong here. Tap Add to file one." : "Hopper thinks these belong here. Nothing is filed until you add it.") : null)
    : sorting() && n ? (flipped() ? "Tap a guess, or hold a note and drag it to a section" : "Click a guess, or drag a note to a section") : null;
  h.replaceChildren(...[el("div", { class: "seg", role: "group", "aria-label": "Show" }, ...segs), hint ? el("span", { class: "sh-hint" }, hint) : null].filter(Boolean));
  // On a computer the section cards stay in view while you scroll the inbox, so any note can reach one.
  const shelf = $("topic-cards"), top = $("top")?.offsetHeight || 0;
  ph.style.setProperty("--stick", `${top - shelf.offsetTop}px`);
  ph.style.setProperty("--stick-hidden", `${-shelf.offsetTop}px`);
}
// Counts move at once when a suggestion is added or refused, on the project's head and its board.
function countSuggestion(name, added, back = false) {
  const p = state.projects.find((x) => x.name === name);
  if (!p) return;
  const d = back ? -1 : 1;
  p.suggested = Math.max(0, (p.suggested || 0) - d);
  if (added) p.notes = Math.max(0, (p.notes || 0) + d);
  if (p.id === state.project) { renderTopicCards(); }
}
async function answerSuggestion(n, s, added) {
  await api({ action: "tag", id: n.id, kind: "project", name: s.name, op: added ? "confirm" : "remove" });
  countSuggestion(s.name, added);
}
async function undoSuggestion(n, s, added) {
  // Undo puts the suggestion back as it was: an added note leaves the project, a refusal is forgotten.
  await api({ action: "unsuggest", id: n.id, project_id: s.project_id, added });
  countSuggestion(s.name, added, true);
}
// A card in a project's Suggested list: Add files it, ✕ refuses.
function suggestChips(n, c) {
  const s = n.suggest_project;
  const go = (added) => async (e) => {
    e.stopPropagation();
    c.classList.add("filing");
    setTimeout(() => { dropCard(c); if (suggesting() && !hasCards($("feed"))) { if (projectById(state.project)?.suggested) resetFeed(); else showEmpty(feedEmpty(false, true)); } }, 260);
    try { await answerSuggestion(n, s, added); }
    catch (err) { toast(err.message); resetFeed(); return; }
    toast(added ? `Added to ${s.name}` : `Hopper won't suggest ${s.name} for this note again`, { label: "Undo", onclick: async () => {
      try { await undoSuggestion(n, s, added); } catch (err) { toast(err.message); }
      if (state.project === s.project_id) resetFeed();
    } });
  };
  return el("div", { class: "c-sug" },
    el("button", { type: "button", class: "c-guess", title: s.near ? `Add to ${s.name}: close to “${s.near}”` : `Add to ${s.name}`, onclick: go(true) },
      el("span", { class: "arr", "aria-hidden": "true" }, "+"), "Add"),
    el("button", { type: "button", class: "c-guess c-no", title: "Not this project", "aria-label": `Not ${s.name}`, onclick: go(false) }, "✕"));
}
// On a note: Hopper's suggestion as a dashed chip after the projects Keith chose, and why it thinks so.
function suggestChip(n) {
  const s = n.suggest_project;
  if (!s) return [];
  const p = projectNamed(s.name);
  const answer = (added) => async () => {
    try { await answerSuggestion(n, s, added); } catch (err) { toast(err.message); return; }
    n.suggest_project = null;
    if (added) n.tags = [...(n.tags || []), { kind: "project", name: s.name, confidence: "high", confirmed: true }];
    redrawChips(); refreshCard(n.id, cardFromNote(n));
    const undo = { label: "Undo", onclick: async () => {
      try { await undoSuggestion(n, s, added); } catch (err) { toast(err.message); return; }
      if (added) n.tags = (n.tags || []).filter((t) => !(t.kind === "project" && t.name === s.name));
      n.suggest_project = s;
      if (state.note?.id === n.id) redrawChips();
      refreshCard(n.id, cardFromNote(n));
    } };
    // Added: the section comes next, as everywhere a note is filed (HOP-105).
    if (added && p) openFiler(filerNote(n), { at: p, undo, said: `Added to ${s.name}` });
    else toast(added ? `Added to ${s.name}` : `Hopper won't suggest ${s.name} for this note again`, undo);
  };
  return [
    el("span", { class: "chip sug" },
      el("button", { type: "button", class: "sug-add", title: `Add to ${s.name}`, onclick: answer(true) },
        el("span", { class: "plus", "aria-hidden": "true" }, "+"), p ? projIcon(p) : null, `${s.name}?`),
      el("button", { type: "button", class: "sug-no", title: "Not this project", "aria-label": `Not ${s.name}`, onclick: answer(false) }, "✕")),
    el("p", { class: "sug-why" }, s.near ? `Suggested by Hopper: it's close to “${s.near}” in that project. Nothing is filed until you add it.`
      : "Suggested by Hopper. Nothing is filed until you add it."),
  ];
}
$("sort-all").addEventListener("click", () => { state.sortView = "all"; resetFeed(); });
function guessChip(n) {
  if (!n.suggest) return null;
  return el("button", { type: "button", class: "c-guess", title: `File in ${n.suggest.name}`,
    onclick: (e) => { e.stopPropagation(); fileNote(n, n.suggest, e.currentTarget.closest(".card")); } },
    el("span", { class: "arr", "aria-hidden": "true" }, "→"), `${n.suggest.name}?`);
}
async function fileNote(n, sec, c) {
  const id = state.project;
  // Straight away: the card leaves and the section card counts it and shows its picture; the server follows.
  c?.classList.add("filing");
  const t = state.topics.find((x) => x.section_id === sec.section_id);
  if (t) { t.notes += 1; if (n.image) t.cover = [n.image, ...(t.cover || [])].slice(0, 4); }
  state.unsorted = Math.max(0, (state.unsorted ?? 1) - 1);
  renderTopicCards();
  for (const b of document.querySelectorAll(`.tcard[data-section="${sec.section_id}"]`)) { b.classList.remove("got"); void b.offsetWidth; b.classList.add("got"); }
  setTimeout(() => {
    dropCard(c);
    // The page of the inbox is used up but more notes wait: bring the next ones.
    if (sorting() && !hasCards($("feed")) && state.unsorted) resetFeed();
  }, 260);
  toast(`Filed in ${sec.name}`, { label: "Undo", onclick: () => unfile(n, sec) });
  try { await api({ action: "tag", id: n.id, kind: "section", section_id: sec.section_id, op: "add" }); }
  catch (e) { toast(e.message); if (state.project === id) { await loadTopics(id); resetFeed(); } }
}
async function unfile(n, sec) {
  const id = state.project;
  try { await api({ action: "tag", id: n.id, kind: "section", section_id: sec.section_id, op: "remove" }); }
  catch (e) { toast(e.message); return; }
  if (state.project !== id) return;
  await loadTopics(id);
  resetFeed();
}
// Drag a note onto a section card. With a mouse it starts after a small move; on a touch screen after a short hold,
// so an ordinary swipe still scrolls. On a phone the section row opens into a grid of every section meanwhile.
function dragToSection(c, n) {
  let start = null, ghost = null, over = null, timer = null;
  const target = (x, y) => document.elementsFromPoint(x, y).map((e) => e.closest?.(".tcard[data-section]")).find(Boolean) || null;
  const begin = () => {
    const r = c.getBoundingClientRect();
    ghost = c.cloneNode(true); ghost.classList.add("drag-ghost"); ghost.removeAttribute("data-id");
    ghost.style.width = `${r.width}px`;
    document.body.append(ghost); c.classList.add("dragging"); document.body.classList.add("sorting-drag");
    navigator.vibrate?.(10);
  };
  const follow = (x, y) => {
    // The note shrinks to a small tile beside the pointer, so the section card under it stays in sight.
    const k = Math.min(1, 96 / ghost.offsetWidth), gx = Math.min(x + 14, innerWidth - 104);
    const gy = flipped() ? y - 14 - ghost.offsetHeight * k : y + 14;
    ghost.style.transform = `translate(${gx}px, ${gy}px) scale(${k}) rotate(-3deg)`;
  };
  const move = (e) => {
    if (!start) return;
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (!ghost) {
      if (e.pointerType === "mouse" && far > 8) begin();
      else if (e.pointerType !== "mouse" && far > 10) { stop(); return; } // a swipe: let it scroll
      if (!ghost) return;
    }
    e.preventDefault();
    follow(e.clientX, e.clientY);
    const t = target(e.clientX, e.clientY);
    if (t !== over) { over?.classList.remove("drop"); over = t; over?.classList.add("drop"); }
  };
  const stop = () => {
    clearTimeout(timer); start = null;
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", stop);
    if (!ghost) return;
    over?.classList.remove("drop"); ghost.remove(); ghost = null; over = null;
    c.classList.remove("dragging"); document.body.classList.remove("sorting-drag");
  };
  const end = () => {
    const sec = ghost && over && state.topics.find((x) => x.section_id === over.dataset.section);
    if (ghost) { // the drop isn't also a click that opens the note
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", eat, { capture: true }), 400);
    }
    stop();
    if (sec) fileNote(n, sec, c);
  };
  c.addEventListener("pointerdown", (e) => {
    if (!sorting() || e.button > 0 || e.target.closest(".c-guess")) return;
    start = { x: e.clientX, y: e.clientY };
    if (e.pointerType !== "mouse") timer = setTimeout(() => { if (start) { begin(); follow(start.x, start.y); } }, 320);
    addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", end); addEventListener("pointercancel", stop);
  });
  c.addEventListener("contextmenu", (e) => { if (sorting()) e.preventDefault(); });
  c.addEventListener("touchmove", (e) => { if (ghost) e.preventDefault(); }, { passive: false });
}

function openProjects() {
  track("sheet");
  $("menu").hidden = true;
  const g = $("projects-grid"); g.replaceChildren();
  for (const p of state.projects) g.append(el("button", { onclick: () => { track("sheet_pick", { project_id: p.id }); closeOverlay("projects-sheet"); setArchived(false); pickProject(p.id); } }, el("b", {}, p.name), el("span", { class: "muted" }, p.notes ? `${p.notes} notes · ${fmtDate(p.last_activity)}` : "No notes yet")));
  $("projects-sheet").hidden = false;
}

// HOP-84: make a project from the app. The description is required: Hopper's filing reads it to decide what belongs.
// Once it exists the project opens straight away (9 Dec 2026, Keith: Hopper is visual, so a list of titles to tick
// can't be judged). The notes closest to it, by meaning and by look, wait on its Suggested list as picture cards,
// each added or refused there.
function openNewProject() {
  $("menu").hidden = true;
  closeOverlay("projects-sheet");
  $("np-name").value = ""; $("np-desc").value = "";
  $("np-go").textContent = "Create"; $("np-go").disabled = false;
  $("new-project").hidden = false;
  $("np-name").focus();
}

async function createProject() {
  const name = $("np-name").value.trim(), description = $("np-desc").value.trim();
  if (!name || !description) { toast(name ? "Add a line on what belongs in it" : "Give it a name"); return; }
  $("np-go").disabled = true; $("np-go").textContent = "Creating…";
  try {
    const { project, suggested = 0 } = await api({ action: "create_project", name, description });
    await loadProjects();
    state.tagOptions = null;
    closeOverlay("new-project");
    setView(null); pickProject(project.id);
    toast(suggested ? `Made ${project.name}. Hopper suggests ${plural(suggested, "note")}: add the ones that belong.` : `Made ${project.name}. No existing notes look close yet.`);
  } catch (e) { toast(e.message); }
  finally { $("np-go").disabled = false; $("np-go").textContent = "Create"; }
}

$("np-form").addEventListener("submit", (e) => { e.preventDefault(); createProject(); });

// New study (HOP-73): a name, the brief, and the questions one a line. It opens empty, ready for references.
function openNewStudy() {
  $("menu").hidden = true;
  for (const i of ["nst-name", "nst-brief", "nst-qs"]) $(i).value = "";
  $("nst-go").disabled = false; $("nst-go").textContent = "Create";
  $("new-study").hidden = false; $("nst-name").focus();
}
$("nst-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("nst-name").value.trim(), brief = $("nst-brief").value.trim(), questions = $("nst-qs").value.split("\n").map((x) => x.trim()).filter(Boolean);
  if (!name || !brief) { toast(name ? "Add a line on what the study is for" : "Give it a name"); return; }
  $("nst-go").disabled = true; $("nst-go").textContent = "Creating…";
  try {
    const { project } = await api({ action: "create_study", name, brief, questions });
    await loadProjects();
    state.tagOptions = null;
    closeOverlay("new-study");
    setView(null); pickProject(project.id);
    toast(`Made ${project.name}`);
  } catch (err) { toast(err.message); }
  finally { $("nst-go").disabled = false; $("nst-go").textContent = "Create"; }
});

// Special views replace the feed: "archived" or "bin" (null for the normal feed).
function setView(view) {
  state.archived = view === "archived";
  state.bin = view === "bin";
  state.books = view === "books";
  $("books").hidden = !state.books;
  $("home").classList.toggle("in-books", state.books);
  if (state.library && view !== "library") {
    library.leave();
    // What opens next is a step on from the Library, so Back returns to the shelf it was opened from.
    if (history.state?.library) history.pushState({ feed: true, from: "library" }, "", "/");
  }
  state.library = view === "library";
  $("library").hidden = !state.library;
  $("home").classList.toggle("in-library", state.library);
  if (view !== "stack") state.stack = null;
  $("view-banner").hidden = !view || state.library; // the Library is a place of its own, with the switch in its head
  const s = view === "stack" ? state.stack : null;
  $("view-title").replaceChildren(...[
    s ? coverFor(s, true) : null,
    s ? el("span", { class: "vt-stack" }, el("span", {}, s.title), el("span", { class: "vt-meta" }, [s.author, stackMeta(s)].filter(Boolean).join(" · ")))
      : (view === "archived" ? "Archived" : view === "bin" ? "Bin" : view === "books" ? "Books" : ""),
  ].filter(Boolean));
  $("view-empty").hidden = view !== "bin";
  $("pills").hidden = !!view; $("subpills").hidden = !!view || !state.project;
  showBoards(!!state.boards && !view);
}
function setArchived(on) { setView(on ? "archived" : null); }
function openView(view) { $("menu").hidden = true; state.project = null; state.kind = null; state.topic = null; clearSearch(); setView(view); resetFeed(); }
$("books-btn").addEventListener("click", () => openView("books"));
$("archived-btn").addEventListener("click", () => openView("archived"));
$("bin-btn").addEventListener("click", () => openView("bin"));
$("view-exit").addEventListener("click", () => { setView(null); renderPills(); resetFeed(); });
$("view-empty").addEventListener("click", async () => {
  if (!confirm("Erase everything in the Bin now? This can't be undone.")) return;
  try { const { erased } = await api({ action: "empty_bin", all: true }); toast(`Erased ${erased} note${erased === 1 ? "" : "s"}`); resetFeed(); }
  catch (e) { toast(e.message); }
});

// ---------- stacks (HOP-85) ----------
// The feed's Stacked view gathers notes that share a book into one card with a cover drawn from the book: its colour
// and pattern come from a hash of the stack's key, so a book always looks the same, and its title is set in Hopper's
// own type, never generated. Free view (the default) is today's feed; the choice is kept on this device.
const hashOf = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
// Covers carry the title without its subtitle ("Twilight of the Godlings", not "...: The Shadowy Beginnings...").
const coverTitle = (t) => String(t || "").split(/:\s|(?<=[?!])\s/)[0];
const stackMeta = (s) => s.notes > 1 ? `${s.notes} notes` : s.pages ? `${s.pages} page${s.pages === 1 ? "" : "s"}` : "1 note";
function coverFor(s, small = false) {
  const h = hashOf(s.key), t = coverTitle(s.title);
  return el("div", { class: `cover cl-${h % 8}${small ? " small" : ""}`, "aria-hidden": "true" },
    el("div", { class: `band pat-${(h >>> 8) % 6}` }),
    el("div", { class: "txt" }, el("div", { class: t.length > 20 ? "t long" : "t" }, t), s.author && !small ? el("div", { class: "a" }, s.author) : null));
}
function stackCard(s) {
  // A stack that is one note (a book's pages, saved together) opens that note; the gallery shows its pages.
  return el("div", { class: `card stack${s.notes > 1 ? "" : " one"}`, "data-stack": s.key, title: [s.title, s.author].filter(Boolean).join(" · "),
    onclick: (e) => s.note_id ? openNote(s.note_id, true, e.currentTarget) : openStack(s) },
    coverFor(s), el("p", { class: "stack-meta" }, stackMeta(s)));
}
function openStack(s) {
  state.stack = s; clearSearch();
  setView("stack"); resetFeed();
}
function setStacked(on) {
  // Switching the view from the boards opens All notes in that view.
  leaveHome(false);
  state.stacked = on;
  try { localStorage.setItem("hopper-stacked", on ? "1" : "0"); } catch { /* private mode: this visit only */ }
  renderPills(); resetFeed();
}
function stackSwitch(pick = (on) => { if (state.stacked !== on) setStacked(on); }) {
  return el("span", { class: "seg", role: "group", "aria-label": "Feed view" },
    ...[["Free", false], ["Stacked", true]].map(([label, on]) => el("button", { type: "button", class: state.stacked === on ? "on" : "",
      "aria-pressed": String(state.stacked === on), onclick: () => pick(on) }, label)));
}

// ---------- feed ----------
function card(n) {
  const c = cardOnly(n);
  // In a project's Unsorted inbox a card carries Hopper's guess at a section, and can be dragged onto one.
  if (sorting() && !n.locked) { const s = guessChip(n); if (s) c.append(s); dragToSection(c, n); }
  // In a project's Suggested list it carries Add and ✕.
  if (suggesting() && !n.locked && n.suggest_project) c.append(suggestChips(n, c));
  return c;
}
// A checklist on its card (HOP-97): the first items still to do, then how many more and how many are ticked.
function cardList(l) {
  const tail = [l.more ? `${l.more} more` : null, l.ticked ? `${l.ticked} ticked` : null].filter(Boolean).join(" · ");
  return el("div", { class: "c-list" },
    l.items.length ? el("ul", {}, l.items.map((t) => el("li", {}, el("span", { class: "c-box", "aria-hidden": "true" }), t))) : null,
    tail ? el("p", { class: "c-list-more" }, tail) : null);
}
function cardOnly(n) {
  // Cards in the Bin say when they'll be erased.
  const erase = n.erases_at ? el("div", { class: "c-erase" }, `Erased ${fmtDate(n.erases_at)}`) : null;
  if (n.locked) return el("div", { class: "card locked", "data-id": n.id, onclick: (e) => openNote(n.id, true, e.currentTarget) }, inlineIcon("lock", "Locked"), fmtDate(n.created_at), n.title ? el("div", {}, n.title) : null, erase);
  const projects = (n.projects || []).join(" · ");
  // Image cards lead with the picture and one line: the title, or else the note's first line.
  // HOP-36: display_title (from hopper-api) stands in for a missing or file-like title. Text cards with no title at
  // all stay as Keep shows them, led by their text; a file or site name as a title is replaced.
  const line = n.display_title || n.title || (n.excerpt || "").split("\n").find((s) => s.trim()) || "";
  const shownTitle = n.title ? (n.display_title || n.title) : null;
  const text = n.image
    ? (line ? el("div", { class: "c-text one" }, el("p", { class: "c-line" }, line)) : null)
    : n.list ? el("div", { class: "c-text" },
        shownTitle ? el("p", { class: "c-title" }, shownTitle) : null,
        cardList(n.list))
    : ((shownTitle || n.excerpt) ? el("div", { class: "c-text" },
        shownTitle ? el("p", { class: "c-title" }, shownTitle) : null,
        n.excerpt ? el("div", { class: "c-excerpt" }, n.excerpt) : null,
        n.image ? null : priceMark(n.price)) : null);
  // Type, site, projects and date live in the hover overlay (desktop only), to fit more on the board.
  // On image cards it covers just the picture, so the caption stays readable.
  const hover = el("div", { class: "hover" },
    (n.format || n.host) ? el("div", { class: "h-type" }, n.format ? el("span", { class: "badge" }, n.format) : null, n.host ? el("span", {}, n.host) : null) : null,
    projects ? el("b", {}, projects) : null,
    el("span", {}, fmtDate(n.created_at)));
  const media = n.image ? el("div", { class: "c-media" },
    el("img", { src: n.image, alt: "", onerror: (e) => { e.target.closest(".card")?.classList.remove("has-media"); e.target.parentNode.replaceWith(hover); } }),
    feedClip(n), mediaMark(n.media), priceMark(n.price), hover) : null;
  const c = el("div", { class: `card ${n.format || ""} ${colourClass(n.color)}${media ? " has-media" : ""}`, "data-id": n.id, onclick: (e) => openNote(n.id, true, e.currentTarget),
    onpointerdown: () => loadAhead(n.id) },
    n.pinned ? (() => { const s = icon("pinned"); s.classList.add("pin-mark"); return s; })() : null,
    media, text, media ? null : hover, erase, state.bin ? null : fileButton(n));
  if (!state.bin) holdToFile(c);
  // Hover lifts the card off a plate of its first project's ink, as the project boards do (Keith, 8 Dec 2026).
  const home = (n.projects || []).map(projectNamed).find(Boolean);
  if (home) c.style.setProperty("--pc", `var(--riso-${inkOf(home)})`);
  return c;
}

// ---------- clips in the feed ----------
// A card whose cover is a post's clip plays it, silent and looping, while at least half the card is on screen (Keith
// picked this, 4 Dec). The clip lies over its poster frame, which keeps the card's size, and nothing downloads until
// the card first comes into view. At most two play at once, the most visible first, and none while a note is open.
// Under reduced motion or the browser's data saver the poster stays, and the note view still plays the clip.
const FEED_CLIPS = 2;
const quietClips = () => matchMedia("(prefers-reduced-motion: reduce)").matches || !!navigator.connection?.saveData;
const clipShown = new Map(); // clip → share of it on screen
const clipWatch = new IntersectionObserver((es) => {
  for (const e of es) {
    if (e.intersectionRatio >= 0.5) clipShown.set(e.target, e.intersectionRatio);
    else { clipShown.delete(e.target); e.target.pause(); }
  }
  feedClips();
}, { threshold: [0, 0.5, 0.75, 1] });
function feedClip(n) {
  if (!n.video?.url || quietClips()) return null;
  const v = el("video", { class: "c-clip", poster: n.image, playsinline: true, preload: "none", "aria-hidden": "true", tabindex: "-1" });
  v.dataset.src = n.video.url;
  v.muted = true; v.loop = true;
  clipWatch.observe(v);
  return v;
}
function feedClips() {
  for (const v of clipShown.keys()) if (!v.isConnected) { clipShown.delete(v); clipWatch.unobserve(v); }
  const play = $("detail").hidden ? [...clipShown].sort((a, b) => b[1] - a[1]).slice(0, FEED_CLIPS).map(([v]) => v) : [];
  for (const v of clipShown.keys()) {
    if (!play.includes(v)) { v.pause(); continue; }
    if (!v.src) v.src = v.dataset.src;
    v.play().catch(() => {}); // a browser that refuses autoplay keeps the poster
  }
}

// HOP-44: one small icon in the corner of a card's picture saying what the note holds (video, audio, PDF, a set of
// pictures with its count, or a link). hopper-api picks the one by priority.
const MEDIA_LABEL = { video: "Video", audio: "Audio", pdf: "PDF", set: "Pictures", link: "Link" };
// HOP-47: a product page's price, as read when Hopper fetched the page ("from" when the page gives a range).
function priceText(p) {
  if (!p?.amount) return null;
  let t;
  try { t = p.currency ? new Intl.NumberFormat("en-GB", { style: "currency", currency: p.currency, maximumFractionDigits: p.amount % 1 ? 2 : 0 }).format(p.amount) : null; } catch (_) { t = null; }
  t = t ?? (p.amount % 1 ? p.amount.toFixed(2) : String(p.amount));
  return p.from ? `from ${t}` : t;
}
function priceMark(p) {
  const t = priceText(p);
  return t ? el("span", { class: "c-price", title: p.read_at ? `Price on ${fmtDate(p.read_at)}` : "Price" }, t) : null;
}

function mediaMark(m) {
  if (!m || !MEDIA_LABEL[m.kind]) return null;
  const label = m.kind === "set" ? `${m.count} pictures` : MEDIA_LABEL[m.kind];
  return el("span", { class: `c-kind k-${m.kind}`, title: label, "aria-label": label }, icon(`m-${m.kind}`), m.kind === "set" ? el("b", {}, String(m.count)) : null);
}

// ---------- flipped phone feed (trial) ----------
// Below 700px the board runs bottom-up, like a chat: the newest note sits by the bar (and its ＋ and search), older
// notes run upward, and the page opens scrolled to the bottom. CSS reverses the order; the code keeps the view
// still while things load above it, by holding the distance from the bottom of the page.
const flipped = () => matchMedia("(max-width: 699px)").matches;
const fromBottom = () => { const d = document.scrollingElement; return Math.max(0, d.scrollHeight - scrollY - d.clientHeight); };
function holdBottom(fn) {
  if (!flipped()) return fn();
  const d = document.scrollingElement, gap = fromBottom();
  const out = fn();
  window.scrollTo({ top: d.scrollHeight - d.clientHeight - gap, behavior: "instant" });
  return out;
}

// ---------- masonry ----------
// Each card goes into the shortest column once and never moves. (CSS columns re-flowed the whole board whenever a
// batch loaded or an image arrived, so cards jumped between columns while scrolling.) data-seq keeps the
// newest-first order, so a resize that changes the column count can lay the cards out again.
// Full width: as many ~230px columns as fit (2 at least, on phones).
// Columns at least about 320px wide (Keith, 7 Dec 2026: seven on his laptop was too many; MyMind shows about four,
// Pinterest and Keep six): five on a 1680px laptop, four at 1440, two on a phone.
const colCount = () => Math.max(2, Math.floor((document.documentElement.clientWidth - 16) / 320));
// The project boards use the same columns (8 Dec 2026, Keith: one grid for boards and notes).
const setCols = () => document.documentElement.style.setProperty("--cols", colCount());
setCols(); addEventListener("resize", setCols);
function layout(box, cards = []) {
  const n = colCount();
  box.dataset.cols = n; box.seq = 0; box.gen = (box.gen || 0) + 1;
  box.replaceChildren(...Array.from({ length: n }, () => el("div", { class: "col" })));
  place(box, cards);
}
// HOP-114 (Keith, 19 Dec 2026): on a phone a note with no picture spans both columns, like a line in Keep, with larger
// text; picture notes stay two-up. A wide card goes in where it falls in time, so a note just written sits by the bar.
// It needs the two columns level: when they aren't (by more than WIDE_LEVEL px), up to WIDE_PULL of the next picture
// notes in the batch move ahead of it into the shorter column, each only if it brings the columns closer to level,
// and a blank makes up what is left. The wide card sits
// in the first column at both columns' width, and a blank of its height holds its place in the second. The columns only
// stay level while nothing changes, so relevel() resizes the blanks when a card changes size (a picture that arrives
// late), and relay() lays the board out again when a card leaves or is redrawn. Otherwise wide cards slide over the
// picture notes beside them (27 Dec 2026, a project's Suggested list).
const WIDE_LEVEL = 48, WIDE_PULL = 3, WIDE_AHEAD = 8;
const wideBoard = (box) => flipped() && box.children.length === 2;
const wideCard = (c) => !c.classList.contains("has-media") && !c.classList.contains("locked");
const holdWatch = new ResizeObserver((es) => {
  for (const box of new Set(es.map((e) => e.target.closest(".feed")).filter(Boolean))) relevel(box);
});
// Makes both columns the same height at the foot of every wide card, without moving any card between columns.
function relevel(box) {
  if (box.children.length !== 2) return;
  const size = (x) => { const s = getComputedStyle(x); return [parseFloat(s.height) || 0, parseFloat(s.marginBottom) || 0]; };
  // The height of each run of cards between one wide card and the next, in each column.
  const runs = [...box.children].map((col) => {
    const out = []; let y = 0;
    for (const x of col.children) {
      if (x.classList.contains("wide-level")) continue;
      if (x.classList.contains("wide") || x.classList.contains("wide-hold")) { out.push(y); y = 0; } else { const [h, m] = size(x); y += h + m; }
    }
    return out;
  });
  const wides = [...box.children[0].children].filter((x) => x.classList.contains("wide")).map((c) => [c, size(c)[0]]);
  wides.forEach(([c, h], i) => {
    const top = Math.max(runs[0][i], runs[1][i]);
    c._levels.forEach((b, k) => { b.style.height = `${top - runs[k][i]}px`; });
    c._hold.style.height = `${h}px`;
  });
}
// Lays a phone board with wide cards out again, in the same order. Unlike layout() it leaves box.gen alone, so a batch
// still loading lands as usual.
function relay(box) {
  if (!wideBoard(box)) return;
  const cards = [...box.querySelectorAll(":scope > .col > .card")].sort((a, b) => a.dataset.seq - b.dataset.seq);
  if (!cards.some(wideCard) && !box.querySelector(".wide-hold")) return;
  holdBottom(() => {
    const cols = [...box.children], sk = cols.map((col) => [...col.querySelectorAll(":scope > .skel")]);
    cols.forEach((col) => col.replaceChildren());
    box.seq = 0;
    place(box, cards);
    cols.forEach((col, i) => col.append(...sk[i]));
  });
}
// Takes a card off its board.
function dropCard(c) {
  const box = c?.closest(".feed");
  c?.remove();
  if (box) relay(box);
}
function place(box, cards) {
  if (!box.children.length) layout(box);
  const cols = [...box.children];
  const h = cols.map((c) => c.offsetHeight);
  const gap = parseFloat(getComputedStyle(box).columnGap) || 12; // cards sit a gutter apart, as the columns do
  const wide = wideBoard(box);
  const blank = (col, px, cls) => { const b = el("div", { class: cls, "aria-hidden": "true" }); b.style.height = `${px}px`; col.append(b); return b; };
  const narrow = (c) => {
    const i = h.indexOf(Math.min(...h));
    cols[i].append(c);
    // sizeImages has usually reserved each image's space already; one it couldn't size counts as square.
    const img = c.querySelector(".c-media img");
    h[i] += c.offsetHeight + (img && !img.style.aspectRatio && !img.complete ? c.offsetWidth : 0) + gap;
  };
  const queue = [...cards];
  queue.forEach((c) => { c.classList.remove("wide"); c.dataset.seq = box.seq++; if (wide) holdWatch.observe(c); });
  while (queue.length) {
    const c = queue.shift();
    if (!(wide && wideCard(c))) { narrow(c); continue; }
    // Even the columns out with the next few picture notes, then level what is left with a blank.
    // A picture moves ahead only if it leaves the columns closer to level than they were.
    for (let k = 0; k < WIDE_PULL && Math.max(...h) - Math.min(...h) > WIDE_LEVEL; k++) {
      const j = queue.slice(0, WIDE_AHEAD).findIndex((x) => !wideCard(x));
      if (j < 0) break;
      const before = [...h], diff = Math.max(...h) - Math.min(...h), x = queue[j];
      narrow(x);
      if (Math.max(...h) - Math.min(...h) >= diff) { x.remove(); h.splice(0, h.length, ...before); break; }
      queue.splice(j, 1);
    }
    const top = Math.max(...h);
    c._levels = h.map((y, i) => blank(cols[i], top - y, "wide-level"));
    c.classList.add("wide");
    cols[0].append(c);
    c._hold = blank(cols[1], c.offsetHeight, "wide-hold");
    h[0] = h[1] = top + c.offsetHeight + gap;
  }
}
// Wait briefly for each image's size (its header arrives long before the image) and reserve the space with
// aspect-ratio, so every card's real height is known when it is placed and the columns stay even.
function sizeImages(cards, wait = 1500) {
  const imgs = cards.map((c) => c.querySelector(".c-media img")).filter(Boolean);
  return Promise.all(imgs.map((img) => new Promise((done) => {
    const t0 = performance.now();
    (function poll() {
      if (img.naturalWidth) { img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; return done(); }
      if (img.complete || performance.now() - t0 > wait) return done();
      setTimeout(poll, 40);
    })();
  })));
}
// Places a batch once its images are sized. Returns false if the board was reset meanwhile (new filter or
// search), so a stale batch never lands in the new board.
async function placeSized(box, cards, gen = box.gen) {
  await sizeImages(cards);
  if (box.gen !== gen) return false;
  place(box, cards);
  return true;
}
const hasCards = (box) => !!box.querySelector(".card");
let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.boards) renderBoards(); // a phone's boards run bottom-up
    for (const box of [$("pinned"), $("feed")]) {
      if (Number(box.dataset.cols) === colCount()) continue;
      const cards = [...box.querySelectorAll(":scope > .col > .card")].sort((a, b) => a.dataset.seq - b.dataset.seq);
      holdBottom(() => layout(box, cards));
    }
  }, 150);
});

async function loadPinned() {
  const wrap = $("pinned-wrap");
  if (state.q || state.archived || state.bin || state.stack || state.boards || state.kind || state.books || state.library) { wrap.hidden = true; return; }
  try {
    const { notes } = await api({ action: "feed", pinned: true, project_id: state.project, topic: state.topic, limit: 40 });
    const cards = notes.map(card);
    await sizeImages(cards);
    holdBottom(() => { wrap.hidden = notes.length === 0; layout($("pinned"), cards); });
  } catch { wrap.hidden = true; }
}

// ---------- skeleton cards ----------
// While a batch loads, each column ends in grey cards the shape of real ones (three each on an empty board, one each
// below cards already there). They go when the batch is placed, and the new cards fade in where they were.
const SKEL_HEIGHTS = [180, 120, 240, 150, 210, 110, 260, 140];
function skeleton(i) {
  return el("div", { class: "skel", "aria-hidden": "true" },
    i % 3 === 2 ? null : el("div", { class: "sk-media", style: `height: ${SKEL_HEIGHTS[i % SKEL_HEIGHTS.length]}px` }),
    el("div", { class: "sk-line" }), el("div", { class: "sk-line short" }));
}
function showSkeletons(box) {
  if (!box.children.length) layout(box);
  const each = hasCards(box) ? 1 : 3, out = [];
  [...box.children].forEach((col, c) => { for (let k = 0; k < each; k++) { const s = skeleton(c + k * box.children.length); col.append(s); out.push(s); } });
  box.setAttribute("aria-busy", "true");
  return out;
}
function clearSkeletons(box, sk) {
  sk.forEach((s) => s.remove()); box.removeAttribute("aria-busy");
}

function resetFeed() {
  if (state.q || state.archived || state.bin || state.stack || state.books || state.library) { state.boards = false; state.kind = null; }
  if (state.library && state.q) setView(null); // a search typed in the header shows its notes
  showBoards(!!state.boards);
  renderBar();
  renderSortHead();
  if (studyOn()) {
    $("feed").gen = ($("feed").gen || 0) + 1; layout($("feed")); $("status").textContent = ""; $("pinned-wrap").hidden = true; showEmpty(null);
    study.show(state.project); window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  study.hide();
  if (state.books || state.library) {
    $("feed").gen = ($("feed").gen || 0) + 1; layout($("feed")); $("status").textContent = ""; $("pinned-wrap").hidden = true; showEmpty(null);
    if (state.books) { window.scrollTo({ top: 0, behavior: "instant" }); loadBooks(); }
    return;
  }
  if (state.boards) { window.scrollTo({ top: flipped() ? document.scrollingElement.scrollHeight : 0, behavior: "instant" }); return; }
  state.oldest = null; state.binOffset = 0; state.searchNext = 0; state.done = false; layout($("feed")); $("status").textContent = ""; showEmpty(null);
  // On the flipped phone feed the newest notes are at the bottom, so a fresh board starts there.
  window.scrollTo({ top: flipped() ? document.scrollingElement.scrollHeight : 0, behavior: "instant" });
  loadPinned();
  loadMore();
}

// What an empty feed says: the Archive, a project's Suggested list, or a project with nothing in it yet. An empty
// Unsorted inbox has its own All sorted (#sort-empty).
function feedEmpty(inbox, sug) {
  const back = ["Back to notes", () => $("view-exit").click()];
  if (state.archived) return emptyState({ icon: "archive", title: "Nothing archived", text: "Archived notes rest here, out of the feed.", action: back });
  if (sug) return emptyState({ title: "No suggestions waiting", text: "Hopper suggests notes for this project as you save them.",
    action: ["Back to the project", () => { state.sortView = "all"; resetFeed(); }] });
  const p = projectById(state.project);
  if (inProjectHome() && !inbox && p && !p.notes) return emptyState({ icon: iconOf(p), ink: inkOf(p), title: "Nothing here yet",
    text: `Save into ${p.name} with +, or ask Claude to file notes here.` });
  return null;
}
async function loadMore() {
  if (state.loading || state.done || state.boards || state.books || state.library) return;
  state.loading = true;
  const gen = $("feed").gen; // a reset while this batch loads makes it stale
  const feed = $("feed"), sk = holdBottom(() => showSkeletons(feed)), fresh = !hasCards(feed);
  // Placing a batch: the skeletons go first, so the columns measure true; cards replacing a whole empty board fade in.
  const placeSized = async (box, cards, g) => {
    await sizeImages(cards);
    if (box.gen !== g) return false;
    if (fresh) cards.forEach((c) => { c.classList.add("arrive"); c.addEventListener("animationend", () => c.classList.remove("arrive"), { once: true }); });
    holdBottom(() => { clearSkeletons(box, sk); place(box, cards); });
    return true;
  };
  try {
    if (state.bin) {
      // The Bin loads in pages as you scroll, like the feed.
      const { notes, bin_days, total } = await api({ action: "bin", offset: state.binOffset, limit: 60 });
      if (await placeSized($("feed"), notes.map(card), gen)) {
        state.binOffset += notes.length;
        if (notes.length < 60) state.done = true;
        $("view-empty").hidden = !total; // nothing to empty
        if (!total) showEmpty(emptyState({ icon: "trash", title: "The Bin is empty", text: `Deleted notes wait here for ${bin_days} days, then they're erased.`, action: ["Back to notes", () => $("view-exit").click()] }));
        $("status").textContent = !total ? ""
          : `${total} note${total === 1 ? "" : "s"} in the Bin. Notes are erased ${bin_days} days after you delete them.`;
      }
    } else if (state.stack) {
      const { notes } = await api({ action: "stack", key: state.stack.key });
      if (await placeSized($("feed"), notes.map(card), gen)) state.done = true;
    } else if (state.q) {
      // Step-by-step search (HOP-92): the chips so far, and what's still being typed.
      // A filter can leave hundreds of notes, so its results load in pages as you scroll (HOP-65).
      const paged = state.chips.some(isFilterChip), from = paged ? state.searchNext || 0 : 0;
      const { notes, board = null, colour = null, chips = null, narrow = [], total = notes?.length ?? 0, next = null } = await api({ action: "search", q: state.typed, chips: state.chips, device: device(),
        ...(paged ? { limit: 60, offset: from } : {}) });
      if (from) {
        if (await placeSized($("feed"), notes.map(card), gen)) { state.searchNext = next; state.done = !next; }
      } else {
      if ($("feed").gen === gen && chips) { state.chips = chips; state.narrow = narrow; syncQ(); }
      if (await placeSized($("feed"), notes.map(card), gen)) {
        // A search that names a smart board ("app screenshots") brings the whole board first, and says so.
        const open = board && state.kinds.some((k) => k.key === board.key)
          ? el("button", { type: "button", class: "linkish", onclick: () => pickKind(board.key) }, `Open ${board.name}`) : null;
        // A search that names a colour ("navy", "teal and orange posters") brings the pictures in it first (10 Dec 2026).
        const dots = colour ? colour.swatches.map((hex) => el("span", { class: "colour-dot", style: `background:${hex}`, "aria-hidden": "true" })) : [];
        // One kind or colour chip reads as the board or the colour; more steps read as the steps.
        const one = state.chips.length === 1 && (state.chips[0].t === "kind" || state.chips[0].t === "colour") ? state.chips[0].t : null;
        const stepped = state.chips.length > 0 && !one;
        if (!notes.length) showEmpty(emptyState({ icon: "magnifying-glass", small: true, title: `Nothing close to “${state.q}”`,
          text: stepped ? "Take a step away: tap × on a chip to widen the search." : "Search goes by meaning: try fewer or plainer words." }));
        holdBottom(() => $("status").replaceChildren(...[...(notes.length && !stepped ? dots : []), !notes.length ? null
          : stepped ? `${plural(total, "note")} for ${chipWords()}`
          : one === "kind" && board ? `${plural(total, "note")} in ${board.name}. `
          : one === "colour" && colour ? `${plural(colour.notes, "note")} with ${colour.name} in their pictures, most ${colour.name} first.`
          : colour ? colourStatus(colour)
          : board && !board.narrowed ? `All ${plural(board.notes, "note")} in ${board.name} first, then other close matches. `
          : board ? `Closest matches for “${state.q}”, ${board.name} first among equals. ` : `Closest matches for “${state.q}”`,
          notes.length && !colour ? open : null].filter(Boolean)));
        state.searchNext = next; state.done = !next;
      }
      }
    } else {
      const stacked = state.stacked && !state.archived && !state.kind;
      const inbox = sorting(), sug = suggesting();
      const { notes, stacks = [], unsorted, suggested } = await api({ action: "feed", project_id: state.project, kind: state.kind, topic: state.topic, before: state.oldest, archived: state.archived, pinned: state.archived ? undefined : false, stacked: stacked && !inbox && !sug, unsorted: inbox || undefined, suggested: sug || undefined, limit: 40 });
      if (inbox && unsorted != null && $("feed").gen === gen) { state.unsorted = unsorted; renderSortHead(); }
      if (sug && suggested != null && $("feed").gen === gen) { const p = projectById(state.project); if (p) p.suggested = suggested; renderSortHead(); }
      // Stacks take the place of their newest note, by date among the cards.
      // Notes written with no signal show at the top of every note, marked as waiting, until they're saved (HOP-116).
      const home = !state.oldest && !state.project && !state.kind && !state.topic && !state.archived && !inbox && !sug;
      const waiting = home ? Object.values(readDrafts()).filter((d) => d?.waiting && d.id !== state.capDraft) : [];
      const items = [...notes.map((n) => ({ at: n.created_at, make: () => card(n) })), ...stacks.map((s) => ({ at: s.newest, make: () => stackCard(s) })),
        ...waiting.map((d) => ({ at: new Date(d.at || Date.now()).toISOString(), make: () => waitingCard(d) }))]
        .sort((a, b) => new Date(b.at) - new Date(a.at)).map((x) => x.make());
      if (await placeSized($("feed"), items, gen)) {
        if (notes.length) state.oldest = notes[notes.length - 1].created_at;
        if (notes.length < 40) state.done = true;
        if (state.done && !hasCards($("feed"))) showEmpty(feedEmpty(inbox, sug));
      }
    }
  } catch (e) { if ($("feed").gen === gen) { $("status").textContent = e.message; state.done = true; } }
  holdBottom(() => clearSkeletons(feed, sk));
  state.loading = false;
  // The observer only fires when "more" crosses into range. If a batch didn't push it back out (a tall screen,
  // short cards), nothing would fire again, so look again: observing afresh reports the current state.
  if (!state.done) { moreObserver.unobserve($("more")); moreObserver.observe($("more")); }
}

// What a colour search found, in words: how many notes have pictures in the colour, and how they're ordered.
function colourStatus(c) {
  const where = c.board ? ` in ${c.board}` : "";
  if (!c.notes) return `No pictures${where} in ${c.name}, so these are the closest matches.`;
  return `${plural(c.notes, "note")}${where} with ${c.name} in their pictures, ${c.order === "share" ? `most ${c.name} first` : "closest to your other words first"}, then other close matches.`;
}
// Search for a colour from a swatch (10 Dec 2026): the note closes and the search runs across every note.
async function searchColour(hex) {
  if (state.note) { if (history.state?.note) history.back(); else { await closeDetail(); history.replaceState({}, "", "/"); } }
  setView(null);
  state.project = null; state.topic = null; state.topics = []; renderPills(); $("subpills").hidden = true;
  clearTimeout(searchTimer); startSearch(hex); resetFeed();
}

const moreObserver = new IntersectionObserver((es) => { if (es[0].isIntersecting) loadMore(); }, { rootMargin: "800px" });
moreObserver.observe($("more"));

let searchTimer;
$("q").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.typed = $("q").value.trim(); state.narrow = []; syncQ(); resetFeed(); }, 450);
});
// Enter makes a chip of what's typed, and the next words narrow it (HOP-92). With nothing typed, it closes the keyboard.
$("search-form").addEventListener("submit", (e) => {
  e.preventDefault(); clearTimeout(searchTimer);
  state.typed = $("q").value.trim();
  if (state.typed) addChip(null); else $("q").blur();
});
// Backspace in an empty field takes the last chip off, as in a list of recipients.
$("q").addEventListener("keydown", (e) => {
  if (e.key === "Backspace" && !$("q").value && state.chips.length) { e.preventDefault(); dropChip(state.chips.length - 1); }
});

// ---------- Narrowing a search step by step (HOP-92, 16 Dec 2026; Keith picked "Tap to narrow") ----------
// A search is a row of chips plus what's being typed. Hopper reads each chip (a time, a kind of note, a colour, a
// project, "-word" to leave out, or words searched by meaning) and offers the next steps from the results, each with
// how many notes it keeps, after Pinterest's guided search. state.q stays the whole search in words, so everything
// that asks "is a search on?" still does.
function chipText(c) { return c.raw ?? (c.t === "not" ? `not ${c.label}` : c.label); }
function chipWords() { return state.chips.map(chipText).join(" · "); }
function syncQ() {
  state.q = [...state.chips.map((c) => c.raw ?? (c.t === "not" ? `-${c.label}` : c.label)), state.typed].filter(Boolean).join(" ");
  renderChips();
}
function clearSearch() { state.chips = []; state.typed = ""; state.narrow = []; $("q").value = ""; syncQ(); }
function startSearch(v) { state.chips = []; state.typed = v; state.narrow = []; $("q").value = v; syncQ(); }
// One more step: what's typed becomes a chip first, then the chip tapped (or none, for Enter).
function addChip(c) {
  clearTimeout(searchTimer);
  const typed = $("q").value.trim() || state.typed;
  if (typed) state.chips.push({ raw: typed });
  if (c) state.chips.push(c);
  state.typed = ""; $("q").value = ""; state.narrow = [];
  syncQ(); resetFeed();
}
function dropChip(i) {
  state.chips.splice(i, 1); state.narrow = [];
  syncQ();
  if (state.q) resetFeed(); else { renderBar(); resetFeed(); }
}
// ---------- Filter notes (HOP-65, 22 Dec 2026; Keith wanted all three) ----------
// By the site a link is from, how the note arrived, and what it holds. The sheet offers each with its count among the
// notes on screen's project, board or search; one of each can be picked, and each pick becomes a chip on the search.
const FILTERS = [["site", "Site"], ["route", "How it arrived"], ["holds", "What it holds"]];
const isFilterChip = (c) => FILTERS.some(([t]) => t === c.t);
const HOLDS_ICON = { video: "m-video", audio: "m-audio", pdf: "m-pdf", set: "m-set", link: "m-link", picture: "image", note: "edit" };
const flt = { base: [], picks: [], had: "", data: null, find: "", turn: 0 };
const pickKey = () => flt.picks.map((c) => `${c.t}:${c.v}`).sort().join();
function openFilter() {
  const typed = $("q").value.trim() || state.typed;
  const p = !state.q && !state.boards && projectById(state.project), k = !state.q && state.kind && state.kinds.find((x) => x.key === state.kind);
  flt.base = [...state.chips.filter((c) => !isFilterChip(c)), typed ? { raw: typed } : null,
    p ? { t: "project", v: p.id, label: p.name } : null, k ? { t: "kind", v: k.key, label: k.name } : null].filter(Boolean);
  flt.picks = state.chips.filter(isFilterChip); flt.had = pickKey(); flt.data = null; flt.find = "";
  $("fl-head").textContent = flt.base.length ? `Filter ${flt.base.map(chipText).join(" · ")}` : "Filter all notes";
  $("fl-groups").replaceChildren(el("p", { class: "muted" }, "Counting…"));
  $("fl-go").textContent = "Show notes"; $("fl-go").disabled = true; $("fl-clear").hidden = !flt.picks.length;
  $("filter-sheet").hidden = false;
  countFilter();
}
async function countFilter() {
  const turn = ++flt.turn;
  try {
    const r = await api({ action: "filters", chips: [...flt.base, ...flt.picks] });
    if (turn !== flt.turn) return;
    flt.data = r; renderFilter();
  } catch (e) { if (turn === flt.turn) $("fl-groups").replaceChildren(el("p", { class: "muted" }, `Couldn't count the notes: ${e.message}`)); }
}
function pickFilter(c) {
  const on = flt.picks.some((x) => x.t === c.t && x.v === c.v);
  flt.picks = [...flt.picks.filter((x) => x.t !== c.t), ...(on ? [] : [{ t: c.t, v: c.v, label: c.label }])];
  $("fl-go").disabled = true;
  renderFilter(); countFilter();
}
const SITES_SHOWN = 8;
function filterChips(t) {
  const all = flt.data[t] || [], f = flt.find.toLowerCase(), picked = flt.picks.find((c) => c.t === t);
  let show = all;
  if (t === "site") {
    show = f ? all.filter((c) => c.label.toLowerCase().includes(f)).slice(0, 20) : all.slice(0, SITES_SHOWN);
    const mine = picked && all.find((c) => c.v === picked.v);
    if (mine && !show.includes(mine)) show = [mine, ...show];
  }
  return show.length ? show.map((c) => el("button", { type: "button", class: `qchip sugg ${c.t}`, "aria-pressed": String(picked?.v === c.v), onclick: () => pickFilter(c) },
    ...[chipMark(c), el("span", {}, c.label), el("span", { class: "qc-n" }, c.count.toLocaleString("en-GB"))].filter(Boolean)))
    : [el("p", { class: "muted" }, f && t === "site" ? "No site matches that." : "Nothing here to filter by.")];
}
function renderFilter() {
  const total = flt.data.total, sites = flt.data.site || [];
  const find = sites.length > SITES_SHOWN ? el("input", { type: "search", class: "quiet-input", id: "fl-find", placeholder: `Find one of ${sites.length} sites…`, autocomplete: "off", "aria-label": "Find a site" }) : null;
  const groups = FILTERS.map(([t, label]) => el("section", { class: "fl-group", "data-group": t }, el("h3", {}, label), t === "site" ? find : null, el("div", { class: "fl-chips" }, ...filterChips(t))));
  const typing = document.activeElement?.id === "fl-find";
  $("fl-groups").replaceChildren(...groups);
  if (find) {
    find.value = flt.find;
    find.addEventListener("input", () => { flt.find = find.value.trim(); find.parentElement.querySelector(".fl-chips").replaceChildren(...filterChips("site")); });
    if (typing) find.focus();
  }
  $("fl-go").textContent = total ? `Show ${plural(total, "note")}` : "No notes match"; $("fl-go").disabled = !total;
  $("fl-clear").hidden = !flt.picks.length;
}
$("filter-btn").addEventListener("click", openFilter);
$("fl-clear").addEventListener("click", () => { flt.picks = []; $("fl-go").disabled = true; renderFilter(); countFilter(); });
$("fl-form").addEventListener("submit", (e) => {
  e.preventDefault(); closeOverlay("filter-sheet");
  if (pickKey() === flt.had) return; // nothing changed: stay where you were
  const chips = [...flt.base, ...flt.picks];
  setView(null); state.project = null; state.kind = null; state.topic = null; state.topics = []; renderPills(); $("subpills").hidden = true;
  clearTimeout(searchTimer);
  startSearch(""); state.chips = chips; syncQ(); resetFeed();
});
$("filter-sheet").addEventListener("click", (e) => { if (e.target.id === "filter-sheet") closeOverlay("filter-sheet"); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("filter-sheet").hidden) { e.preventDefault(); closeOverlay("filter-sheet"); } });

// A chip's mark: a colour's swatch, a project's ink, a clock for a time, a folder for a kind.
function chipMark(c) {
  if (c.t === "colour") return el("span", { class: "colour-dot", style: `background:${c.hex}`, "aria-hidden": "true" });
  if (c.t === "project") { const p = projectById(c.v); return p ? projIcon(p) : icon("folder"); }
  if (c.t === "time") return icon("clock");
  if (c.t === "kind") return icon("folder");
  if (c.t === "site") return icon("m-link");
  if (c.t === "holds") return icon(HOLDS_ICON[c.v]);
  return null;
}
function chipEl(c, i) {
  return el("button", { type: "button", class: `qchip ${c.t ?? "word"}`, "aria-label": `Remove ${chipText(c)}`, onclick: () => dropChip(i) },
    ...[chipMark(c), el("span", {}, chipText(c)), icon("close")].filter(Boolean));
}
function suggestEl(c) {
  return el("button", { type: "button", class: `qchip sugg ${c.t}`, onclick: () => addChip(c) },
    ...[chipMark(c), el("span", {}, chipText(c)), el("span", { class: "qc-n" }, String(c.count))].filter(Boolean));
}
function renderChips() {
  $("q-chips").replaceChildren(...state.chips.map(chipEl));
  $("search-form").classList.toggle("has-chips", state.chips.length > 0);
  $("q").placeholder = state.chips.length ? "Narrow it…" : "Search by meaning…";
  renderNarrow();
}
// The next steps: under the header on a computer; above the bar on a phone, after the chips so far (the bar's field
// lives in the sheet, so the chips show here to be taken off).
function renderNarrow() {
  const sugg = state.q ? state.narrow.map(suggestEl) : [];
  $("narrow").replaceChildren(...(sugg.length ? [el("span", { class: "qn-lab" }, "Narrow"), ...sugg] : []));
  $("narrow").hidden = !sugg.length;
  const row = $("lb-narrow");
  const filter = state.q ? el("button", { type: "button", class: "qchip filter", onclick: openFilter }, icon("filter"), el("span", {}, "Filter")) : null;
  row.replaceChildren(...state.chips.map(chipEl), ...(filter ? [filter] : []), ...(state.q ? state.narrow.map(suggestEl) : [])); // its own copies: a node lives in one place
  row.hidden = !state.q;
  row.scrollLeft = 0;
}

// Header hides as you scroll down and comes back as you scroll up. On the flipped phone feed the past is upward, so
// the bar hides as you scroll up into older notes and comes back as you head down towards the newest.
let lastY = 0;
addEventListener("scroll", () => {
  const y = scrollY;
  $("top").classList.toggle("hide", y > lastY && y > 120);
  // A study reads from the top down, so there the bar goes the ordinary way.
  const hide = flipped() && !studyOn() ? y < lastY && fromBottom() > 120 : y > lastY && y > 120;
  $("lbar").classList.toggle("hide", hide); $("wm-phone").classList.toggle("hide", hide);
  lastY = y;
}, { passive: true });

// Replace or remove a card in the lists after an edit, without reloading.
function refreshCard(id, next) {
  for (const old of document.querySelectorAll(`.card[data-id="${id}"]`)) {
    if (!next) { dropCard(old); continue; }
    const fresh = card(next);
    if (old.dataset.seq) fresh.dataset.seq = old.dataset.seq;
    old.replaceWith(fresh);
    const box = fresh.closest(".feed");
    if (box) relay(box);
  }
}

// ---------- checklists (HOP-97, 10 Dec 2026) ----------
// A checklist as Keep has it: a box to tick on each item, Enter for the next item, Backspace on an empty one to take it
// away. Ticked items sink into a "ticked" group below, struck through, and keep their place in the list, so unticking
// one puts it back where it was. onChange gets the list without empty items, each time it changes.
function checklistEditor(start, onChange, { readOnly = false } = {}) {
  const items = (Array.isArray(start) ? start : []).map((i) => ({ text: String(i?.text ?? ""), checked: !!i?.checked }));
  if (!items.length && !readOnly) items.push({ text: "", checked: false });
  const box = el("div", { class: "checklist" });
  let showTicked = true;
  const changed = () => onChange(items.filter((i) => i.text.trim()).map((i) => ({ text: i.text, checked: i.checked })));
  // Focus moves in the same turn as the redraw, so a fast typist's next key lands in the new item.
  const focusAt = (idx, caret = "end") => {
    const t = box.querySelector(`.cl-item[data-i="${idx}"] .cl-text`);
    if (!t) return;
    t.focus({ preventScroll: false });
    const at = caret === "end" ? t.value.length : caret;
    t.setSelectionRange(at, at);
  };
  const row = (item, idx) => {
    const tick = el("input", { type: "checkbox", class: "cl-tick", "aria-label": item.checked ? "Untick" : "Tick", disabled: readOnly });
    tick.checked = item.checked;
    tick.addEventListener("change", () => { item.checked = tick.checked; render(); changed(); });
    const text = el("textarea", { class: "cl-text", rows: 1, placeholder: "List item", "aria-label": "List item" });
    text.value = item.text; text.readOnly = readOnly;
    text.addEventListener("input", () => {
      // A pasted run of lines becomes one item per line.
      if (text.value.includes("\n")) {
        const [first, ...rest] = text.value.split(/\r?\n/);
        item.text = first;
        items.splice(idx + 1, 0, ...rest.map((t) => ({ text: t, checked: false })));
        render(); changed(); focusAt(idx + rest.length); return;
      }
      item.text = text.value; autosize(text); changed();
    });
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        // Enter on an empty last item ends the list, as in Keep: nothing more is added.
        if (!item.text.trim() && idx === items.length - 1 && items.length > 1) { text.blur(); return; }
        const at = text.selectionStart ?? item.text.length;
        const after = item.text.slice(at); item.text = item.text.slice(0, at);
        items.splice(idx + 1, 0, { text: after, checked: false });
        render(); changed(); focusAt(idx + 1, 0);
      } else if (e.key === "Backspace" && text.selectionStart === 0 && text.selectionEnd === 0 && items.length > 1) {
        // At the start of an item: join it to the item before it (or drop it when it has no words).
        e.preventDefault();
        const prev = idx - 1;
        if (prev < 0) { if (!item.text) { items.splice(idx, 1); render(); changed(); focusAt(0); } return; }
        const join = items[prev].text.length;
        items[prev].text += item.text; items.splice(idx, 1);
        render(); changed(); focusAt(prev, join);
      }
    });
    const drop = readOnly ? null : el("button", { type: "button", class: "cl-drop", "aria-label": "Remove item",
      onclick: () => { items.splice(idx, 1); if (!items.length) items.push({ text: "", checked: false }); render(); changed(); } }, icon("close"));
    return el("li", { class: `cl-item${item.checked ? " ticked" : ""}`, "data-i": idx }, tick, text, drop);
  };
  function render() {
    const open = [], done = [];
    items.forEach((item, idx) => (item.checked ? done : open).push(row(item, idx)));
    const add = readOnly ? null : el("button", { type: "button", class: "cl-add",
      onclick: () => { items.push({ text: "", checked: false }); render(); focusAt(items.length - 1); } }, inlineIcon("plus"), "List item");
    const toggle = done.length ? el("button", { type: "button", class: "cl-done-head", "aria-expanded": String(showTicked),
      onclick: () => { showTicked = !showTicked; render(); } }, `${done.length} ticked ${done.length === 1 ? "item" : "items"}`) : null;
    box.replaceChildren(...[
      el("ul", { class: "cl-list" }, open),
      add,
      toggle,
      done.length && showTicked ? el("ul", { class: "cl-list cl-ticked" }, done) : null,
    ].filter(Boolean));
    requestAnimationFrame(() => box.querySelectorAll(".cl-text").forEach(autosize));
  }
  render();
  return box;
}
// Words of a note as checklist items: one item per line, with any bullet or box at its start taken off.
function linesToItems(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·]|\[[ xX]?\]|[☐☑✓✔])\s*/, "").trimEnd())
    .filter((l) => l.trim()).map((l) => ({ text: l, checked: false }));
}

// ---------- note editor (with its own address) ----------
let saveTimer = null, pending = {};
function queueSave(fields) {
  Object.assign(pending, fields);
  $("d-meta").textContent = "Saving…";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 700);
}
async function flushSave() {
  clearTimeout(saveTimer);
  const n = state.note;
  if (!n || !Object.keys(pending).length) return;
  // Edits kept on the phone from an earlier try go first, so the newest words win.
  const fields = { ...(readEdits()[n.id] || {}), ...pending }; pending = {};
  try {
    const { note } = await api({ action: "update", id: n.id, ...fields });
    Object.assign(n, fields);
    dropEdits(n.id); patchKept(n.id, fields);
    $("d-meta").textContent = `Edited ${fmtTime(note.edited_at)}`;
    refreshCard(n.id, cardFromNote(n));
  } catch (e) {
    Object.assign(pending, fields);
    if (noSignal(e)) {
      // Kept on the phone, so closing the note loses nothing; they're sent when the signal comes back.
      keepEdits(n.id, fields); watchOutbox();
      $("d-meta").textContent = "No signal: kept on your phone";
    } else { $("d-meta").textContent = "Not saved"; toast(e.message); }
  }
}
// Edits to saved notes that couldn't be sent, by note id (localStorage "hopper-edits").
const EDITS = "hopper-edits";
const readEdits = () => { try { return JSON.parse(localStorage.getItem(EDITS) || "{}") || {}; } catch { return {}; } };
const writeEdits = (all) => { try { if (Object.keys(all).length) localStorage.setItem(EDITS, JSON.stringify(all)); else localStorage.removeItem(EDITS); } catch {} };
function keepEdits(id, fields) { const all = readEdits(); all[id] = { ...(all[id] || {}), ...fields }; writeEdits(all); }
function dropEdits(id) { const all = readEdits(); if (all[id]) { delete all[id]; writeEdits(all); } }
function cardFromNote(n) {
  const host = n.links?.[0]?.url ? n.links[0].url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] : null;
  // The display title holds only while the title is as it was when the note opened.
  const display_title = (n.title || "") === (n.title0 ?? "") ? n.display_title ?? null : null;
  return { id: n.id, locked: false, title: n.title, display_title, excerpt: (n.body || n.summary || "").slice(0, 220), format: n.format, created_at: n.created_at,
    image: n.images?.[0]?.url ?? n.links?.[0]?.thumbnail_url ?? null, video: n.images?.[0]?.video ?? null, host, projects: (n.tags || []).filter((t) => t.kind === "project").map((t) => t.name), pinned: n.pinned, color: n.color,
    list: listPeek(n.list_items) };
}
// The first items a checklist's card shows (hopper-api sends the same for the board).
function listPeek(items) {
  if (!Array.isArray(items) || !items.length) return undefined;
  const todo = items.filter((i) => !i.checked);
  return { items: todo.slice(0, 8).map((i) => i.text), more: Math.max(0, todo.length - 8), ticked: items.length - todo.length };
}

function setEditorChrome(n) {
  const sheet = $("d-sheet");
  sheet.className = `sheet tall detail ${colourClass(n?.color)}`;
  // Binned notes are read-only until restored: the Bin banner holds their only actions.
  const locked = !n || n.locked || !!n.deleted_at;
  for (const id of ["d-pin", "d-archive", "d-colour-btn", "d-format"]) $(id).hidden = locked;
  // A locked note keeps the ⋯ menu so it can go to the Bin without being unlocked; its link stays hidden.
  for (const id of ["d-more", "d-more2"]) $(id).hidden = !n || !!n.deleted_at;
  $("d-open-link").hidden = !!n?.locked;
  $("d-capture").hidden = true; $("d-undo-claude").hidden = true;
  $("d-lock").hidden = !n || !!n.deleted_at || (n.locked && !(n.can_unlock ?? n.user_locked));
  if (!n) return;
  $("d-pin").replaceChildren(icon(n.pinned ? "pinned" : "pin"));
  $("d-pin").classList.toggle("on", !!n.pinned);
  $("d-pin").setAttribute("aria-label", n.pinned ? "Unpin" : "Pin");
  $("d-archive").replaceChildren(icon(n.archived ? "unarchive" : "archive"));
  $("d-archive").setAttribute("aria-label", n.archived ? "Unarchive" : "Archive");
  $("d-lock").setAttribute("aria-label", n.locked ? "Unlock" : "Lock");
  $("d-lock").classList.toggle("on", !!n.locked);
  const sel = $("d-format"); sel.replaceChildren(...FORMATS.map((f) => el("option", { value: f, selected: f === (n.format || "note") }, f[0].toUpperCase() + f.slice(1))));
  // HOP-119: the last edit was Claude's, on Keith's ask. ⋯ puts the earlier words back, until they're changed again.
  const byClaude = n.claude_edit && +new Date(n.claude_edit.at) === +new Date(n.edited_at);
  $("d-meta").textContent = n.edited_at ? `Edited ${byClaude ? "by Claude " : ""}${fmtDate(n.edited_at)}` : `Saved ${fmtDate(n.created_at)}`;
  $("d-undo-claude").hidden = locked || !n.claude_edit?.can_undo;
  $("d-open-link").hidden = !n.links?.length;
  // HOP-69: a page saved lightly can have its screenshots and measurements taken later.
  $("d-capture").hidden = locked || !/^https?:/i.test(n.links?.[0]?.url || "") || !!n.images?.some((i) => i.role === "first-screen-1440");
}

// HOP-42: a tag chip is a way in. Tapping it closes the note and shows everything else with that tag: a project
// opens its feed, a topic opens within the note's project (or as a search when the note has none), and a person or
// work runs a search. Editing moves behind the pencil: in edit mode chips show confirm and remove, and "+ Tag".
// A note's sections show as chips too (kind "section"), and go by id since each project names its own.
const sectionTags = (n) => (n.sections || []).filter((s) => s.filed).map((s) => ({ kind: "section", name: s.name, section: s,
  confidence: s.confidence, confirmed: s.confirmed }));
function chipsFor(n) {
  const editing = !!state.tagEdit;
  const wrap = el("div", { class: `chips ${editing ? "editing" : ""}` });
  for (const t of [...(n.tags || []), ...sectionTags(n)]) {
    const unsure = t.confidence === "low" && !t.confirmed;
    // Project tags filed by closeness can be confirmed too; confirming makes the note an anchor for that project.
    const confirmable = unsure || (t.kind === "project" && t.added_by === "rule" && !t.confirmed);
    const why = editing ? (t.near ? `Filed near “${t.near}”` : unsure ? "The AI isn't sure about this one" : "") : `Show everything tagged ${t.name}`;
    const chip = el(editing ? "span" : "button", { class: `chip ${unsure ? "unsure" : ""}`, title: why },
      el("span", { class: "k" }, t.kind), t.kind === "project" && projectNamed(t.name) ? projIcon(projectNamed(t.name)) : null, t.name, unsure ? "?" : "",
      editing && t.near ? el("span", { class: "near" }, `near ${t.near}`) : null,
      editing && confirmable ? el("span", { class: "ok", title: "Confirm", onclick: (e) => { e.stopPropagation(); tagOp(t, "confirm"); } }, "✓") : null,
      editing ? el("span", { class: "x", title: "Remove", onclick: (e) => { e.stopPropagation(); tagOp(t, "remove"); } }, "✕") : null);
    if (!editing) chip.addEventListener("click", () => goTag(n, t));
    wrap.append(chip);
  }
  if (!editing) wrap.append(...suggestChip(n));
  // Filing is one tap from the note, editing or not (9 Dec 2026).
  if (!n.deleted_at) wrap.append(el("button", { class: "chip add proj", onclick: () => openFiler(filerNote(n)) }, icon("folder"), "Project"));
  if (editing) wrap.append(el("span", { class: "chip add", onclick: openTagPicker }, "+ Topic"),
    el("button", { class: "chip edit", onclick: () => setTagEdit(false) }, "Done"));
  else wrap.append(el("button", { class: "chip edit", title: "Edit tags", "aria-label": "Edit tags", onclick: () => setTagEdit(true) }, icon("edit")));
  return wrap;
}
function redrawChips() { if (state.note) $("d-chips").replaceWith(Object.assign(chipsFor(state.note), { id: "d-chips" })); }
function setTagEdit(on) { state.tagEdit = on; redrawChips(); }

async function goTag(n, t) {
  const projectOf = (name) => state.projects.find((p) => p.name === name);
  const home = t.kind === "project" ? projectOf(t.name)
    : t.kind === "section" ? state.projects.find((p) => p.id === t.section.project_id)
    : t.kind === "topic" ? (n.tags || []).filter((x) => x.kind === "project").map((x) => projectOf(x.name)).find(Boolean) : null;
  if (history.state?.note) history.back(); else { await closeDetail(); history.replaceState({}, "", "/"); }
  setView(null);
  if (home) {
    await pickProject(home.id);
    if (t.kind === "topic" || t.kind === "section") { state.topic = t.name; pickTopic(); }
  } else {
    state.project = null; state.topic = null; renderPills(); $("subpills").hidden = true;
    startSearch(t.name); resetFeed();
  }
}

async function tagOp(t, op) {
  const n = state.note;
  try {
    await api({ action: "tag", id: n.id, kind: t.kind, name: t.name, section_id: t.section?.id, op });
    if (t.section) Object.assign(t.section, op === "remove" ? { filed: false } : { confirmed: true, confidence: "high" });
    else if (op === "remove") n.tags = n.tags.filter((x) => !(x.kind === t.kind && x.name === t.name));
    if (op === "confirm") { t.confirmed = true; t.confidence = "high"; }
    redrawChips();
    refreshCard(n.id, cardFromNote(n));
  } catch (e) { toast(e.message); }
}

async function openTagPicker() {
  if (!state.tagOptions) state.tagOptions = await api({ action: "tag_options" });
  $("tag-filter").value = "";
  renderTagList("");
  $("tag-sheet").hidden = false;
  setTimeout(() => $("tag-filter").focus(), 50);
}
function renderTagList(q) {
  const n = state.note, have = new Set((n.tags || []).map((t) => `${t.kind}:${t.name}`));
  const match = (s) => s.toLowerCase().includes(q.toLowerCase());
  const list = $("tag-list"); list.replaceChildren();
  // Projects and their sections are filed from the project picker (9 Dec 2026); this sheet adds topics.
  for (const [kind, label, names] of [["topic", "Topics", state.tagOptions.topics]]) {
    const items = names.filter((x) => match(x) && !have.has(`${kind}:${x}`));
    if (!items.length) continue;
    list.append(el("div", { class: "group" }, label), ...items.map((name) => el("button", { onclick: () => addTag(kind, name) }, name)));
  }
}
// Clicking outside the picker (its scrim) or pressing Escape closes it (9 Dec 2026, Keith).
$("tag-sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeOverlay("tag-sheet"); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("tag-sheet").hidden) { e.preventDefault(); closeOverlay("tag-sheet"); } });
$("tag-filter").addEventListener("input", () => renderTagList($("tag-filter").value));

// ---------- Save to project (9 Dec 2026, Keith: filing should be quick, and visual, like Pinterest) ----------
// A folder button at the top left of a card opens this without opening the note: on a computer it shows on hover, on a
// phone after holding the card. Projects come first as picture tiles (their board covers), two side by side. Projects
// the note is already in lead, ticked in their ink; Hopper's suggestion, dashed, follows. A project with sections then
// asks which section, or none. Typing a name no project has offers to make it here, with the note in it.
const filer = { n: null, q: "", create: null, project: null, pick: null, chose: null, undo: null };
function fileButton(n) {
  if (n.locked) return null;
  return el("button", { type: "button", class: "c-file", title: "Save to a project", "aria-label": "Save to a project",
    onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); openFiler(n); } }, icon("folder"));
}
// Phone: hold a card to show its folder button; the next tap anywhere else hides it. Not while sorting, where
// holding a card drags it onto a section.
function holdToFile(c) {
  let timer = null, at = null;
  const stop = () => { clearTimeout(timer); timer = null; };
  c.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || sorting() || !c.querySelector(".c-file")) return;
    at = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      timer = null;
      for (const o of document.querySelectorAll(".card.filing")) o.classList.remove("filing");
      c.classList.add("filing"); c.held = true;
      navigator.vibrate?.(10);
    }, 450);
  });
  c.addEventListener("pointermove", (e) => { if (timer && at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 8) stop(); });
  c.addEventListener("pointerup", stop); c.addEventListener("pointercancel", stop);
  c.addEventListener("contextmenu", (e) => { if (c.classList.contains("filing")) e.preventDefault(); });
  // The tap that ends a hold doesn't open the note.
  c.addEventListener("click", (e) => { if (c.held) { c.held = false; e.stopImmediatePropagation(); } }, true);
}
addEventListener("pointerdown", (e) => {
  for (const o of document.querySelectorAll(".card.filing")) if (!o.contains(e.target)) o.classList.remove("filing");
}, true);

// The note as the picker needs it, from the open note.
function filerNote(n) {
  return { ...cardFromNote(n), suggest_project: n.suggest_project ?? null };
}
// opts.at: open on this project's section step (the note is already in it). opts.undo: the Undo the last toast offers.
// opts.pick: choosing, not filing (a new note on the capture sheet, not saved yet); it is called with the project and
// section chosen (null for none), and opts.chose is the section already chosen.
function openFiler(n, opts = {}) {
  Object.assign(filer, { n, q: "", create: null, project: null, pick: opts.pick || null, chose: opts.chose || null, undo: opts.undo || null });
  for (const o of document.querySelectorAll(".card.filing")) o.classList.remove("filing");
  $("filer-q").value = "";
  $("filer-thumb").replaceChildren(...[n.image ? el("img", { src: n.image, alt: "" }) : icon("folder")]);
  $("filer-title").textContent = n.display_title || n.title || (n.excerpt || "").split("\n")[0] || "This note";
  if (opts.at) showSections(opts.at, true, filer.undo, opts.said); else showProjects();
  $("filer").hidden = false;
  if (!opts.at && matchMedia("(pointer: fine)").matches) setTimeout(() => $("filer-q").focus(), 50);
}
const foldName = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
function fileTile(p, how = "") {
  const b = el("button", { type: "button", class: `ftile ${how}`, "data-project": p.id, onclick: () => pickTile(p, how) },
    (p.cover || []).length ? boardCover(p.cover, p.name) : inkCover(p),
    how === "in" ? el("span", { class: "f-in" }, icon("check"), "In") : how === "sug" ? el("span", { class: "f-in" }, "Suggested") : null,
    el("span", { class: "b-name" }, projIcon(p), p.name),
    el("span", { class: "b-meta" }, [p.notes ? plural(p.notes, "note") : "No notes yet", p.sections && p.topics ? plural(p.topics, "section") : null].filter(Boolean).join(" · ")));
  b.style.setProperty("--pc", `var(--riso-${inkOf(p)})`);
  return b;
}
function showProjects() {
  const n = filer.n, q = filer.q.replace(/\s+/g, " ").trim(), have = n.projects || [];
  filer.project = null;
  $("filer-step").hidden = true; $("filer-q").hidden = false;
  const match = (p) => !q || foldName(p.name).includes(foldName(q));
  const mine = state.projects.filter((p) => have.includes(p.name) && match(p));
  const sug = !q && n.suggest_project && !have.includes(n.suggest_project.name) ? projectNamed(n.suggest_project.name) : null;
  const rest = state.projects.filter((p) => !have.includes(p.name) && p !== sug && match(p));
  const make = q && q.length <= 40 && !state.projects.some((p) => foldName(p.name) === foldName(q));
  const grid = (kids) => el("div", { class: "fgrid" }, ...kids);
  $("filer-list").replaceChildren(...[
    mine.length ? el("div", { class: "group" }, "Saved in") : null,
    mine.length ? grid(mine.map((p) => fileTile(p, "in"))) : null,
    sug ? el("div", { class: "group" }, "Hopper suggests") : null,
    sug ? grid([fileTile(sug, "sug")]) : null,
    rest.length || make ? el("div", { class: "group" }, q ? "Projects" : "All projects") : null,
    rest.length || make ? grid([make ? makeTile(q) : null, ...rest.map((p) => fileTile(p))].filter(Boolean)) : null,
    !mine.length && !rest.length && !make && !sug ? el("p", { class: "muted" }, "No projects yet. Type a name to make one.") : null,
  ].filter(Boolean));
}
// A name no project has: make it here. The one-line description is required, since Hopper suggests notes by it.
function makeTile(q) {
  if (filer.create !== q) return el("button", { type: "button", class: "ftile make", onclick: () => { filer.create = q; showProjects(); } },
    el("div", { class: "f-plus" }, icon("plus")), el("span", { class: "b-name" }, `Create “${q}”`), el("span", { class: "b-meta" }, "With this note in it"));
  const d = el("textarea", { class: "quiet body", rows: 2, maxlength: 200, placeholder: "What belongs here, in a line. Hopper suggests notes by it.",
    "aria-label": "What belongs in this project" });
  const go = el("button", { type: "button", class: "primary", onclick: () => makeProject(q, d.value.trim(), go) }, "Create and save");
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go.click(); } });
  setTimeout(() => d.focus(), 30);
  return el("div", { class: "ftile make open" }, el("div", { class: "f-new" }, el("b", {}, q), d, go));
}
async function makeProject(name, description, go) {
  if (!description) { toast("Add a line on what belongs in it"); return; }
  go.disabled = true; go.textContent = "Creating…";
  try {
    const { project } = await api({ action: "create_project", name, description });
    if (!filer.pick) await api({ action: "tag", id: filer.n.id, kind: "project", name: project.name, op: "add" });
    await loadProjects(); state.tagOptions = null;
    const p = projectNamed(project.name) || project;
    if (!filer.pick) filed(filer.n, project.name, true);
    // A new project has no sections yet, but the step still comes, so its first one can be made here (HOP-105).
    showSections(p, false, null, filer.pick ? `Made ${project.name}` : `Made ${project.name} with this note in it`);
  } catch (e) { toast(e.message); go.disabled = false; go.textContent = "Create and save"; }
}
// Keep the card, the open note and the boards' counts in step with a filing.
function filed(n, name, on) {
  n.projects = on ? [...new Set([...(n.projects || []), name])] : (n.projects || []).filter((x) => x !== name);
  if (on && n.suggest_project?.name === name) n.suggest_project = null;
  const p = projectNamed(name);
  if (p) p.notes = Math.max(0, (p.notes || 0) + (on ? 1 : -1));
  for (const c of document.querySelectorAll(`.card[data-id="${n.id}"]`)) c.style.setProperty("--pc", `var(--riso-${inkOf(projectNamed(n.projects[0]))})`);
  const open = state.note?.id === n.id ? state.note : null;
  if (open) {
    open.tags = on ? [...(open.tags || []).filter((t) => !(t.kind === "project" && t.name === name)), { kind: "project", name, confidence: "high", confirmed: true }]
      : (open.tags || []).filter((t) => !(t.kind === "project" && t.name === name));
    if (on && open.suggest_project?.name === name) open.suggest_project = null;
    redrawChips();
  }
}
async function pickTile(p, how) {
  const n = filer.n;
  if (filer.pick || how === "in") return showSections(p, how === "in");
  try {
    await api({ action: "tag", id: n.id, kind: "project", name: p.name, op: "add" });
    filed(n, p.name, true);
  } catch (e) { toast(e.message); return; }
  // Every project asks for the section next, like Pinterest's board then section (HOP-105, 16 Dec 2026, Keith).
  showSections(p, false, { label: "Undo", onclick: () => undoFile(n, p, how === "sug") });
}
async function takeOut(n, p) {
  try {
    await api({ action: "tag", id: n.id, kind: "project", name: p.name, op: "remove" });
    filed(n, p.name, false);
    closeOverlay("filer");
    toast(`Taken out of ${p.name}`, { label: "Undo", onclick: async () => {
      try { await api({ action: "tag", id: n.id, kind: "project", name: p.name, op: "add" }); filed(n, p.name, true); toast(`Back in ${p.name}`); } catch (e) { toast(e.message); }
    } });
  } catch (e) { toast(e.message); }
}
// Undo a filing: a project Hopper had suggested goes back to being a suggestion; any other is taken out again.
async function undoFile(n, p, wasSuggested) {
  try {
    if (wasSuggested) await api({ action: "unsuggest", id: n.id, project_id: p.id, added: true });
    else await api({ action: "tag", id: n.id, kind: "project", name: p.name, op: "remove" });
    filed(n, p.name, false);
    if (wasSuggested) { n.suggest_project = { project_id: p.id, name: p.name }; if (state.note?.id === n.id) { state.note.suggest_project = n.suggest_project; redrawChips(); } }
    toast(`Not in ${p.name}`);
  } catch (e) { toast(e.message); }
}
// The section step, after every project (HOP-105, 16 Dec 2026, Keith: like Pinterest's board then section). The note
// is in the project already; "Just the project" leads, then its sections, then New section, so a project without any
// can get its first here. The new section takes the note.
async function showSections(p, already, undo = null, said = null) {
  const n = filer.n, pick = filer.pick, isQ = p.kind === "study"; // a study's sections are its questions
  filer.project = p;
  $("filer-q").hidden = true; $("filer-step").hidden = false;
  $("filer-step").replaceChildren(
    el("button", { type: "button", class: "icon-btn", "aria-label": "Back to projects", onclick: showProjects }, icon("back")),
    el("span", {}, el("b", {}, said ? `${said}.` : pick ? `${p.name}.` : already ? `In ${p.name}.` : `Saved to ${p.name}.`), p.kind === "study" ? " Which question?" : " Which section?"));
  $("filer-list").replaceChildren(el("p", { class: "muted" }, "Loading sections…"));
  let secs = [], own = false;
  try {
    const r = await api({ action: "topics", project_id: p.id });
    own = !!r.sections; secs = (r.topics || []).filter((t) => t.section_id);
  } catch (e) { toast(e.message); }
  if (filer.project !== p) return;
  const done = (msg) => { closeOverlay("filer"); toast(msg, undo); };
  // From the open note Hopper knows which sections it is already in; while choosing, the one chosen.
  const inSec = new Set(pick ? [filer.chose?.section_id].filter(Boolean)
    : state.note?.id === n.id ? (state.note.sections || []).filter((x) => x.filed).map((x) => x.id) : []);
  const choose = async (s) => {
    if (pick) { closeOverlay("filer"); pick(p, s); return; }
    try { await api({ action: "tag", id: n.id, kind: "section", section_id: s.section_id, op: "add" }); } catch (e) { toast(e.message); return false; }
    if (state.note?.id === n.id) {
      const mine = (state.note.sections || []).find((x) => x.id === s.section_id);
      if (mine) Object.assign(mine, { filed: true, confirmed: true, confidence: "high" });
      else state.note.sections = [...(state.note.sections || []), { id: s.section_id, name: s.name, project_id: p.id, project: p.name, filed: true, confirmed: true, confidence: "high" }];
      redrawChips();
    }
    done(`Saved to ${p.name} · ${s.name}`);
  };
  const just = el("button", { type: "button", class: `ftile none${pick && filer.chose === null && already ? " in" : ""}`,
    onclick: () => { if (pick) { closeOverlay("filer"); pick(p, null); } else done(already && !undo ? `In ${p.name}` : `Saved to ${p.name}`); } },
    el("div", { class: "f-plus" }, isQ ? "Just the study" : "Just the project"), el("span", { class: "b-meta" }, inSec.size && !pick ? "Sections stay as they are" : isQ ? "No question" : "No section"));
  const tiles = secs.map((s) => el("button", { type: "button", class: `ftile${inSec.has(s.section_id) ? " in" : ""}`, style: `--pc: var(--riso-${inkOf(p)})`, onclick: () => choose(s) },
    boardCover((s.cover || []).map((x) => (typeof x === "string" ? { image: x } : x)), `${p.name}|${s.name}`, "tc"),
    inSec.has(s.section_id) ? el("span", { class: "f-in" }, icon("check"), "In") : null,
    el("span", { class: "b-name" }, s.name), el("span", { class: "b-meta" }, plural(s.notes || 0, "note"))));
  // New section: the tile opens into a name field, like Create on the projects step.
  const add = el("button", { type: "button", class: "ftile make new-sec", onclick: () => {
    const name = el("input", { class: "quiet-input", type: "text", maxlength: isQ ? 120 : 40, placeholder: isQ ? "The question" : "Section name", "aria-label": isQ ? "New question" : "New section name", autocomplete: "off" });
    const go = el("button", { type: "button", class: "primary", onclick: async () => {
      const v = name.value.replace(/\s+/g, " ").trim();
      if (!v) { toast("Give it a name"); return; }
      go.disabled = true; go.textContent = "Adding…";
      try {
        const { section } = await api({ action: "create_section", project_id: p.id, name: v });
        const s = { section_id: section.id, name: section.name, notes: 0, cover: [] };
        const r = await choose(s);
        if (r === false) { go.disabled = false; go.textContent = "Add and save"; return; }
        loadProjects().then(() => { if (state.project === p.id) loadTopics(p.id); });
      } catch (e) { toast(e.message); go.disabled = false; go.textContent = pick ? "Add" : "Add and save"; }
    } }, pick ? "Add" : "Add and save");
    go.textContent = pick ? "Add" : "Add and save";
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go.click(); } });
    add.replaceWith(el("div", { class: "ftile make open" }, el("div", { class: "f-new" },
      el("b", {}, `New ${isQ ? "question" : "section"} in ${p.name}`), name, go,
      !own && p.topics ? el("span", { class: "b-meta" }, "Your own sections take the place of Hopper's topics here") : null)));
    setTimeout(() => name.focus(), 30);
  } }, el("div", { class: "f-plus" }, icon("plus")), el("span", { class: "b-name" }, isQ ? "New question" : "New section"), el("span", { class: "b-meta" }, pick ? "For this note" : "With this note in it"));
  $("filer-list").replaceChildren(...[el("div", { class: "fgrid secs" }, just, ...tiles, add),
    already && !pick ? el("button", { type: "button", class: "chip-btn f-out", onclick: () => takeOut(n, p) }, `Take it out of ${p.name}`) : null,
    already && pick ? el("button", { type: "button", class: "chip-btn f-out", onclick: () => { closeOverlay("filer"); pick(null, null); } }, "No project") : null].filter(Boolean));
}
$("filer-q").addEventListener("input", () => { filer.q = $("filer-q").value; filer.create = null; showProjects(); });
$("filer").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeOverlay("filer"); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("filer").hidden) { e.preventDefault(); closeOverlay("filer"); } });
async function addTag(kind, name) {
  const n = state.note;
  try {
    await api({ action: "tag", id: n.id, kind, name, op: "add" });
    n.tags = [...(n.tags || []), { kind, name, confidence: "high", confirmed: true }];
    redrawChips();
    closeOverlay("tag-sheet");
    refreshCard(n.id, cardFromNote(n));
  } catch (e) { toast(e.message); }
}

// What Hopper fetched from a note's link, set apart from Keith's own note:
// a player for YouTube and Vimeo, otherwise the page's picture; then its title, site and description.
// A long address as a reader needs it: the site and the start of the path, no query string. The full address stays
// on the link itself (tap to open, long-press to copy) and in its tooltip.
function shortUrl(u, max = 48) {
  try {
    const x = new URL(u), path = x.pathname.replace(/\/+$/, "");
    const s = x.hostname.replace(/^www\./, "") + (path && path !== "/" ? path : "");
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  } catch { return u.length > max ? u.slice(0, max - 1) + "…" : u; }
}

const VIDEO = [
  [/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i, (id) => `https://www.youtube-nocookie.com/embed/${id}`],
  [/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/i, (id) => `https://player.vimeo.com/video/${id}`],
];
// Design notes (HOP-20): the design read of images judged design references. Palette swatches (tap to copy the hex),
// the note's aesthetic tags and "how to borrow this" up front; type, layout and techniques folded away.
const HEX = /^#[0-9a-f]{6}$/i;
async function copyHex(hex, name) {
  const label = name ? `${name} (${hex})` : hex;
  // The toast also offers every other note in this colour (search by colour, 10 Dec 2026).
  const find = { label: "Find this colour", onclick: () => searchColour(hex) };
  try { await navigator.clipboard.writeText(hex); toast(`Copied ${label}`, find); } catch { toast(label, find); }
}

// The palette as one strip across the container, each colour as wide as the share of the image it covers.
// Names and roles show on hover or focus, not by default; a click or tap copies the hex.
function paletteStrip(palette) {
  const cols = palette.filter((p) => HEX.test(p.hex));
  if (!cols.length) return null;
  const hasShare = cols.every((p) => p.share > 0);
  const sorted = hasShare ? [...cols].sort((a, b) => b.share - a.share) : cols;
  const total = hasShare ? sorted.reduce((t, p) => t + p.share, 0) : sorted.length;
  const label = el("p", { class: "strip-label", "aria-live": "polite" });
  const describe = (p) => [p.name, p.role, hasShare ? `about ${Math.max(1, Math.round(p.share))}% of the image` : null].filter(Boolean).join(" · ");
  const strip = el("div", { class: "palette-strip", onmouseleave: () => (label.textContent = "") },
    sorted.map((p) => {
      const b = el("button", { type: "button", class: "strip-sw", style: `background:${p.hex};flex-grow:${hasShare ? p.share / total : 1}`,
        "aria-label": `${describe(p)}. Copy ${p.hex}`, onclick: () => { label.textContent = describe(p); copyHex(p.hex, p.name); } });
      b.addEventListener("mouseenter", () => (label.textContent = describe(p)));
      b.addEventListener("focus", () => (label.textContent = describe(p)));
      return b;
    }));
  return el("div", { class: "palette" }, strip, label);
}
// Images saved on their own (not screenshots or figures of a captured page). Captured pages get their own sections.
const SHOT_ROLES = ["first-screen-1440", "first-screen-390", "full-page", "page-tile", "motion-strip"];
const standalone = (n) => (n.images || []).filter((i) => !i.page || !(n.links || []).some((l) => l.url === i.page));
// A note with captured pages leads with the pages; images saved before the capture follow them, compact, as figures do.
const hasPages = (n) => (n.links || []).some((l) => l.page_read) || (n.images || []).some((i) => SHOT_ROLES.includes(i.role));
const topImages = (n) => (hasPages(n) ? [] : standalone(n).filter((i) => i.url));

function otherImages(n) {
  if (!hasPages(n)) return null;
  const imgs = standalone(n).filter((i) => i.url);
  if (!imgs.length) return null;
  return el("details", { class: "dn-more pg-figs other-images" },
    el("summary", {}, `Other images on this note (${imgs.length})`),
    imgs.map((f) => el("div", { class: "pg-fig" },
      el("a", { href: f.url, target: "_blank", rel: "noopener" }, el("img", { src: f.url, alt: f.caption || "", loading: "lazy" })),
      el("div", {},
        f.design?.summary ? el("p", {}, f.design.summary) : null,
        f.design?.moves?.length ? el("div", { class: "chips" }, f.design.moves.map((m) => el("span", { class: "chip" }, m))) : null,
        n.deleted_at ? null : imageActions(n, f)))));
}

// HOP-54: Keith's own pictures on a note (not page screenshots or figures) each have Replace and Remove; removing
// happens at once. "Add image" appears below them while the note has room (four at most).
const ownImages = (n) => (n.images || []).filter((i) => i.id && !i.role && !i.page);
function imageBlock(n) {
  const imgs = topImages(n), editable = !n.deleted_at && !n.locked;
  const room = editable && ownImages(n).length < MAX_IMAGES && !hasPages(n);
  if (!imgs.length) return null;
  return el("div", { class: "d-images" },
    imgs.map((i) => el("figure", { class: "d-img" }, i.video?.url ? clip(i) : picture(i), editable ? imageActions(n, i) : null)),
    room && imgs.length ? el("div", { class: "img-acts" }, pickButton("Add image", true, async (pics) => {
      await api({ action: "add_images", id: n.id, images: await Promise.all(pics.slice(0, MAX_IMAGES - ownImages(n).length).map(shrink)) });
      return pics.length > 1 ? "Images added" : "Image added";
    })) : null);
}
// A note's picture with its stored size, so the note keeps its layout while the picture loads (Keith, 7 Dec 2026:
// opening a note often shifted). Older replies without sizes still work; the picture then sizes itself on arrival.
const picture = (i, alt = i.caption || "") => el("img", { src: i.url, alt, ...(i.width && i.height ? { width: i.width, height: i.height } : {}) });
// Every note with a picture opens with it, as the Pinterest imports do (Keith, 7 Dec 2026). A note with pictures of its
// own leads with them (imageBlock); otherwise the one-column view leads with its video link's player, its captured
// page's first screen, or its link's preview picture, and "From the page" below no longer repeats it.
function leadMedia(n) {
  if (topImages(n).length) return null;
  const v = videoEmbed(n);
  if (v) return el("div", { class: "d-images lead" }, videoFrame(v, n.links[0].page_title));
  const shots = (n.images || []).filter((i) => i.url && i.page);
  const shot = shots.find((i) => i.role === "first-screen-1440") || shots.find((i) => i.role === "first-screen-390");
  if (shot) return el("div", { class: "d-images lead" }, el("figure", { class: "d-img" }, picture(shot, "First screen of the page")));
  const l = n.links?.[0];
  if (l?.thumbnail_url && !n.images?.some((i) => i.role !== "state")) return el("div", { class: "d-images lead" }, el("figure", { class: "d-img" },
    el("img", { src: l.thumbnail_url, alt: l.page_title || "", referrerpolicy: "no-referrer" })));
  return null;
}
const videoFrame = (src, title) => el("div", { class: "embed" }, el("iframe", { src, title: title || "Video", loading: "lazy",
  allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
  allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin" }));
// A video or GIF kept from a post plays where its poster frame would sit. Both start by themselves when the note
// opens, silent and looping, as on the post (Keith asked, 4 Dec). Videos keep their controls, so a tap brings the
// sound up. Under reduced motion nothing starts by itself, and nothing downloads until it is played.
function clip(i) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const v = el("video", { src: i.video.url, poster: i.url, playsinline: true, preload: still ? "none" : "auto",
    "aria-label": i.caption || (i.video.loops ? "GIF" : "Video") });
  v.muted = true; v.loop = true; v.autoplay = !still;
  v.controls = !i.video.loops || still;
  return v;
}
function imageActions(n, i) {
  if (!i.id || i.role || i.page) return null;
  const remove = el("button", { type: "button", class: "p-act" }, "Remove");
  remove.addEventListener("click", async () => {
    remove.disabled = true; remove.textContent = "Removing…";
    try { await api({ action: "remove_image", id: n.id, image_id: i.id }); toast("Image removed"); return openNote(n.id, false); }
    catch (err) { toast(err.message); remove.disabled = false; remove.textContent = "Remove"; }
  });
  return el("div", { class: "img-acts" },
    pickButton("Replace", false, async ([pic]) => { await api({ action: "replace_image", id: n.id, image_id: i.id, image: await shrink(pic) }); return "Image replaced"; }),
    remove);
}
// A text button that opens the file picker and hands the chosen images to act, then reopens the note.
function pickButton(label, multiple, act) {
  const file = el("input", { type: "file", accept: "image/*", multiple, hidden: true });
  const b = el("button", { type: "button", class: "p-act", onclick: () => file.click() }, label);
  file.addEventListener("change", async () => {
    const pics = [...file.files].filter((f) => f.type.startsWith("image/"));
    file.value = "";
    if (!pics.length) return;
    b.disabled = true; b.textContent = "Saving…";
    try { toast(await act(pics)); return openNote(state.note.id, false); }
    catch (err) { toast(err.message); b.disabled = false; b.textContent = label; }
  });
  return el("span", {}, b, file);
}

function designNotes(n) {
  const reads = hasPages(n) ? [] : standalone(n).map((i) => i.design).filter((d) => d && !d.light);
  if (!reads.length) return null;
  const row = (label, value) => {
    const v = Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
    return v ? el("div", { class: "dn-row" }, el("dt", {}, label), el("dd", {}, v)) : null;
  };
  return el("section", { class: "design-notes" },
    el("h3", {}, "Design notes"),
    reads.map((d, i) => el("div", { class: "dn-read" },
      reads.length > 1 ? el("p", { class: "dn-label" }, `Image ${i + 1}`) : null,
      d.summary ? el("p", { class: "dn-summary" }, d.summary) : null,
      // The note's aesthetic tags sit under the first description.
      i === 0 && n.aesthetics?.length ? el("div", { class: "chips" }, n.aesthetics.map((a) => el("span", { class: "chip" }, a))) : null,
      d.palette.length ? paletteStrip(d.palette) : null,
      d.borrow ? el("div", { class: "borrow" }, el("p", { class: "borrow-k" }, "How to borrow this"), el("p", {}, d.borrow)) : null,
      el("details", { class: "dn-more" },
        el("summary", {}, "Type, layout and techniques"),
        el("dl", {},
          row("Type", [d.type.join(", "), d.families.length ? `possibly ${d.families.join(", ")}` : null]),
          row("Hierarchy", d.type_notes),
          row("Layout", d.layout),
          row("Density", d.density && d.density !== "n/a" ? d.density : null),
          row("Colour", d.colour_notes),
          row("Components", d.components),
          row("Techniques", d.techniques),
          row("Mood", [d.mood.join(", "), d.era]),
          row("Good for", d.good_for),
          row("Kind", d.kind))))));
}

// HOP-31: the note's images read together. Leads with what the set is, then how to borrow it, with page types,
// what stays the same, what changes and the order folded away.
function setRead(n) {
  const r = n.set_read;
  if (!r) return null;
  const list = (items) => items?.length ? el("ul", {}, items.map((x) => el("li", {}, x))) : null;
  return el("section", { class: "design-notes set-read" },
    el("h3", {}, "The images as a set"),
    el("p", { class: "dn-summary" }, r.summary),
    r.borrow ? el("div", { class: "borrow" }, el("p", { class: "borrow-k" }, "How to borrow the set"), el("p", {}, r.borrow)) : null,
    el("details", { class: "dn-more" },
      el("summary", {}, "Kinds of page, what stays, what changes"),
      r.page_types.length ? el("div", {}, el("p", { class: "dn-label" }, "Kinds of page"),
        el("ul", {}, r.page_types.map((t) => el("li", {}, el("b", {}, t.type), ` (image${t.images.length > 1 ? "s" : ""} ${t.images.join(", ")}): ${t.what_it_does}`)))) : null,
      r.constants?.length ? el("div", {}, el("p", { class: "dn-label" }, "What stays the same"), list(r.constants.slice(0, 5))) : null,
      r.variations.length ? el("div", {}, el("p", { class: "dn-label" }, "What changes"), list(r.variations)) : null,
      r.sequence && !/^none\b/i.test(r.sequence) ? el("div", {}, el("p", { class: "dn-label" }, "Order"), el("p", {}, r.sequence)) : null));
}

// A captured page (portfolio case study and the like), one section each: the page link, the desktop and phone first
// screens as small thumbnails, the whole page as one continuous image in a scroll box (its slices stacked edge to
// edge), then the page read, and the page's figures folded away with where each sits on the page.
const pathOf = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname).replace(/\/$/, ""); } catch { return u; } };
const px = (v) => `${Number(v).toLocaleString("en-GB")} px`;

function pageRead(r) {
  if (!r) return el("p", { class: "muted pg-pending" }, "Page read on its way: Hopper reads captured pages in the background.");
  const row = (label, value) => {
    const v = Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
    return v ? el("div", { class: "dn-row" }, el("dt", {}, label), el("dd", {}, v)) : null;
  };
  const list = (label, items) => items?.length ? el("div", { class: "pg-list" }, el("p", { class: "dn-label" }, label),
    el("ul", {}, items.map((t) => el("li", {}, t)))) : null;
  const fs = r.first_screen || {};
  return el("div", { class: "pg-read" },
    r.summary ? el("p", { class: "dn-summary" }, r.summary) : null,
    r.moves?.length ? el("div", { class: "chips" }, r.moves.map((m) => el("span", { class: "chip" }, m))) : null,
    r.palette?.length ? paletteStrip(r.palette) : null,
    fs.shows ? el("div", { class: "pg-first" }, el("p", { class: "dn-label" },
      `First screen${Number.isFinite(fs.real_work_pct) ? ` · about ${fs.real_work_pct}% real work` : ""}`), el("p", {}, fs.shows),
      fs.promise ? el("p", { class: "muted" }, fs.promise) : null) : null,
    list("What works", r.strengths),
    list("What holds it back", r.gaps),
    r.borrow ? el("div", { class: "borrow" }, el("p", { class: "borrow-k" }, "How to borrow this"), el("p", {}, r.borrow)) : null,
    el("details", { class: "dn-more" },
      el("summary", {}, "Structure, width, images and type"),
      el("dl", {},
        row("Structure", r.structure),
        row("Width", r.width_use),
        row("Images", r.image_treatment ? `${r.image_treatment.consistent ? "One treatment throughout. " : "Treatment changes. "}${r.image_treatment.description || ""}` : null),
        row("Type and colour", r.type_and_colour),
        row("On a phone", r.phone),
        row("Moves", r.move_notes),
        row("Motion", r.motion))));
}

function capturedPages(n) {
  const imgs = (n.images || []).filter((i) => i.url && i.page);
  return (n.links || []).map((l) => {
    const mine = imgs.filter((i) => i.page === l.url);
    const shots = mine.filter((i) => SHOT_ROLES.includes(i.role));
    // HOP-70: menus Claude opened and later steps of a flow, in the order they were taken.
    const states = mine.filter((i) => i.role === "state");
    if (!shots.length && !l.page_read && !states.length) return null;
    const byTop = (a, b) => (a.top ?? 0) - (b.top ?? 0);
    const first = shots.find((i) => i.role === "first-screen-1440");
    const phone = shots.find((i) => i.role === "first-screen-390");
    // #79: a page kept as section tiles at native width shows those, stacked; otherwise the scaled whole-page shot.
    const tiles = shots.filter((i) => i.role === "page-tile").sort(byTop);
    const whole = tiles.length ? tiles : shots.filter((i) => i.role === "full-page").sort(byTop);
    const motion = shots.filter((i) => i.role === "motion-strip").sort(byTop);
    const figures = mine.filter((i) => i.role === "figure").sort(byTop);
    const thumb = (i, label, cls) => i ? el("a", { class: `pg-thumb ${cls}`, href: i.url, target: "_blank", rel: "noopener" },
      el("img", { src: i.url, alt: label, loading: "lazy" }), el("span", {}, label)) : null;
    return el("section", { class: "captured-page" },
      el("div", { class: "pg-head" },
        el("span", { class: "pg-kicker" }, "Captured page"),
        el("a", { class: "p-link", href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.page_title && !/^https?:/.test(l.page_title) ? l.page_title : pathOf(l.url), " ↗"),
        el("span", { class: "p-host" }, [pathOf(l.url), l.page_height_px_at_1440 ? `${px(l.page_height_px_at_1440)} tall` : null,
          l.videos_on_page ? `${l.videos_on_page} video${l.videos_on_page === 1 ? "" : "s"}` : null,
          l.captured_on ? `captured ${fmtDate(l.captured_on)}` : null].filter(Boolean).join(" · "))),
      (first || phone) ? el("div", { class: "pg-thumbs" }, thumb(first, "Desktop, first screen", "desk"), thumb(phone, "Phone, first screen", "phone")) : null,
      ...motion.map((m) => el("figure", { class: "pg-motion" },
        el("a", { href: m.url, target: "_blank", rel: "noopener" }, el("img", { src: m.url, alt: "", loading: "lazy" })),
        el("figcaption", {}, `Motion: ${m.caption || "three frames, a second apart, left to right"}`))),
      ...states.map((s) => el("figure", { class: `pg-motion${s.height > s.width ? " tall" : ""}` },
        el("a", { href: s.url, target: "_blank", rel: "noopener" }, el("img", { src: s.url, alt: s.caption || "", width: s.width, height: s.height, loading: "lazy" })),
        el("figcaption", {}, s.caption || "Page state"))),
      whole.length ? el("div", { class: "pg-whole", tabindex: "0", "aria-label": "Whole page, scroll to read" },
        whole.map((i) => el("img", { src: i.url, alt: "", loading: "lazy" }))) : null,
      whole.length ? el("p", { class: "pg-note" }, "Whole page. Scroll inside the frame to move down it.") : null,
      shots.length || l.page_read ? pageRead(l.page_read) : null,
      figures.length ? el("details", { class: "dn-more pg-figs" },
        el("summary", {}, `Figures from this page (${figures.length})`),
        figures.map((f, k) => el("div", { class: "pg-fig" },
          el("a", { href: f.url, target: "_blank", rel: "noopener" }, el("img", { src: f.url, alt: f.caption || "", loading: "lazy" })),
          el("div", {},
            el("p", { class: "dn-label" }, [`Figure ${k + 1}`, f.top != null ? `${px(f.top)} down` : null,
              f.width_at_1440 ? `${f.width_at_1440} px wide` : null].filter(Boolean).join(" · ")),
            f.design?.summary ? el("p", {}, f.design.summary) : null,
            f.caption_on_page ? el("p", { class: "muted" }, `Caption: ${f.caption_on_page}`) : null,
            f.design?.moves?.length ? el("div", { class: "chips" }, f.design.moves.map((m) => el("span", { class: "chip" }, m))) : null)))) : null);
  }).filter(Boolean);
}

// ---------- book lists (9 Dec 2026) ----------
// A note that lists books shows them as a shelf after Keith's own words: each book's cover (Open Library's, or a
// Hopper cloth cover when there is none), title, author and year, a line when the book is Hopper's guess, and links
// to find it: Open Library, a library (WorldCat) and a bookshop (Bookshop.org UK). An entry naming only an author
// links to a search.
const enc = encodeURIComponent;
function bookListShelf(n) {
  const books = n.book_list;
  if (!Array.isArray(books) || !books.length || n.locked) return null;
  return el("section", { class: "from-page book-list" },
    el("div", { class: "divider" }, `Books on this list (${books.length})`),
    el("ol", { class: "bl-shelf" }, books.map(bookListItem)));
}
function bookListItem(b) {
  const what = b.title || b.author || b.as_written || "";
  const q = enc([b.title, b.author].filter(Boolean).join(" "));
  const ol = b.openlibrary_key ? `https://openlibrary.org${b.openlibrary_key}` : `https://openlibrary.org/search?q=${q}`;
  const lib = b.isbn ? `https://search.worldcat.org/search?q=bn:${enc(b.isbn)}` : `https://search.worldcat.org/search?q=${q}`;
  const shop = `https://uk.bookshop.org/search?keywords=${b.isbn ? enc(b.isbn) : q}`;
  const cover = b.cover
    ? el("img", { src: b.cover, alt: "", loading: "lazy", onerror: (e) => e.target.replaceWith(coverFor({ key: what, title: what })) })
    : coverFor({ key: what, title: b.title || b.author || what });
  const by = [b.author && b.title ? b.author : null, b.year].filter(Boolean).join(" · ");
  const guess = b.confidence && b.confidence !== "high";
  return el("li", { class: `bl-book${b.openlibrary_key ? "" : " unfound"}` },
    el("a", { class: "bl-cover", href: ol, target: "_blank", rel: "noopener", "aria-label": `${what} on Open Library` }, cover),
    el("p", { class: "bl-title" }, b.title ? el("cite", {}, b.title) : `${b.author} (no title given)`),
    by ? el("p", { class: "bl-by" }, by) : null,
    guess && b.note ? el("p", { class: "bl-guess" }, b.note) : null,
    !b.openlibrary_key && b.title ? el("p", { class: "bl-guess" }, "Not found on Open Library; the links search for it.") : null,
    el("p", { class: "bl-links" },
      el("a", { href: ol, target: "_blank", rel: "noopener" }, "Open Library"), " · ",
      el("a", { href: lib, target: "_blank", rel: "noopener" }, "Library"), " · ",
      el("a", { href: shop, target: "_blank", rel: "noopener" }, "Bookshop")));
}

// ---------- Books board (9 Dec 2026, Keith chose "A, with B as a toggle") ----------
// Every book Hopper found across the notes on one board: covers by default, a list for marking many quickly. A book's
// reading status (To read, Reading, Read) is Keith's own and is kept on the book, so it shows wherever it is mentioned.
const BOOK_STATUS = { to: "To read", reading: "Reading", read: "Read" };
const BOOK_FILTERS = [["all", "All"], ["none", "Not marked"], ["to", "To read"], ["reading", "Reading"], ["read", "Read"]];
const BOOK_SORTS = [["mentions", "Most mentioned"], ["recent", "Recently mentioned"], ["title", "Title"], ["author", "Author"]];
const bk = { list: null, filter: "all", sort: "mentions",
  mode: (() => { try { return localStorage.getItem("hopper-books") === "list" ? "list" : "covers"; } catch { return "covers"; } })() };
const sortTitle = (t) => String(t || "").replace(/^(the|a|an)\s+/i, "").toLowerCase();
const surname = (a) => String(a || "").trim().split(/\s+/).pop()?.toLowerCase() || "~";
async function loadBooks() {
  if (!bk.list) $("bk-grid").replaceChildren(el("p", { class: "muted" }, "Gathering your books…"));
  try { bk.list = (await api({ action: "books" })).books; renderBooks(); }
  catch (e) { $("bk-grid").replaceChildren(el("p", { class: "muted" }, `Couldn't load the books: ${e.message}`)); }
}
const bookOf = (b) => (bk.filter === "all" || (bk.filter === "none" ? !b.status : b.status === bk.filter));
function booksShown() {
  const l = bk.list.filter(bookOf);
  const by = {
    mentions: (x, y) => y.notes.length - x.notes.length || String(y.last).localeCompare(String(x.last)),
    recent: (x, y) => String(y.last).localeCompare(String(x.last)),
    title: (x, y) => sortTitle(x.title).localeCompare(sortTitle(y.title)),
    author: (x, y) => surname(x.author).localeCompare(surname(y.author)) || sortTitle(x.title).localeCompare(sortTitle(y.title)),
  }[bk.sort];
  return l.sort(by);
}
function bookCover(b, small = false) {
  const fallback = () => coverFor({ key: b.id, title: b.title, author: b.author }, small);
  if (!b.cover) return fallback();
  return el("div", { class: `bk-img${small ? " small" : ""}`, "aria-hidden": "true" },
    el("img", { src: b.cover, alt: "", loading: "lazy", onerror: (e) => e.target.parentElement.replaceWith(fallback()) }));
}
const mentions = (b) => (b.notes.length === 1 ? "1 note" : `${b.notes.length} notes`) + (b.pages ? " · pages" : "");
function statusSeg(b, onDone) {
  return el("span", { class: "seg bk-st", role: "group", "aria-label": `Reading status of ${b.title}` },
    ...Object.entries(BOOK_STATUS).map(([k, label]) => el("button", { type: "button", "aria-pressed": String(b.status === k),
      onclick: (e) => { e.stopPropagation(); setBookStatus(b, b.status === k ? null : k, onDone); } }, label)));
}
async function setBookStatus(b, status, onDone) {
  const was = [b.status, b.status_by];
  b.status = status; b.status_by = status ? "keith" : null;
  // The same book on the Books board, when it is loaded (the note view holds its own copy).
  const same = bk.list?.find((x) => x.id === b.id && x !== b);
  if (same) [same.status, same.status_by] = [b.status, b.status_by];
  renderBooks(); onDone?.();
  try { await api({ action: "book_status", id: b.id, status }); }
  catch (e) { [b.status, b.status_by] = was; if (same) [same.status, same.status_by] = was; renderBooks(); onDone?.(); toast(e.message); }
}
// HOP-86: a book marked Reading because Keith saved pages of it says so, so he knows he never set it.
const statusNote = (b) => (b.status === "reading" && b.status_by === "pages"
  ? el("p", { class: "bk-st-why muted" }, "Marked Reading when you saved pages of it") : null);
// The reading status under a book in the note view, the same control as the Books board's.
function noteBookStatus(n) {
  const w = n.book?.work;
  if (!w || n.deleted_at) return null;
  const b = { id: w.id, title: w.title, status: w.status, status_by: w.by };
  const box = el("div", { class: "bk-st-line" });
  const draw = () => box.replaceChildren(...[statusSeg(b, draw), statusNote(b)].filter(Boolean));
  draw();
  return box;
}
function renderBooks() {
  if (!bk.list) return;
  const n = bk.list.length;
  $("bk-count").textContent = `${plural(n, "book")} in your notes`;
  $("bk-mode").replaceChildren(el("span", { class: "seg", role: "group", "aria-label": "Show books as" },
    ...[["covers", "Covers"], ["list", "List"]].map(([k, label]) => el("button", { type: "button", "aria-pressed": String(bk.mode === k),
      onclick: () => { bk.mode = k; try { localStorage.setItem("hopper-books", k); } catch { /* this visit only */ } renderBooks(); } }, label))));
  const count = (k) => bk.list.filter((b) => (k === "all" || (k === "none" ? !b.status : b.status === k))).length;
  const sort = el("select", { class: "bk-sort", "aria-label": "Sort books", onchange: (e) => { bk.sort = e.target.value; renderBooks(); } },
    ...BOOK_SORTS.map(([k, label]) => el("option", { value: k }, label)));
  sort.value = bk.sort;
  $("bk-bar").replaceChildren(
    el("span", { class: "bk-filters", role: "group", "aria-label": "Show" }, ...BOOK_FILTERS.map(([k, label]) => el("button", { type: "button", class: "bk-pill",
      "aria-pressed": String(bk.filter === k), onclick: () => { bk.filter = k; renderBooks(); } }, label, el("span", { class: "n" }, String(count(k)))))),
    sort);
  const shown = booksShown();
  if (!shown.length) { $("bk-grid").replaceChildren(el("p", { class: "muted bk-empty" }, bk.filter === "all" ? "No books yet. Hopper adds them as it reads your reading lists and book pages." : "No books here yet.")); return; }
  $("bk-grid").className = bk.mode === "list" ? "bk-ledger" : "bk-wall";
  $("bk-grid").replaceChildren(...shown.map(bk.mode === "list" ? bookRow : bookTile));
}
function bookTile(b) {
  return el("button", { type: "button", class: "bk-tile", "data-book": b.id, onclick: () => openBook(b) },
    el("span", { class: "bk-c" }, bookCover(b), b.status ? el("span", { class: `bk-tag ${b.status}` }, BOOK_STATUS[b.status]) : null),
    el("span", { class: "bk-t" }, coverTitle(b.title)),
    el("span", { class: "bk-m" }, mentions(b)));
}
function bookRow(b) {
  return el("div", { class: "bk-row", "data-book": b.id },
    el("button", { type: "button", class: "bk-open", onclick: () => openBook(b) },
      bookCover(b, true),
      el("span", { class: "bk-tx" }, el("span", { class: "bk-t" }, b.title),
        el("span", { class: "bk-m" }, [b.author, b.year, mentions(b)].filter(Boolean).join(" · ")))),
    statusSeg(b));
}
function bookLinks(b) {
  const q = enc([coverTitle(b.title), b.author].filter(Boolean).join(" "));
  const ol = b.openlibrary_key ? `https://openlibrary.org${b.openlibrary_key}` : `https://openlibrary.org/search?q=${q}`;
  const lib = b.isbn ? `https://search.worldcat.org/search?q=bn:${enc(b.isbn)}` : `https://search.worldcat.org/search?q=${q}`;
  const shop = `https://uk.bookshop.org/search?keywords=${b.isbn ? enc(b.isbn) : q}`;
  return el("p", { class: "bs-links" },
    el("a", { href: ol, target: "_blank", rel: "noopener" }, "Open Library"),
    el("a", { href: lib, target: "_blank", rel: "noopener" }, "Library"),
    el("a", { href: shop, target: "_blank", rel: "noopener" }, "Bookshop"));
}
function openBook(b) {
  renderBook(b);
  $("book-sheet").hidden = false;
  $("book-sheet").querySelector(".close").focus();
}
// Hopper's two lines on a book: what it is, and how it turns up in the notes. When Hopper isn't sure which book the
// title means, it says so and offers the fix, instead of describing a guess.
function bookBlurb(b) {
  const x = b.blurb;
  if (!x) return [];
  return [
    x.sure ? null : el("p", { class: "bs-doubt" }, "Hopper isn't sure this is the right book", x.doubt ? `: ${x.doubt} ` : ". ",
      el("button", { type: "button", class: "linkish", onclick: () => renderBook(b, true) }, "Not this book")),
    x.about ? el("h3", { class: "bs-h" }, "About") : null,
    x.about ? el("p", { class: "bs-blurb" }, x.about) : null,
    x.why ? el("h3", { class: "bs-h" }, "Why it's in your notes") : null,
    x.why ? el("p", { class: "bs-blurb" }, x.why) : null,
  ].filter(Boolean);
}
function renderBook(b, fixing = false) {
  $("bs-title").textContent = "Book";
  const by = [b.author, b.year].filter(Boolean).join(" · ");
  const fix = fixing ? el("form", { class: "bs-fix", onsubmit: (e) => { e.preventDefault(); fixBook(b, e.currentTarget); } },
    el("label", {}, "Title", el("input", { name: "title", value: b.title, required: true, autocomplete: "off" })),
    el("label", {}, "Author", el("input", { name: "author", value: b.author || "", autocomplete: "off" })),
    el("span", { class: "bs-fix-go" }, el("button", { type: "submit", class: "chip-btn" }, "Save"),
      el("button", { type: "button", class: "linkish", onclick: () => renderBook(b) }, "Cancel"))) : null;
  $("bs-body").replaceChildren(...[
    el("div", { class: "bs-top" }, el("span", { class: "bs-cover" }, bookCover(b)),
      el("div", {}, el("p", { class: "bs-name" }, b.title), by ? el("p", { class: "bs-by muted" }, by) : null, statusSeg(b, () => renderBook(b)), statusNote(b))),
    ...bookBlurb(b),
    el("h3", { class: "bs-h" }, b.notes.length === 1 ? "Mentioned in 1 note" : `Mentioned in ${b.notes.length} notes`),
    el("ul", { class: "bs-notes" }, ...b.notes.map((n) => el("li", {},
      n.locked ? el("span", { class: "muted" }, n.title)
        : el("button", { type: "button", class: "linkish", onclick: () => { closeOverlay("book-sheet"); openNote(n.id); } }, n.title, n.pages ? el("span", { class: "muted" }, " · pages") : null)))),
    el("h3", { class: "bs-h" }, "Find it"),
    bookLinks(b),
    fix ?? el("p", { class: "bs-wrong muted" }, "Wrong book? ",
      el("button", { type: "button", class: "linkish", onclick: () => renderBook(b, true) }, "Not this book"), " · ",
      el("button", { type: "button", class: "linkish", onclick: () => notABook(b) }, "Not a book")),
  ].filter(Boolean));
  if (fixing) $("bs-body").querySelector("input").focus();
}
async function fixBook(b, form) {
  const go = form.querySelector("button[type=submit]");
  go.disabled = true; go.textContent = "Looking it up…";
  try {
    const { book, found } = await api({ action: "book_fix", id: b.id, title: form.title.value.trim(), author: form.author.value.trim() });
    bk.list = bk.list.filter((x) => x.id !== b.id && x.id !== book?.id);
    if (book) { bk.list.push(book); renderBook(book); }
    renderBooks();
    toast(found ? "Book corrected" : "Book corrected; Open Library doesn't know it, so the links search for it");
  } catch (e) { toast(e.message); go.disabled = false; go.textContent = "Save"; }
}
async function notABook(b) {
  try {
    await api({ action: "not_book", id: b.id });
    closeOverlay("book-sheet");
    bk.list = bk.list.filter((x) => x.id !== b.id); renderBooks();
    toast(`${coverTitle(b.title)} is off the board`, { label: "Undo", onclick: async () => {
      try { await api({ action: "not_book", id: b.id, undo: true }); bk.list.push(b); renderBooks(); } catch (e) { toast(e.message); } } });
  } catch (e) { toast(e.message); }
}
$("book-sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeOverlay("book-sheet"); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("book-sheet").hidden) { e.preventDefault(); closeOverlay("book-sheet"); } });

// ---------- book pages ----------
// What hopper-book found: the book (or a question about it), then each page's words with the reader's highlights and
// a Copy button, then other notes from the same book. A book Hopper is unsure of is asked, never stated.
function bookPages(n) {
  const b = n.book;
  if (!b || b.status === "not-pages" || n.locked) return null;
  const live = !n.deleted_at;
  const pages = ownImages(n).filter((i) => i.text);
  return el("section", { class: "from-page book" },
    el("div", { class: "divider" }, "From the book"),
    bookLine(n, b, live),
    ...pages.map((i, k) => bookPage(i, k, pages.length)),
    b.others?.length ? el("div", { class: "bk-others" },
      el("p", { class: "dn-label" }, `More from this book (${b.others.length})`),
      el("ul", {}, b.others.map((o) => el("li", {},
        el("a", { href: `/n/${o.id}`, onclick: (e) => { e.preventDefault(); openNote(o.id); } }, o.title || "Untitled"),
        o.page ? el("span", { class: "muted" }, ` · p. ${o.page}`) : null)))) : null,
    live && ["identified", "confirmed", "ask", "unknown"].includes(b.status)
      ? el("div", { class: "p-unread" }, bookButton(n, "Not book pages", { answer: "not_pages" }, "Marked as not book pages")) : null);
}
function bookTitle(c) {
  const by = [c.author, c.year].filter(Boolean).join(", ");
  return [el("cite", {}, c.title), by ? ` by ${by}` : null, c.edition ? el("span", { class: "muted" }, ` (${c.edition})`) : null].filter(Boolean);
}
function bookLine(n, b, live) {
  if (b.status === "reading") return el("p", { class: "muted" }, "Reading these pages. The words and the book appear here in a few minutes.");
  const page = b.page ? el("span", { class: "muted" }, ` · p. ${b.page}`) : null;
  if (b.status === "confirmed" || b.status === "identified") {
    return el("div", { class: "bk-line" },
      el("p", { class: "bk-title" }, ...bookTitle(b.book), page),
      b.status === "identified" && b.book.basis ? el("p", { class: "muted" }, b.book.basis) : null,
      noteBookStatus(n),
      live && b.status === "identified" ? el("div", { class: "p-unread" },
        bookButton(n, "Not this book", { answer: "no" }, "Noted"), bookButton(n, "Yes, that's it", { answer: "yes" }, "Book confirmed")) : null);
  }
  const c = b.candidates?.[0];
  if (b.status === "ask" && c) {
    return el("div", { class: "bk-line bk-ask" },
      el("p", { class: "bk-title" }, "Is this ", ...bookTitle(c), "?", page),
      c.basis ? el("p", { class: "muted" }, `Hopper isn't sure: ${c.basis.replace(/^./, (x) => x.toLowerCase())}`) : null,
      live ? el("div", { class: "p-unread" }, bookButton(n, "Yes", { answer: "yes", candidate: 0 }, "Book confirmed"),
        bookButton(n, "Not this", { answer: "no" }, "Noted")) : null,
      live ? bookForm(n, "Or type the book") : null);
  }
  return el("div", { class: "bk-line bk-ask" },
    el("p", { class: "bk-title" }, "Which book is this?", page),
    el("p", { class: "muted" }, "Hopper couldn't tell from the pages."),
    live ? bookForm(n, null) : null);
}
// A quiet text button that sends Keith's answer and reopens the note.
function bookButton(n, label, answer, done) {
  const b = el("button", { type: "button", class: "p-act" }, label);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await api({ action: "book", id: n.id, ...answer }); toast(done); return openNote(n.id, false); }
    catch (err) { toast(err.message); b.disabled = false; }
  });
  return b;
}
function bookForm(n, summary) {
  const title = el("input", { type: "text", class: "bk-in", placeholder: "Title", "aria-label": "Book title", autocomplete: "off" });
  const author = el("input", { type: "text", class: "bk-in", placeholder: "Author", "aria-label": "Author", autocomplete: "off" });
  const save = el("button", { type: "submit", class: "p-act" }, "Save book");
  const form = el("form", { class: "bk-form" }, title, author, save);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!title.value.trim()) { title.focus(); return; }
    save.disabled = true;
    try { await api({ action: "book", id: n.id, answer: "set", title: title.value, author: author.value }); toast("Book saved"); return openNote(n.id, false); }
    catch (err) { toast(err.message); save.disabled = false; }
  });
  return summary ? el("details", { class: "dn-more" }, el("summary", {}, summary), form) : form;
}
function bookPage(i, k, count) {
  const label = i.page_label ? (/^\d/.test(i.page_label) ? `Page ${i.page_label}` : i.page_label) : count > 1 ? `Image ${k + 1}` : "The page";
  const copy = el("button", { type: "button", class: "p-act" }, "Copy");
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(i.text); toast("Copied"); } catch { toast("Couldn't copy"); }
  });
  return el("div", { class: "bk-page" },
    el("div", { class: "bk-head" }, el("p", { class: "dn-label" }, label), copy),
    i.highlights?.length ? el("div", { class: "bk-marks" }, el("p", { class: "dn-label" }, "You marked"),
      i.highlights.map((h) => el("blockquote", {}, h))) : null,
    ...String(i.text).split(/\n\s*\n/).map((para) => el("p", { class: "bk-text" }, para.trim())));
}

// HOP-61: what a saved video says, from its transcript (hopper-transcript's summary: a paragraph, then "- " points).
function videoSummary(l) {
  if (!l?.transcript_summary) return null;
  const [lead, ...rest] = String(l.transcript_summary).split(/\n\s*\n/);
  const points = rest.join("\n").split("\n").map((x) => x.replace(/^\s*-\s*/, "").trim()).filter(Boolean);
  return el("div", { class: "v-summary" },
    el("p", { class: "dn-label" }, "What the video says"),
    el("p", {}, lead.trim()),
    points.length ? el("ul", {}, points.map((x) => el("li", {}, x))) : null);
}

// HOP-113 (19 Dec 2026): a shared article keeps its whole text. The note shows its opening, as before, with a button
// that opens the rest in place, one paragraph each, and a button to fold it again.
const PAGE_TEXT_SHOWN = 600;
// HOP-49: an article's own pictures (n.inline_images, each after a paragraph) appear only in the whole text, so a
// picture loads, and costs egress, only when Keith opens it (21 Dec 2026, his pick).
function pageTextBlock(desc, pics = []) {
  if (!desc) return null;
  const full = String(desc).trim();
  if (full.length <= PAGE_TEXT_SHOWN && !pics.length) return el("p", { class: "p-desc" }, full);
  const cut = full.slice(0, PAGE_TEXT_SHOWN);
  const opening = full.length <= PAGE_TEXT_SHOWN ? full : `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[\s.,;:–-]+$/, "")}…`;
  const words = full.split(/\s+/).length.toLocaleString("en-GB");
  const box = el("div", {});
  const more = el("button", { type: "button", class: "p-act" },
    `Read the whole text, ${words} words${pics.length ? `, ${pics.length} ${pics.length === 1 ? "picture" : "pictures"}` : ""}`);
  const less = el("button", { type: "button", class: "p-act" }, "Show less");
  const fold = () => box.replaceChildren(...[el("p", { class: "p-desc" }, opening), more].filter(Boolean));
  const fig = (p) => p.url ? el("figure", { class: "p-fig" },
    el("img", { src: p.url, alt: p.alt || "", loading: "lazy", ...(p.width && p.height ? { width: p.width, height: p.height } : {}) })) : null;
  more.addEventListener("click", () => {
    const paras = full.split(/\n\s*\n/);
    const at = (i) => pics.filter((p) => Math.min(p.after ?? -1, paras.length - 1) === i).map(fig);
    box.replaceChildren(...[...at(-1), ...paras.flatMap((t, i) => [el("p", { class: "p-desc" }, t), ...at(i)]), less].filter(Boolean));
  });
  less.addEventListener("click", fold);
  fold();
  return box;
}

// HOP-50: when Hopper couldn't read a page (the site blocked it, even in a real browser) and has nothing from it, a quiet
// line says so, with Retry and Add screenshot. Feed cards show nothing.
const UNREAD = ["blocked", "error", "timeout"];
function unreadPage(n, l, desc) {
  if (!UNREAD.includes(l.fetch_status) || desc || n.images?.length || n.locked || n.deleted_at) return null;
  const file = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const retry = el("button", { type: "button", class: "p-act" }, "Retry");
  const add = el("button", { type: "button", class: "p-act" }, "Add screenshot");
  retry.addEventListener("click", async () => {
    retry.disabled = add.disabled = true; retry.textContent = "Trying…";
    try {
      const r = await api({ action: "refetch", id: n.id });
      toast(r?.ok ? "Read the page" : "Still couldn't read it");
      if (r?.ok) return openNote(n.id, false);
    } catch (err) { toast(err.message); }
    retry.disabled = add.disabled = false; retry.textContent = "Retry";
  });
  add.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const pics = [...file.files].filter((f) => f.type.startsWith("image/")).slice(0, MAX_IMAGES);
    file.value = "";
    if (!pics.length) return;
    retry.disabled = add.disabled = true; add.textContent = "Adding…";
    try {
      await api({ action: "add_images", id: n.id, images: await Promise.all(pics.map(shrink)) });
      toast("Screenshot added");
      return openNote(n.id, false);
    } catch (err) { toast(err.message); }
    retry.disabled = add.disabled = false; add.textContent = "Add screenshot";
  });
  return el("div", { class: "p-unread" }, el("span", {}, "Couldn't read this page."), retry, add, file);
}

// onStage: the link's video or picture is already shown (on the desktop stage, or leading the note), so it isn't repeated.
function fromPage(n, onStage = false) {
  const l = n.links?.[0];
  if (!l) return null;
  const host = l.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  let media = null;
  // On the desktop gallery a video link already plays on the stage.
  for (const [re, src] of onStage ? [] : VIDEO) {
    const m = l.url.match(re);
    if (m) { media = videoFrame(src(m[1]), l.page_title); break; }
  }
  if (!media && !onStage && l.thumbnail_url && !n.images?.length) {
    media = el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer" },
      el("img", { src: l.thumbnail_url, alt: l.page_title || "", referrerpolicy: "no-referrer" }));
  }
  const desc = l.page_text || (!n.body && n.format === "bookmark" ? n.summary : null);
  // A note can link the same video twice (a share link and the full address): show its summary once.
  const shown = new Set();
  const summaryOnce = (x) => {
    if (!x.transcript_summary || shown.has(x.transcript_summary)) return null;
    shown.add(x.transcript_summary);
    return videoSummary(x);
  };
  return el("section", { class: "from-page" },
    el("div", { class: "divider" }, "From the page"),
    media,
    el("a", { class: "p-link", href: l.url, title: l.url, target: "_blank", rel: "noopener noreferrer" }, l.page_title || shortUrl(l.url), " ↗"),
    el("span", { class: "p-host" }, host, priceText(l.price) ? ` · ${priceText(l.price)}${l.price.read_at ? ` on ${fmtDate(l.price.read_at)}` : ""}` : null),
    pageTextBlock(desc, l.page_text ? n.inline_images || [] : []),
    unreadPage(n, l, desc),
    summaryOnce(l),
    ...n.links.slice(1).flatMap((x) => [el("a", { class: "p-link", href: x.url, title: x.url, target: "_blank", rel: "noopener noreferrer" }, x.page_title || shortUrl(x.url), " ↗"),
      summaryOnce(x)]));
}

// ---------- desktop gallery (4 Dec 2026) ----------
// On wide screens a note with pictures, or a video link, opens as a spread: pictures (or the video's player) on a dark
// stage left of the note, with a thumbnail strip, zoom and a loupe; notes like it sit on a board under the spread.
// Keith picked "More like this below, plus a Same look button" from four options (thread "Design a desktop gallery
// view for notes"). Notes with captured pages keep the one-column view, as do phones and narrow windows.
const wideView = matchMedia("(min-width: 1000px)");
const gal = { n: null, imgs: [], i: 0, z: { s: 1, x: 0, y: 0, fit: 1 }, loupe: false, related: [], look: null, mode: "topic" };
const zoomed = () => gal.z.s > gal.z.fit + 0.001;
// A YouTube or Vimeo link plays on the stage when the note has no pictures of its own (Keith, 4 Dec: a video note
// flashed the spread and then fell back to one column).
function videoEmbed(n) {
  const l = n.links?.[0];
  if (!l || hasPages(n)) return null;
  for (const [re, src] of VIDEO) { const m = l.url.match(re); if (m) return src(m[1]); }
  return null;
}
const stageVideo = (n) => (topImages(n).length ? null : videoEmbed(n));
const galleryFor = (n) => wideView.matches && !n.locked && (topImages(n).length > 0 || !!videoEmbed(n));
// Before the note loads, whether the tapped card will open as a spread: its picture is one of the note's own (a
// stored picture, not a page screenshot or a link's preview), or it is a video link.
const SIGNED_OWN = /\/object\/sign\/hopper-images\/(?!shot\/)/;
const cardSpreads = (c, src) => wideView.matches && !!c && !c.classList.contains("locked") && (!!c.querySelector(".k-video") || SIGNED_OWN.test(src || ""));
function setGallery(on) {
  $("detail").classList.toggle("gallery", on);
  $("detail").classList.remove("focus");
  $("s-focus").setAttribute("aria-pressed", "false");
  $("d-stage").hidden = !on;
  // The More like this line keeps its place while the note loads, so the panel doesn't shift when it fills in.
  $("d-more-link").hidden = !on; $("d-more-link").classList.add("empty");
  if (!on) { $("d-related").hidden = true; gal.n = null; }
}
// While the note loads: the tapped card's picture on the stage, so the expand lands on it.
function stageSkeleton(src) {
  setGallery(true);
  gal.n = null; gal.imgs = [{ url: src }]; gal.i = 0; $("s-thumbs").replaceChildren();
  $("d-related").hidden = true; $("detail").scrollTop = 0;
  stageShow(0);
}
function galleryOpen(n, related) {
  gal.n = n; gal.imgs = topImages(n); gal.related = related || []; gal.look = null; gal.mode = "topic";
  const emb = stageVideo(n);
  if (emb) gal.imgs = [{ embed: emb, url: n.links[0].thumbnail_url || "", caption: n.links[0].page_title || "Video" }];
  $("s-thumbs").replaceChildren(...(gal.imgs.length > 1 ? gal.imgs.map((im, k) => el("button", { "aria-label": `Picture ${k + 1}`, onclick: () => stageShow(k) },
    el("img", { src: im.url, alt: "" }))) : []));
  stageShow(0);
  // More like this: the panel's foot says how many, with three little pictures, and the board waits under the spread.
  const has = gal.related.length > 0;
  $("d-related").hidden = !has; $("d-more-link").classList.toggle("empty", !has);
  if (has) {
    $("dm-label").textContent = `More like this · ${gal.related.length}`;
    $("dm-peek").replaceChildren(...gal.related.filter((r) => r.image).slice(0, 3).map((r) => el("img", { src: r.image, alt: "" })), " ↓");
    relatedBoard("topic");
  }
  $("detail").scrollTop = 0;
}
async function relatedBoard(mode) {
  gal.mode = mode;
  document.querySelectorAll("#d-related [data-look]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.look === mode)));
  $("dr-title").textContent = mode === "look" ? "Same look as this picture" : "More like this";
  const board = $("dr-board"), n = gal.n;
  if (mode === "topic") return board.replaceChildren(...gal.related.map(card));
  if (!gal.look) {
    board.replaceChildren(el("p", { class: "muted" }, "Finding pictures that look like this…"));
    try {
      const img = gal.imgs[gal.i];
      gal.look = (await api({ action: "same_look", id: n.id, image_id: img?.id || null })).notes || [];
    } catch (e) { board.replaceChildren(el("p", { class: "muted" }, e.message)); return; }
    if (gal.n !== n || gal.mode !== "look") return; // moved on while it loaded
  }
  board.replaceChildren(...(gal.look.length ? gal.look.map(card) : [el("p", { class: "muted" }, "Nothing else in your Hopper looks close to this yet.")]));
}
function showRelated(mode) {
  if (!gal.n) return;
  $("d-related").hidden = false;
  relatedBoard(mode);
  $("detail").scrollTo({ top: $("d-related").offsetTop - 24, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
$("d-more-link").addEventListener("click", () => showRelated(gal.mode));
document.querySelectorAll("#d-related [data-look]").forEach((b) => b.addEventListener("click", () => relatedBoard(b.dataset.look)));
$("s-same").addEventListener("click", () => { gal.look = null; showRelated("look"); });

function stageShow(i) {
  const view = $("s-view"), n = gal.imgs.length;
  gal.i = (i + n) % n; const im = gal.imgs[gal.i];
  view.querySelector("video, iframe")?.remove();
  const img = $("s-img");
  const video = im.embed ? el("iframe", { src: im.embed, title: im.caption || "Video",
      allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
      allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin" })
    : im.video?.url ? clip(im) : null;
  view.classList.toggle("is-video", !!video);
  img.hidden = !!video || !im.url;
  // The same file under a fresh signature is left alone, so the loading view's picture doesn't blink.
  const same = (u) => (u || "").split("?")[0];
  if (video) view.prepend(video); else if (im.url && same(img.src) !== same(im.url)) {
    // A new picture stays hidden until it is fitted, so it never flashes at full size or at the last one's place.
    img.style.visibility = "hidden"; img.removeAttribute("width"); img.removeAttribute("height"); img.src = im.url;
  }
  $("s-zoom").hidden = !!video;
  $("s-count").textContent = `${gal.i + 1} of ${n}`; $("s-count").hidden = n < 2;
  $("s-prev").hidden = $("s-next").hidden = n < 2;
  [...$("s-thumbs").children].forEach((b, k) => b.setAttribute("aria-current", String(k === gal.i)));
  // The stage stays one dark ground for every picture (Keith, 4 Dec); the swatches copy their hex code.
  const sw = im.swatches || [];
  $("s-swatches").replaceChildren(...sw.map((c) => el("button", { style: `background:${c.hex}`, title: `Copy ${c.hex}`, "aria-label": `Copy colour ${c.hex}`,
    onclick: () => copyHex(c.hex) })));
  $("s-look").hidden = !sw.length || !gal.n;
  $("s-loupe").style.backgroundImage = video || !im.url ? "" : `url("${im.url}")`;
  if (im.url) $("s-map").querySelector("img").src = im.url;
  // Picture actions for Keith's own pictures (Replace, Remove, Add image) sit at the top of the panel.
  const acts = $("s-acts");
  if (acts && gal.n) acts.replaceChildren(...[imageActions(gal.n, im), im.embed ? null : addImageButton(gal.n)].filter(Boolean));
  gal.loupe && setLoupe(false);
  if (video || !im.url) return;
  const fitNow = () => { if (gal.imgs[gal.i] === im) zoomFit(false); };
  if (img.complete && img.naturalWidth) fitNow(); else img.onload = fitNow;
}
function addImageButton(n) {
  const room = !n.deleted_at && ownImages(n).length < MAX_IMAGES;
  return room ? el("div", { class: "img-acts" }, pickButton("Add image", true, async (pics) => {
    await api({ action: "add_images", id: n.id, images: await Promise.all(pics.slice(0, MAX_IMAGES - ownImages(n).length).map(shrink)) });
    return pics.length > 1 ? "Images added" : "Image added";
  })) : null;
}

// Zoom. The picture is laid out at its natural size and scaled with a transform; s is the scale, x and y its offset.
function zoomApply(glide) {
  const img = $("s-img"), r = $("s-view").getBoundingClientRect(), z = gal.z;
  const w = img.naturalWidth * z.s, h = img.naturalHeight * z.s;
  z.x = w <= r.width ? (r.width - w) / 2 : Math.min(0, Math.max(r.width - w, z.x));
  z.y = h <= r.height ? (r.height - h) / 2 : Math.min(0, Math.max(r.height - h, z.y));
  img.classList.toggle("glide", !!glide);
  img.style.visibility = "";
  img.style.transform = `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
  $("s-view").classList.toggle("zoomed", zoomed());
  $("s-pct").textContent = `${Math.round(z.s * 100)}%`;
  if (zoomed()) {
    const k = 120 / w;
    $("s-map").querySelector("i").style.cssText = `left:${-z.x * k}px;top:${-z.y * k}px;width:${Math.min(r.width, w) * k}px;height:${Math.min(r.height, h) * k}px`;
  }
}
function zoomFit(glide) {
  const img = $("s-img"), r = $("s-view").getBoundingClientRect(), pad = 32;
  if (!img.naturalWidth) return;
  // The stage can still be hidden when the loading view sets its picture (the note view shows a moment later):
  // the picture stays hidden and is fitted on the next frame, so it never shows at full size first (Keith, 4 Dec).
  if (!r.width) { img.style.visibility = "hidden"; if (!zoomFit.waiting) zoomFit.waiting = requestAnimationFrame(() => { zoomFit.waiting = 0; zoomFit(glide); }); return; }
  gal.z = { s: 0, x: 0, y: 0, fit: Math.min((r.width - 2 * pad) / img.naturalWidth, (r.height - 2 * pad) / img.naturalHeight, 1) };
  gal.z.s = gal.z.fit; zoomApply(glide);
}
function zoomAt(s, cx, cy, glide) {
  const z = gal.z; s = Math.max(z.fit, Math.min(s, 4));
  const px = (cx - z.x) / z.s, py = (cy - z.y) / z.s;
  z.s = s; z.x = cx - px * s; z.y = cy - py * s; zoomApply(glide);
}
const zoomCentre = (f) => { const r = $("s-view").getBoundingClientRect(); zoomAt(gal.z.s * f, r.width / 2, r.height / 2, true); };
function setLoupe(on) {
  gal.loupe = on; $("s-loupe-btn").setAttribute("aria-pressed", String(on));
  $("s-view").classList.toggle("looping", on); if (!on) { $("s-loupe").classList.remove("on"); $("s-view").classList.remove("lens"); }
}
function moveLoupe(e) {
  const img = $("s-img"), r = $("s-view").getBoundingClientRect(), z = gal.z;
  const x = e.clientX - r.left, y = e.clientY - r.top, L = Math.max(3 * z.s, 1.5), R = 120;
  // Only over the picture itself: over the controls, or the dark round it, the pointer shows as usual.
  const inside = x > z.x && y > z.y && x < z.x + img.naturalWidth * z.s && y < z.y + img.naturalHeight * z.s
    && !e.target.closest?.("button, .s-zoom, .s-look, .s-thumbs");
  $("s-loupe").classList.toggle("on", inside); $("s-view").classList.toggle("lens", inside); if (!inside) return;
  Object.assign($("s-loupe").style, { left: `${x}px`, top: `${y}px`, backgroundSize: `${img.naturalWidth * L}px ${img.naturalHeight * L}px`,
    backgroundPosition: `${R - ((x - z.x) / z.s) * L}px ${R - ((y - z.y) / z.s) * L}px` });
}
(function stageInput() {
  const view = $("s-view"), video = () => view.classList.contains("is-video");
  // A trackpad pinch arrives as a wheel with ctrlKey; a plain wheel pans a zoomed picture, or scrolls the page.
  view.addEventListener("wheel", (e) => {
    if (video()) return;
    const r = view.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(gal.z.s * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); }
    else if (zoomed()) { e.preventDefault(); gal.z.x -= e.deltaX; gal.z.y -= e.deltaY; zoomApply(); }
  }, { passive: false });
  let drag = null;
  view.addEventListener("pointerdown", (e) => {
    if (e.button || video() || e.target.closest("button, .s-zoom")) return;
    drag = { x: e.clientX, y: e.clientY, zx: gal.z.x, zy: gal.z.y, moved: false };
  });
  addEventListener("pointermove", (e) => {
    if (gal.loupe && !video()) moveLoupe(e);
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.moved && zoomed()) { view.classList.add("dragging"); gal.z.x = drag.zx + dx; gal.z.y = drag.zy + dy; zoomApply(); }
  });
  addEventListener("pointerup", (e) => {
    // A click (no drag) zooms to actual pixels where it landed, or back to fit.
    if (drag && !drag.moved && !gal.loupe && view.contains(e.target)) {
      const r = view.getBoundingClientRect();
      if (zoomed()) zoomFit(true); else zoomAt(Math.max(1, gal.z.fit * 2), e.clientX - r.left, e.clientY - r.top, true);
    }
    drag = null; view.classList.remove("dragging");
  });
  $("s-in").addEventListener("click", () => zoomCentre(1.5));
  $("s-out").addEventListener("click", () => zoomCentre(1 / 1.5));
  $("s-fit").addEventListener("click", () => zoomFit(true));
  $("s-loupe-btn").addEventListener("click", () => setLoupe(!gal.loupe));
  $("s-focus").addEventListener("click", () => {
    const on = $("detail").classList.toggle("focus");
    $("s-focus").setAttribute("aria-pressed", String(on));
    requestAnimationFrame(() => zoomFit(false));
  });
  $("s-prev").addEventListener("click", () => stageShow(gal.i - 1));
  $("s-next").addEventListener("click", () => stageShow(gal.i + 1));
  // Keys, while a spread is open and nothing is being typed: arrows step through the pictures, + - 0 zoom,
  // F hides the note, Z held shows the loupe, Escape fits a zoomed picture (or brings the note back).
  const live = (e) => !$("detail").hidden && $("detail").classList.contains("gallery") && !e.target.closest?.("input, textarea, select, [contenteditable]");
  addEventListener("keydown", (e) => {
    if (!live(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = { ArrowRight: () => stageShow(gal.i + 1), ArrowLeft: () => stageShow(gal.i - 1), "+": () => zoomCentre(1.5), "=": () => zoomCentre(1.5),
      "-": () => zoomCentre(1 / 1.5), "0": () => zoomFit(true), f: () => $("s-focus").click(),
      z: () => !e.repeat && setLoupe(true),
      Escape: () => zoomed() ? zoomFit(true) : $("detail").classList.contains("focus") ? $("s-focus").click() : null }[e.key];
    // One picture, or Shift held: the arrows move between notes instead (swipeNotes).
    if (e.key.startsWith("Arrow") && (e.shiftKey || gal.imgs.length < 2)) return;
    if (k) { e.preventDefault(); k(); }
  });
  addEventListener("keyup", (e) => { if (e.key === "z" && gal.loupe) setLoupe(false); });
  addEventListener("resize", () => { if (!$("d-stage").hidden) zoomFit(false); });
  // Crossing the width line with a note open reopens it in the other layout.
  wideView.addEventListener("change", () => { if (!$("detail").hidden && state.note) openNote(state.note.id, false); });
})();

// ---------- tap to expand ----------
// A tapped card grows into the note view, App Store style: a view transition morphs the card's box into the sheet
// (named note-card) and its picture into the picture at the top of the note (note-hero). Closing plays it backwards
// into the same card if it is still on the board. Off under reduced motion and where the browser lacks view
// transitions; the sheet then slides up as before.
const canMorph = () => !!document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
const name = (e, n) => { if (e) e.style.viewTransitionName = n; };
function morph(closing, from, to, update) {
  name(from.box, "note-card"); name(from.hero, "note-hero");
  document.documentElement.classList.add("morphing"); document.documentElement.classList.toggle("morph-close", closing);
  const vt = document.startViewTransition(() => {
    name(from.box, ""); name(from.hero, "");
    update();
    const t = to(); name(t.box, "note-card"); name(t.hero, "note-hero");
    morph.last = t;
  });
  vt.finished.finally(() => {
    name(morph.last?.box, ""); name(morph.last?.hero, "");
    document.documentElement.classList.remove("morphing", "morph-close");
  });
  return vt;
}
const cardParts = (c) => ({ box: c, hero: c.querySelector(".c-media img") });
const sheetParts = () => ({ box: $("d-sheet"), hero: $("d-stage").hidden ? $("d-body").querySelector(".d-images img") : $("s-img") });

// What the note view shows while the note loads: the tapped card's picture where the note's will be (so the
// expand lands on it), then skeleton lines for the title and text.
function detailSkeleton(from) {
  const src = from?.querySelector(".c-media img")?.src;
  // Desktop gallery: when the card will open as a spread, its picture goes on the stage and the panel shows the
  // skeleton lines, so the loading view already has the spread's layout.
  if (cardSpreads(from, src)) { stageSkeleton(src); return [el("div", { class: "d-skel", "aria-hidden": "true" },
    el("div", { class: "sk-line title" }), el("div", { class: "sk-line" }), el("div", { class: "sk-line" }), el("div", { class: "sk-line short" }))]; }
  setGallery(false);
  return [
    src ? el("div", { class: "d-images" }, el("figure", { class: "d-img" }, el("img", { src, alt: "" }))) : null,
    el("div", { class: "d-skel", "aria-hidden": "true" },
      el("div", { class: "sk-line title" }), el("div", { class: "sk-line" }), el("div", { class: "sk-line" }), el("div", { class: "sk-line short" })),
  ].filter(Boolean);
}

// The loading view already shows the tapped card's picture at the top. When the note's first picture is the same one
// (a signed address differs only in its token), it takes the address already loaded, so it is drawn at once at its
// size and nothing below it moves.
const picPath = (u) => { try { return new URL(u, location.href).pathname; } catch { return u; } };
function keepLoaded(body, top) {
  const was = body.querySelector(".d-images img"), now = top?.querySelector?.("img");
  if (was?.complete && was.naturalWidth && now && picPath(was.src) === picPath(now.src)) {
    now.src = was.src;
    if (!now.getAttribute("width")) { now.width = was.naturalWidth; now.height = was.naturalHeight; }
  }
}

// A note starts loading when a finger or button goes down on its card, not when the tap ends (9 Dec 2026, Keith:
// notes took ~2 s to open). The open uses that load if it began in the last few seconds.
const noteAhead = new Map();
function loadAhead(id) {
  const was = noteAhead.get(id);
  if (was && Date.now() - was.at < 5000) return;
  const p = api({ action: "note", id }); p.catch(() => {});
  noteAhead.set(id, { p, at: Date.now() });
}
function noteLoad(id) {
  const was = noteAhead.get(id); noteAhead.delete(id);
  return was && Date.now() - was.at < 5000 ? was.p : api({ action: "note", id });
}

// HOP-46: the notes either side of the open one, in the list it was opened from: the board behind it (pinned first,
// then the feed in time order, whatever column a card fell in), or the related notes it was tapped among.
let openId = null, noteTurn = 0, amongRelated = null;
const inOrder = (box) => [...box.querySelectorAll(".card[data-id]")].sort((a, b) => (a.dataset.seq || 0) - (b.dataset.seq || 0)).map((c) => c.dataset.id);
function neighbours() {
  const ids = amongRelated?.includes(openId) ? amongRelated
    : [...new Set([...($("pinned-wrap").hidden ? [] : inOrder($("pinned"))), ...inOrder($("feed"))])];
  const i = ids.indexOf(openId);
  if (i < 0) return {};
  if (ids !== amongRelated && i > ids.length - 6) loadMore(); // close to the end: bring the next batch in time
  return { prev: ids[i - 1], next: ids[i + 1] };
}
// Moves the open note on to its neighbour. The address follows, but Back still closes the note rather than walking
// back through every note swiped past, and the board behind keeps the note's card in view.
async function stepNote(id) {
  await flushSave();
  if (Object.keys(pending).length && navigator.onLine) return false; // not saved, and the note says so: stay on it
  history.replaceState(history.state?.note ? { ...history.state, note: id } : history.state, "", `/n/${id}`);
  const c = document.querySelector(`#pinned .card[data-id="${id}"], #feed .card[data-id="${id}"]`);
  const r = c?.getBoundingClientRect();
  if (r && (r.bottom < 0 || r.top > innerHeight)) c.scrollIntoView({ block: "center", behavior: "instant" });
  openNote(id, false, c, true);
  return true;
}

async function openNote(id, push = true, from = null, stepping = false) {
  const turn = ++noteTurn; // only the latest note asked for may fill the view
  openId = id;
  if (from && !stepping) { const list = from.closest(".related, .dr-board"); amongRelated = list ? inOrder(list) : null; }
  if (push) { history.pushState({ note: id }, "", `/n/${id}`); track("note_open", { note_id: id }); } // HOP-63: a tap on a card
  // A card inside the note view (Related) opens in place; only a card on the board expands.
  // The tapped card still says what the loading view should look like (a spread or one column).
  const peek = from;
  if (from && (from.closest("#detail") || !$("detail").hidden)) from = null;
  const body = $("d-body");
  const show = () => {
    state.note = null; pending = {};
    body.replaceChildren(...detailSkeleton(peek));
    setEditorChrome(null); $("d-meta").textContent = "";
    $("d-colours").hidden = true; $("d-menu").hidden = true;
    $("d-sheet").style.transform = ""; $("d-sheet").style.transition = ""; $("detail").style.backgroundColor = "";
    $("d-sheet").classList.remove("risen"); $("detail").hidden = false; document.body.style.overflow = "hidden"; feedClips();
    // The open note is modal (jury, 8 Dec 2026): the page behind it takes no focus, and focus starts on Back.
    if (!$("home").inert) { state.focusBack = document.activeElement; $("home").inert = true; }
    const back = [$("detail-close"), $("d-back")].find((b) => b.offsetParent);
    back?.focus({ preventScroll: true });
  };
  // The note's content waits for the expand to finish, so nothing swaps under the moving picture.
  const settled = from && canMorph() ? morph(false, cardParts(from), sheetParts, show).finished.catch(() => {}) : (show(), null);
  try {
    const [{ note: n, related }] = await Promise.all([noteLoad(id), settled]);
    if (turn !== noteTurn) return;
    state.note = n; state.tagEdit = false; n.title0 = n.title || "";
    setEditorChrome(n);
    const binBar = n.deleted_at ? binBanner(n) : null;
    const spread = galleryFor(n);
    if (spread !== !$("d-stage").hidden) setGallery(spread);
    if (n.locked) {
      body.replaceChildren(...[
        binBar,
        el("h1", {}, inlineIcon("lock", "Locked"), n.title || "Locked note"),
        n.deleted_at ? null : el("p", { class: "muted" }, n.user_locked ? "You locked this note. Tap the lock below to unlock it."
          : n.can_unlock ? `The safety check locked this note${n.lock_reason ? ` (${n.lock_reason})` : ""}. If that's wrong, tap the lock below to unlock it.`
          : "The safety check locked this note. It opens with your master password, which comes in a later build."),
      ].filter(Boolean));
      return;
    }
    const title = el("textarea", { class: "quiet title", rows: 1, placeholder: (!n.title && n.display_title) || "Title" });
    title.value = n.title || "";
    title.addEventListener("input", () => { autosize(title); queueSave({ title: title.value }); });
    title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); bodyBox.focus(); } });
    const bodyBox = el("textarea", { class: `quiet body ${n.format === "quote" ? "quote" : ""}`, rows: 3, placeholder: "Note" });
    bodyBox.value = n.body || "";
    bodyBox.addEventListener("input", () => { autosize(bodyBox); queueSave({ body: bodyBox.value }); });
    // A List note with no words yet opens as an empty checklist (HOP-97).
    const hasList = (Array.isArray(n.list_items) && n.list_items.length) || (n.format === "list" && !n.body && !n.deleted_at);
    // A List note written as lines (the tagger calls many notes lists) can become a checklist in one tap.
    const toChecklist = n.format === "list" && !hasList && n.body && !n.deleted_at
      ? el("button", { type: "button", class: "cl-convert", onclick: () => makeChecklist(n, bodyBox.value) }, inlineIcon("checklist"), "Make these lines a checklist") : null;
    if (n.deleted_at) { title.readOnly = true; bodyBox.readOnly = true; }
    const lead = spread ? null : leadMedia(n);
    const top = spread ? el("div", { id: "s-acts", class: "s-acts" }) : (imageBlock(n) || lead);
    keepLoaded(body, top);
    body.replaceChildren(...[
      binBar,
      top,
      setRead(n),
      designNotes(n),
      title,
      n.deleted_at ? null : Object.assign(chipsFor(n), { id: "d-chips" }),
      n.why_saved ? el("p", { class: "why-line" }, n.why_saved) : null,
      hasList ? checklistEditor(n.list_items, (list_items) => queueSave({ list_items }), { readOnly: !!n.deleted_at }) : null,
      (!hasList || n.body) ? bodyBox : null,
      toChecklist,
      // Book pages: the book and each page's words, after Keith's own note.
      bookPages(n),
      // Book lists: the books a list names, each with its cover and where to find it.
      bookListShelf(n),
      // Captured pages after Keith's own note: each is long, and his title, tags and why-saved line come first.
      ...capturedPages(n),
      otherImages(n),
      fromPage(n, !!lead || (spread && !!stageVideo(n))),
      throughSteps(n),
      !spread && related?.length ? el("h3", {}, "Related in your Hopper") : null,
      !spread && related?.length ? el("div", { class: "related" }, related.map(card)) : null,
    ].filter(Boolean));
    if (spread) galleryOpen(n, related);
    requestAnimationFrame(() => { autosize(title); autosize(bodyBox); });
    $("d-body").scrollTop = 0; $("d-sheet").classList.remove("risen");
  } catch (e) { if (turn === noteTurn) body.replaceChildren(el("p", { class: "muted" }, e.message)); }
}

async function closeDetail() {
  noteTurn++;
  const id = state.note?.id ?? openId;
  await flushSave();
  const hide = () => {
    $("detail").hidden = true; document.body.style.overflow = ""; state.note = null; feedClips();
    $("d-colours").hidden = true; $("d-menu").hidden = true;
    $("home").inert = false; state.focusBack?.focus?.({ preventScroll: true }); state.focusBack = null;
    if (studyOn()) study.refresh(); // its reason, question or filing may have changed in the note
  };
  // Back into the card it came from, if that card is on the board and in view. A sheet already pulled down
  // has left on its own, so it just closes.
  const c = id && [...document.querySelectorAll("#feed .card, #pinned .card")].find((x) => x.dataset.id === id);
  const r = c?.getBoundingClientRect();
  const inView = r && r.bottom > 0 && r.top < innerHeight;
  if (inView && canMorph() && !$("d-sheet").style.transform) morph(true, sheetParts(), () => cardParts(c), hide);
  else hide();
}
$("detail-close").addEventListener("click", () => history.state?.note ? history.back() : (closeDetail(), history.replaceState({}, "", "/")));
$("detail").addEventListener("click", (e) => { if (e.target.id === "detail") $("detail-close").click(); });

// Phone: scrolling down into a note lifts its card to the top of the screen; back at the very top it settles down
// again. A note with too little to scroll stays put, or lifting it would scroll it back to the top and drop it again.
(function riseOnScroll() {
  const sheet = $("d-sheet"), body = $("d-body"), phone = matchMedia("(max-width: 759px)");
  body.addEventListener("scroll", () => {
    if (!phone.matches || sheet.classList.contains("pulling")) return;
    const risen = sheet.classList.contains("risen");
    if (!risen && body.scrollTop > 24) {
      const gap = innerHeight - sheet.offsetHeight;
      if (body.scrollHeight - body.clientHeight > gap + 48) sheet.classList.add("risen");
    } else if (risen && body.scrollTop <= 0) sheet.classList.remove("risen");
  }, { passive: true });
})();

// Pull down to dismiss (touch screens): with the note scrolled to the top, keep dragging down and the sheet
// follows your finger; let go past a short distance, or flick, and it closes. Otherwise it springs back.
(function pullToDismiss() {
  const sheet = $("d-sheet"), body = $("d-body"), overlay = $("detail");
  let y0 = null, x0 = 0, dy = 0, t0 = 0, pulling = false;
  // Under reduced motion the sheet still follows the finger (that is the finger's own movement), but it settles or
  // leaves at once instead of gliding.
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const springBack = () => {
    sheet.style.transition = still() ? "none" : "transform var(--dur-exit) var(--ease-sheet)";
    sheet.style.transform = ""; overlay.style.backgroundColor = "";
    setTimeout(() => (sheet.style.transition = ""), 220);
  };
  sheet.addEventListener("touchstart", (e) => {
    y0 = null;
    if (e.touches.length !== 1 || body.scrollTop > 0 || e.target.closest(".pop, .pg-whole, img.zoomed")) return;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; t0 = Date.now(); pulling = false;
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    if (e.touches.length > 1 && !pulling) { y0 = null; return; } // a second finger: a pinch, not a pull
    dy = e.touches[0].clientY - y0;
    if (!pulling) {
      const dx = Math.abs(e.touches[0].clientX - x0);
      if (dx > 10 && dx > Math.abs(dy) * 1.5) { y0 = null; return; } // sideways: a swipe to the next note (HOP-46)
      if (dy < 0 || body.scrollTop > 0) { y0 = null; return; } // scrolling up into the note: leave it alone
      // From the very first downward move, take the gesture away from the browser so the note
      // never scrolls (or bounces) underneath while the sheet is moving.
      if (dy < 3) return; // ignore a jitter, so an upward scroll that starts with one still scrolls
      e.preventDefault();
      if (dy < 6) return;
      pulling = true; sheet.style.transition = "none"; sheet.classList.add("pulling");
      if (document.activeElement?.blur) document.activeElement.blur(); // drop the keyboard while pulling
    }
    e.preventDefault();
    const d = Math.max(0, dy - 6);
    sheet.style.transform = `translateY(${d}px)`;
    overlay.style.backgroundColor = `rgba(0,0,0,${(0.4 * Math.max(0, 1 - d / 450)).toFixed(3)})`;
  }, { passive: false });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    if (!pulling) return;
    pulling = false; sheet.classList.remove("pulling");
    const flick = dy / Math.max(1, Date.now() - t0) > 0.6;
    if (dy > 120 || (flick && dy > 40)) {
      if (still()) return $("detail-close").click(); // closing saves any pending edits
      sheet.style.transition = "transform var(--dur-exit) var(--ease-out)"; // leaving: fast start, no ease-in lag
      sheet.style.transform = "translateY(100%)";
      setTimeout(() => $("detail-close").click(), 190); // closing saves any pending edits
    } else springBack();
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
})();

// Swipe sideways to the next or previous note (HOP-46, touch screens): the note follows the finger, and past a third of
// the width, or on a flick, it leaves and its neighbour comes in from the other side. Left goes on to the next (older)
// note, right back to the one before; at either end it only gives a little. It starts away from the screen's edges,
// which are Android's back gesture, and never on something that uses the sideways drag itself.
(function swipeNotes() {
  const sheet = $("d-sheet"), body = $("d-body"), EDGE = 40;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let g = null, moving = false;
  const slides = (t) => { // inside something that scrolls sideways
    for (let e = t; e && e !== body; e = e.parentElement)
      if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
    return false;
  };
  const glide = (x, dur, ease) => new Promise((done) => {
    if (still()) { body.style.transition = "none"; body.style.transform = x ? `translateX(${x}px)` : ""; return done(); }
    body.style.transition = `transform var(${dur}) var(${ease})`; body.style.transform = `translateX(${x}px)`;
    setTimeout(done, 1000 * parseFloat(getComputedStyle(body).transitionDuration));
  });
  const settle = () => { body.style.transition = ""; body.style.transform = ""; sheet.classList.remove("swiping"); };
  sheet.addEventListener("touchstart", (e) => {
    if (g?.sideways) { g = null; glide(0, "--dur-exit", "--ease-sheet").then(settle); return; } // a second finger: let go
    g = null;
    const t = e.touches[0], el0 = e.target;
    if (moving || e.touches.length !== 1 || !el0.closest("#d-body") || !$("d-stage").hidden) return;
    if (t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
    if (el0.closest("video, iframe, img.zoomed, input, select, .pg-whole") || slides(el0)) return;
    if (el0 === document.activeElement && el0.matches("textarea")) return; // writing: the drag may be moving the cursor
    g = { x: t.clientX, y: t.clientY, dx: 0, t: Date.now(), sideways: false };
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (!g) return;
    if (e.touches.length > 1 && !g.sideways) { g = null; return; }
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.sideways) {
      if (sheet.classList.contains("pulling") || Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { g = null; return; }
      if (Math.abs(dx) <= 10 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      Object.assign(g, neighbours(), { sideways: true });
      if (dx < 0 ? g.next : g.prev) loadAhead(dx < 0 ? g.next : g.prev);
      document.activeElement?.blur?.();
      body.style.transition = "none"; sheet.classList.add("swiping");
    }
    if (e.cancelable) e.preventDefault();
    g.dx = dx;
    body.style.transform = `translateX(${(dx < 0 ? g.next : g.prev) ? dx : dx * 0.2}px)`;
  }, { passive: false });
  const end = async (e) => {
    const was = g; g = null;
    if (!was?.sideways) return;
    const to = was.dx < 0 ? was.next : was.prev, way = was.dx < 0 ? -1 : 1, far = Math.abs(was.dx);
    const flick = far / Math.max(1, Date.now() - was.t) > 0.5 && far > 40;
    if (e.type === "touchcancel" || !to || !(far > innerWidth / 3 || flick)) { await glide(0, "--dur-exit", "--ease-sheet"); if (!g?.sideways) settle(); return; }
    moving = true;
    await glide(way * innerWidth, "--dur-state", "--ease-out");
    // The note may have been closed while it slid away (Back pressed): leave it closed.
    if (!$("detail").hidden && await stepNote(to)) {
      body.style.transition = "none"; body.style.transform = `translateX(${-way * innerWidth}px)`;
      body.getBoundingClientRect(); // the new note starts from the far side
    }
    await glide(0, "--dur-enter", "--ease-sheet");
    settle(); moving = false;
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
  // Computer: the arrow keys do the same. In the gallery they step through a note's pictures when it has several, and
  // Shift with an arrow always moves between notes.
  addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if ($("detail").hidden || !$("viewer").hidden || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if ([...document.querySelectorAll(".overlay:not([hidden])")].some((o) => o.id !== "detail")) return;
    if (!e.shiftKey && !$("d-stage").hidden && gal.imgs.length > 1) return;
    e.preventDefault();
    const to = neighbours()[e.key === "ArrowRight" ? "next" : "prev"];
    if (to) stepNote(to);
  });
})();

// Pinch to zoom an image in the note view (Keith's pick: it stays zoomed). Two fingers zoom it, from 1x to 4x,
// about the point between them, and it stays zoomed when they lift. One finger then drags it around inside its own
// frame, never past its edges. A double tap, or pinching back below 1x, settles it back to fit. Images that aren't
// zoomed scroll and pull the sheet down as before; touch-action in style.css hands pinches to this code instead of
// zooming the whole page. Under reduced motion it still follows the fingers but settles without the glide.
// Touch on pictures. In a note (Keith picked stay-zoomed, 26 Nov): two fingers zoom a picture 1x to 4x about the
// point between them and it stays zoomed, clipped to its own box; one finger drags a zoomed picture; a double tap on a
// zoomed picture fits it again, and a double tap on a picture at rest opens it full screen (Keith, 7 Dec 2026). Full
// screen: the same pinch and drag, unclipped; a double tap zooms in at the tap and back; a swipe sideways steps
// through the note's pictures and a swipe down closes, both only while the picture is at rest.
function touchZoom(box, { clip, eligible, doubleTap, swipe }) {
  const zoom = new WeakMap(); // img -> { s, x, y }
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let img = null, g = null, lastTap = null, tap = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => t.length > 1 ? { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 } : { x: t[0].clientX, y: t[0].clientY };
  const get = (e) => zoom.get(e) || { s: 1, x: 0, y: 0 };
  const apply = (e, z, glide) => {
    // keep the picture covering its frame: no gap at any edge
    const w = e.offsetWidth, h = e.offsetHeight;
    z.x = Math.min(0, Math.max(w * (1 - z.s), z.x)); z.y = Math.min(0, Math.max(h * (1 - z.s), z.y));
    e.style.transition = glide && !still() ? "transform var(--dur-exit) var(--ease-sheet), clip-path var(--dur-exit) var(--ease-sheet)" : "none";
    e.style.transform = z.s > 1 ? `translate(${z.x}px, ${z.y}px) scale(${z.s})` : "";
    // in a note, clip to the picture's own box, so a zoomed picture never covers the text or buttons around it
    const l = -z.x / z.s, t = -z.y / z.s;
    if (clip) e.style.clipPath = z.s > 1 ? `inset(${t}px ${w - l - w / z.s}px ${h - t - h / z.s}px ${l}px)` : e.style.clipPath && "inset(0px)"; // glides back to the whole box
    e.classList.toggle("zoomed", z.s > 1);
    zoom.set(e, z);
  };
  const reset = (e) => apply(e, { s: 1, x: 0, y: 0 }, true);
  const zoomTo = (e, s, px, py) => { const r = e.getBoundingClientRect(), lx = (px - r.left) / r.width * e.offsetWidth, ly = (py - r.top) / r.height * e.offsetHeight;
    apply(e, { s, x: lx - s * lx, y: ly - s * ly }, true); };
  const begin = (e) => {
    const z = get(img), r = img.getBoundingClientRect(), m = mid(e.touches);
    // the picture's untransformed corner, and the point of the picture under the fingers
    const left = r.left - z.x, top = r.top - z.y;
    g = { z, left, top, d0: e.touches.length > 1 ? Math.max(1, dist(e.touches)) : 0, m0: m, lx: (m.x - left - z.x) / z.s, ly: (m.y - top - z.y) / z.s, moved: false };
  };
  box.addEventListener("touchstart", (e) => {
    const t = e.target.closest?.("img");
    tap = null;
    if (!t || !eligible(t)) { img = null; return; }
    if (e.touches.length === 2 || (e.touches.length === 1 && get(t).s > 1)) { img = t; begin(e); }
    else img = null;
    // one finger on a picture at rest: maybe a tap (for a double tap) or a swipe
    if (e.touches.length === 1 && get(t).s <= 1) tap = { img: t, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, dy: 0 };
  }, { passive: true });
  box.addEventListener("touchmove", (e) => {
    if (tap && e.touches.length === 1) { tap.dx = e.touches[0].clientX - tap.x; tap.dy = e.touches[0].clientY - tap.y; }
    else tap = null;
    if (!img || !g) return;
    e.preventDefault();
    const m = mid(e.touches);
    if (Math.hypot(m.x - g.m0.x, m.y - g.m0.y) > 8) g.moved = true;
    if (e.touches.length > 1 && g.d0) {
      const s = Math.min(4, Math.max(0.8, g.z.s * dist(e.touches) / g.d0));
      apply(img, { s, x: m.x - g.left - s * g.lx, y: m.y - g.top - s * g.ly }, false);
      g.moved = true;
    } else if (e.touches.length === 1) {
      apply(img, { s: g.z.s, x: g.z.x + m.x - g.m0.x, y: g.z.y + m.y - g.m0.y }, false);
    }
  }, { passive: false });
  const twice = (t, x, y) => {
    const now = Date.now(), hit = lastTap?.img === t && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40;
    lastTap = hit ? null : { img: t, t: now, x, y };
    return hit;
  };
  const release = (e) => {
    const was = tap; tap = null;
    if (e.touches.length && img) { begin(e); return; } // one finger of a pinch lifted: carry on with the other
    if (was && !e.touches.length && !img) {
      const moved = Math.hypot(was.dx, was.dy);
      if (moved < 10 && Date.now() - was.t < 350) {
        if (twice(was.img, was.x, was.y)) { if (e.cancelable) e.preventDefault(); doubleTap(was.img, was.x, was.y, false); }
      } else if (swipe) swipe(was.dx, was.dy);
      return;
    }
    if (!img) return;
    const done = img, z = get(done), still1 = g && !g.moved;
    img = null; g = null;
    if (z.s < 1.05) { reset(done); return; } // pinched back down: settle to fit
    if (still1) {
      const p = e.changedTouches?.[0];
      if (twice(done, p?.clientX ?? 0, p?.clientY ?? 0)) doubleTap(done, p?.clientX, p?.clientY, true);
    }
  };
  box.addEventListener("touchend", release);
  box.addEventListener("touchcancel", (e) => { tap = null; release(e); });
  // A zoomed picture that sits in a link must not open the link on a tap or drag.
  box.addEventListener("click", (e) => { if (e.target.closest?.("img.zoomed")) e.preventDefault(); }, true);
  return { reset, zoomTo, zoomed: (e) => get(e).s > 1 };
}
const noteTouch = touchZoom($("d-body"), {
  clip: true,
  // related cards and thumbnails stay put
  eligible: (t) => !t.closest(".card") && t.getBoundingClientRect().width >= 120,
  // zoomed: back to fit; at rest: full screen (a picture inside a link opens the link on the first tap instead)
  doubleTap: (t, x, y, zoomed) => zoomed ? noteTouch.reset(t) : openViewer(t),
});

// ---------- full screen picture (7 Dec 2026) ----------
// A double tap on a picture in a note opens it on its own on a dark screen. With several pictures at the top of the
// note, a swipe sideways steps through them. Back (or ✕, or a swipe down) returns to the note where it was.
const viewer = { pics: [], i: 0 };
function openViewer(t) {
  const set = t.closest(".d-images") ? [...t.closest(".d-images").querySelectorAll("img")] : [t];
  viewer.pics = set.map((e) => ({ src: e.currentSrc || e.src, alt: e.alt, w: e.naturalWidth, h: e.naturalHeight }));
  viewer.i = Math.max(0, set.indexOf(t));
  viewerShow(viewer.i);
  $("viewer").hidden = false;
  history.pushState({ ...(history.state || {}), viewer: true }, "", location.href);
}
function viewerShow(i) {
  viewer.i = Math.min(viewer.pics.length - 1, Math.max(0, i));
  const p = viewer.pics[viewer.i], img = $("v-img");
  viewerTouch.reset(img);
  img.src = p.src; img.alt = p.alt || "";
  if (p.w && p.h) img.style.setProperty("--ar", String(p.w / p.h));
  else img.style.removeProperty("--ar");
  $("v-count").textContent = viewer.pics.length > 1 ? `${viewer.i + 1} of ${viewer.pics.length}` : "";
  $("v-count").hidden = viewer.pics.length < 2;
}
function closeViewer() { $("viewer").hidden = true; viewerTouch.reset($("v-img")); }
const viewerTouch = touchZoom($("viewer"), {
  clip: false,
  eligible: (t) => t.id === "v-img",
  doubleTap: (t, x, y, zoomed) => zoomed ? viewerTouch.reset(t) : viewerTouch.zoomTo(t, 2.5, x, y),
  swipe: (dx, dy) => {
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) viewerShow(viewer.i + (dx < 0 ? 1 : -1));
    else if (dy > 90 && dy > Math.abs(dx)) history.back();
  },
});
$("v-close").addEventListener("click", () => history.back());
addEventListener("keydown", (e) => {
  if ($("viewer").hidden) return;
  if (e.key === "Escape") { e.preventDefault(); history.back(); }
  else if (e.key === "ArrowRight") viewerShow(viewer.i + 1);
  else if (e.key === "ArrowLeft") viewerShow(viewer.i - 1);
});
// Back with a picture full screen closes the picture and leaves the note as it was.
addEventListener("popstate", () => { if (!$("viewer").hidden && !history.state?.viewer) { closeViewer(); return; } route(); });

// Editor controls
$("d-pin").addEventListener("click", async () => {
  const n = state.note; if (!n) return;
  n.pinned = !n.pinned; setEditorChrome(n);
  await flushSave(); queueSave({ pinned: n.pinned }); await flushSave();
  toast(n.pinned ? "Pinned" : "Unpinned"); loadPinned();
});
$("d-archive").addEventListener("click", async () => {
  const n = state.note; if (!n) return;
  const archived = !n.archived;
  queueSave({ archived }); await flushSave();
  n.archived = archived;
  refreshCard(n.id, null);
  toast(archived ? "Archived" : "Moved back to notes");
  $("detail-close").click();
});
$("d-lock").addEventListener("click", async () => {
  const n = state.note; if (!n) return;
  if (!n.locked && !confirm("Lock this note? Its content will be hidden, and the AI won't see it, until you unlock it.")) return;
  if (n.locked && !n.user_locked && !confirm("Unlock this note? The AI will see it again, and the safety check won't lock it a second time.")) return;
  try {
    await flushSave();
    await api({ action: "lock", id: n.id, lock: !n.locked });
    toast(n.locked ? "Unlocked" : "Locked");
    if (n.locked) { openNote(n.id, false); resetFeed(); }
    else { refreshCard(n.id, { id: n.id, locked: true, title: n.title, created_at: n.created_at, user_locked: true }); $("detail-close").click(); }
  } catch (e) { toast(e.message); }
});
$("d-format").addEventListener("change", async () => {
  const n = state.note; if (!n) return;
  const was = n.format, hasList = Array.isArray(n.list_items) && n.list_items.length;
  n.format = $("d-format").value;
  // Choosing List turns the note's lines into a checklist; leaving List turns a checklist back into lines (HOP-97).
  const toList = n.format === "list" && !hasList;
  const fromList = was === "list" && n.format !== "list" && hasList;
  if (toList) { makeChecklist(n, $("d-body").querySelector(".quiet.body")?.value ?? n.body ?? ""); return; }
  if (fromList) {
    const body = $("d-body").querySelector(".quiet.body")?.value ?? n.body ?? "";
    queueSave({ format: n.format, list_items: null, body: [body.trim(), ...n.list_items.map((i) => i.text)].filter(Boolean).join("\n") });
    await flushSave(); if (!Object.keys(pending).length) openNote(n.id, false);
    return;
  }
  queueSave({ format: n.format });
  document.querySelector("#d-body .quiet.body")?.classList.toggle("quote", n.format === "quote");
});
$("d-colour-btn").addEventListener("click", () => {
  const n = state.note; if (!n) return;
  $("d-menu").hidden = true;
  const pop = $("d-colours");
  if (!pop.hidden) { pop.hidden = true; return; }
  pop.replaceChildren(
    el("button", { class: `swatch none ${!n.color ? "on" : ""}`, title: "No colour", onclick: () => setColour(null) }, "⊘"),
    ...COLOURS.map((c) => el("button", { class: `swatch c-${c} ${n.color === c ? "on" : ""}`, title: c.toLowerCase(), onclick: () => setColour(c) })));
  pop.hidden = false;
});
function setColour(c) {
  const n = state.note; n.color = c;
  setEditorChrome(n); $("d-colours").hidden = true;
  queueSave({ color: c });
}
$("d-more").addEventListener("click", () => { $("d-colours").hidden = true; $("d-menu").hidden = !$("d-menu").hidden; });
// Phone: back and ⋯ live in the bottom bar (the top bar is hidden), within reach of a left thumb.
$("d-more2").addEventListener("click", () => $("d-more").click());
$("d-back").addEventListener("click", () => $("detail-close").click());
$("d-open-link").addEventListener("click", () => { const u = state.note?.links?.[0]?.url; if (u) window.open(u, "_blank", "noopener"); $("d-menu").hidden = true; });
$("d-capture").addEventListener("click", async () => {
  const n = state.note; $("d-menu").hidden = true;
  if (!n) return;
  toast("Capturing the page. It takes about a minute.");
  try {
    await api({ action: "upgrade", id: n.id });
    toast("Page captured");
    if (state.note?.id === n.id) { await flushSave(); if (state.note?.id === n.id) openNote(n.id, false); }
  } catch (e) { toast(e.message); }
});
$("d-undo-claude").addEventListener("click", async () => {
  const n = state.note; $("d-menu").hidden = true;
  if (!n) return;
  try {
    await flushSave();
    await api({ action: "undo_edit", id: n.id });
    toast("Earlier words restored");
    if (state.note?.id !== n.id) return;
    await openNote(n.id, false);
    if (state.note?.id === n.id) refreshCard(n.id, cardFromNote(state.note));
  } catch (e) { toast(e.message); }
});
$("d-copy-link").addEventListener("click", async () => {
  $("d-menu").hidden = true;
  try { await navigator.clipboard.writeText(`${location.origin}/n/${state.note.id}`); toast("Link copied"); } catch { toast("Couldn't copy the link"); }
});
// Delete moves the note to the Bin (no confirmation: it can be restored from the Bin for 7 days). A locked note asks
// first, since its content can't be seen to check; it stays locked in the Bin, where Delete forever erases it now.
$("d-delete").addEventListener("click", async () => {
  const n = state.note; $("d-menu").hidden = true;
  if (!n) return;
  if (n.locked && !confirm("Move this locked note to the Bin? It stays locked there. To erase it now, open it in the Bin and tap Delete forever.")) return;
  try {
    await flushSave(); pending = {};
    const { erases_at } = await api({ action: "delete", id: n.id });
    refreshCard(n.id, null); toast(`Moved to the Bin. Erased ${fmtDate(erases_at)}.`); $("detail-close").click();
  } catch (e) { toast(e.message); }
});

// A note leaving the Bin view: drop its card, and step the page offset back so the next page doesn't skip one.
function leaveBin(id) {
  if (state.bin && document.querySelector(`#feed .card[data-id="${id}"]`)) state.binOffset = Math.max(0, state.binOffset - 1);
  refreshCard(id, null);
}

// The banner on a binned note: when it will be erased, Restore, and Delete forever.
function binBanner(n) {
  const restore = async () => {
    try { await api({ action: "restore", id: n.id }); leaveBin(n.id); toast("Restored"); openNote(n.id, false); }
    catch (e) { toast(e.message); }
  };
  const forever = async () => {
    if (!confirm("Delete this note for good? This can't be undone.")) return;
    try { await api({ action: "delete", id: n.id, forever: true }); leaveBin(n.id); toast("Deleted for good"); $("detail-close").click(); }
    catch (e) { toast(e.message); }
  };
  return el("div", { class: "bin-banner" },
    el("span", {}, `In the Bin. Erased ${fmtDate(n.erases_at)}.`),
    el("button", { class: "primary", onclick: restore }, "Restore"),
    el("button", { class: "danger", onclick: forever }, "Delete forever"));
}

function route() {
  const m = location.pathname.match(/^\/n\/([0-9a-f-]{36})$/);
  if (m) openNote(m[1], false); else if (!$("detail").hidden) { closeDetail(); if (state.library && history.state?.library) { library.sheet(history.state); return; } }
  else if (booted && history.state?.library) {
    if (!state.library || !library.at(history.state.library)) goLibrary(history.state.library, false);
    library.sheet(history.state); return;
  }
  else if (booted && history.state?.boards) { if (!state.boards) goBoards(false); return; }
  else if (booted && !history.state?.feed && !history.state?.note && (state.boards || !allNotes())) { state.boards = false; goNotes(); return; }
  if (state.library) { if (!m) goNotes(); return; }
  if (state.boards) { if ($("boards").hidden) resetFeed(); return; }
  if (!studyOn() && !hasCards($("feed"))) resetFeed(); // a study stands in for the feed
}

// ---------- capture (share sheet and New) ----------
function readShare() {
  if (location.pathname !== "/share") return;
  const p = new URLSearchParams(location.search);
  let url = p.get("url") || "", text = p.get("text") || "", title = p.get("title") || "";
  // Android usually puts the link in "text"; pull it out.
  if (!url) { const m = text.match(/https?:\/\/\S+/); if (m) { url = m[0]; text = text.replace(m[0], "").trim(); } }
  state.share = { url, text, title, images: Number(p.get("images") || 0), arrived: true };
  history.replaceState({}, "", "/");
}

// HOP-7: images shared to Hopper wait in the service worker's "hopper-share" cache until saved or dismissed.
async function sharedImages(n) {
  const out = [];
  if (!n || !("caches" in window)) return out;
  try {
    const cache = await caches.open("hopper-share");
    for (let i = 0; i < n; i++) { const r = await cache.match(`/shared-image/${i}`); if (r) out.push(await r.blob()); }
  } catch {}
  return out;
}
async function clearSharedImages() { try { if ("caches" in window) await caches.delete("hopper-share"); } catch {} }

// Shrink an image to at most 1600 px on its long side, as JPEG, and return it base64-encoded.
async function shrink(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  const out = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  const buf = new Uint8Array(await out.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data: btoa(bin), mime: "image/jpeg", width: w, height: h };
}

// A share saves the moment it arrives: no sheet stands between the share button and Hopper. The toast that
// confirms it offers "Add note", which opens the sheet on the saved note to add a why-saved line (or lock it).
// If the save fails, the sheet opens with the share on it, so nothing is lost and Save tries again.
async function saveShare(s) {
  if (!(s.url || s.text || s.title || s.blobs?.length)) return;
  toast("Saving to Hopper…", null, 0);
  const payload = { action: "capture", title: s.title || "", url: s.url || "", text: s.text || "", note: "", lock: false,
    route: "share", touch: navigator.maxTouchPoints > 1 };
  try {
    if (s.blobs?.length) payload.images = await Promise.all(s.blobs.slice(0, MAX_IMAGES).map(shrink));
    const r = await api(payload);
    clearSharedImages();
    // A link already in Hopper isn't saved twice (10 Dec 2026): the toast says so and opens the note it's in.
    if (r.already) toast(`Already in Hopper, saved ${fmtDate(r.saved.created_at)}`, { label: "Open", onclick: () => openNote(r.saved.id) });
    // HOP-112: a picture shared just after a blocked link (or a link just after a picture) joins that note. Undo
    // takes it back off and saves the share as its own note.
    else if (r.joined) toast(`Added to ${r.joined.title || "the note before"}`, { label: "Undo", onclick: () => unjoinShare(r.joined, payload) });
    else toast(savedMessage(r), { label: "Add note", onclick: () => openCapture(s, r.saved) });
    if (!state.q && !state.archived) resetFeed();
    if (s.arrived) backToSharer(r.already || r.joined ? 2600 : 1600);
  } catch (err) {
    openCapture(s);
    toast(`Not saved yet: ${err.message}`);
  }
}
// HOP-51: once a share is saved, the installed app closes itself, so Keith lands back where he shared from. The toast
// stays long enough to read, and touching the screen (Add note, or anything else) keeps Hopper open. Chrome only lets
// a window close itself when it has no history, so a Hopper that was already open stays as it was, toast and all.
function backToSharer(ms) {
  if (!matchMedia("(display-mode: standalone)").matches || !flipped()) return;
  const events = ["pointerdown", "keydown"];
  const stop = () => { clearTimeout(timer); for (const ev of events) removeEventListener(ev, stop, true); };
  const timer = setTimeout(() => { stop(); if (history.length <= 1) window.close(); }, ms);
  for (const ev of events) addEventListener(ev, stop, true);
}
async function unjoinShare(j, payload) {
  toast("Undoing…", null, 0);
  try {
    await api({ action: "unjoin", id: j.id, images: j.images, url: j.url, title: payload.title });
    const r = await api({ ...payload, join: false });
    toast(savedMessage(r), { label: "Add note", onclick: () => openNote(r.saved.id) });
    if (!state.q && !state.archived) resetFeed();
  } catch (err) { toast(`Couldn't undo: ${err.message}`); }
}
function savedMessage(r) {
  const filed = (r && r.filed) || [];
  // Only a project Keith chose is filed; anything Hopper picked is a suggestion, waiting on the note (9 Dec 2026).
  const chosen = filed.filter((f) => f.band === "chosen").map((f) => f.project);
  const maybe = filed.filter((f) => f.band !== "chosen").map((f) => f.project);
  return chosen.length ? `Saved, filed in ${chosen.join(" and ")}` : maybe.length ? `Saved. Hopper suggests ${maybe[0]}` : "Saved to Hopper";
}

// Images on the capture sheet: the shared ones plus any Keith adds with the Image button, paste or drag
// and drop (desktop screenshots: Win+Shift+S, then Ctrl+V). The server takes up to twelve per note (9 Dec 2026).
const MAX_IMAGES = 12;
// saved: the note a share has already been saved as. The sheet then edits that note (title, why-saved line, lock)
// instead of making a new one, and adding images is left to the open note.
// project: images dropped on a project page (9 Dec 2026) save straight into that project.
function openCapture(s = null, saved = null, project = null, checklist = false, draft = null) {
  state.share = s;
  // Each new note on the sheet has its own draft id; a note saved after a share edits that note, so needs none.
  state.capDraft = saved ? null : draft || `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  state.saved = saved;
  state.capProject = project;
  state.capSection = null;
  state.capShared = !!(s && (s.url || s.text || s.blobs?.length));
  state.capImages = [...(s?.blobs || [])];
  $("c-title").value = saved?.title || s?.title || "";
  $("c-note").value = "";
  $("c-note").placeholder = state.capShared || project ? "Add a note, or why you saved it" : "Note";
  $("c-file").closest("label").hidden = !!saved;
  $("capture-save").textContent = "Done";
  $("c-lock").checked = false;
  $("c-book").checked = false;
  $("c-split").checked = false;
  // Checklist (HOP-97): a new note can start as a list to tick; a share or a saved note can't.
  $("c-list").closest("label").hidden = !!(saved || (s && (s.url || s.text || s.blobs?.length)));
  $("c-list").checked = checklist && !$("c-list").closest("label").hidden;
  setCaptureList();
  renderCapturePreview();
  renderCapProject();
  $("capture").hidden = false;
  if (state.capImages.length) draftImages(); // shared or dropped pictures are kept with the draft from the start
  requestAnimationFrame(() => { autosize($("c-title")); autosize($("c-note"));
    ($("c-list").checked ? $("c-checklist").querySelector(".cl-text") : $("c-note")).focus(); });
}
function setCaptureList() {
  const on = $("c-list").checked;
  $("c-note").hidden = on;
  const slot = $("c-checklist");
  if (!on) { slot.hidden = true; slot.replaceChildren(); state.capList = null; return; }
  // The note's words so far become the first items.
  const start = linesToItems($("c-note").value);
  state.capList = start;
  slot.replaceChildren(checklistEditor(start, (items) => { state.capList = items; draftSoon(); }));
  slot.hidden = false;
}
$("c-list").addEventListener("change", () => {
  // Back to a note: the items become its lines.
  if (!$("c-list").checked && state.capList?.length) $("c-note").value = state.capList.map((i) => i.text).join("\n");
  setCaptureList();
  if ($("c-list").checked) requestAnimationFrame(() => $("c-checklist").querySelector(".cl-text")?.focus());
  else { autosize($("c-note")); $("c-note").focus(); }
});
function renderCapturePreview() {
  const s = state.share, pv = $("c-preview");
  for (const u of state.capUrls || []) URL.revokeObjectURL(u);
  state.capUrls = state.capImages.map((b) => URL.createObjectURL(b));
  const thumbs = state.capImages.map((b, i) => el("span", { class: "p-thumb" },
    el("img", { src: state.capUrls[i], alt: "" }),
    state.saved ? null : el("button", { type: "button", class: "p-drop", "aria-label": "Remove image", onclick: () => { state.capImages.splice(i, 1); renderCapturePreview(); } }, "✕")));
  let host = ""; try { host = new URL(s?.url).hostname.replace(/^www\./, ""); } catch {}
  const hasText = !!(s && (s.url || s.text || (state.capShared && s.title)));
  pv.replaceChildren(...[
    thumbs.length ? el("div", { class: "p-imgs" }, ...thumbs) : null,
    hasText ? el("div", { class: "p-text" }, el("div", { class: "p-title" }, s.title || host || (thumbs.length ? "Shared image" : "Shared text")), el("div", { class: "p-sub", title: s.url || "" }, s.url ? shortUrl(s.url, 80) : s.text)) : null,
  ].filter(Boolean));
  pv.hidden = !thumbs.length && !hasText;
  // Book page switch: only for pictures (the tagger spots most book pages; this is for the ones it misses).
  $("c-book").closest("label").hidden = !thumbs.length;
  // Several pictures: one note holding them all as a gallery, or one note each (Keith, 9 Dec 2026).
  $("c-split").closest("label").hidden = thumbs.length < 2 || !!state.saved || hasText;
  draftImages();
}
// The project and section the note goes in, chosen on the sheet with the same picker as everywhere else (HOP-105):
// the project, then always the section, "Just the project" first. Nothing is filed until Save. A locked note is never
// filed, so the choice hides while Lock is on.
function renderCapProject() {
  const p = projectById(state.capProject), s = state.capSection, b = $("c-proj");
  b.replaceChildren(icon("folder"), p ? `${p.name} · ${s ? s.name : "No section"}` : "Project");
  b.classList.toggle("set", !!p);
  b.title = p ? "Change the project or section" : "Save it in a project";
  b.parentElement.hidden = $("c-lock").checked;
}
$("c-lock").addEventListener("change", renderCapProject);
$("c-proj").addEventListener("click", () => {
  const p = projectById(state.capProject);
  const n = { title: $("c-title").value.trim() || (state.saved ? "This note" : "New note"), image: state.capUrls?.[0] || null, projects: p ? [p.name] : [] };
  openFiler(n, { at: p || null, chose: state.capSection, pick: (proj, sec) => {
    state.capProject = proj?.id ?? null; state.capSection = proj ? sec : null; renderCapProject(); draftSoon();
  } });
});
// After a save: the section chosen on the sheet takes the saved notes.
async function fileCapSection(ids, s = state.capSection, lock = $("c-lock").checked) {
  if (!s || lock) return "";
  for (const id of ids) await api({ action: "tag", id, kind: "section", section_id: s.section_id, op: "add" });
  return ` · ${s.name}`;
}
function addCaptureImages(files) {
  const imgs = [...files].filter((f) => f && f.type.startsWith("image/"));
  if (!imgs.length) return false;
  const room = MAX_IMAGES - state.capImages.length;
  if (imgs.length > room) toast(`Up to ${MAX_IMAGES} images per note`);
  state.capImages.push(...imgs.slice(0, Math.max(0, room)));
  renderCapturePreview();
  return true;
}
function closeCapture() {
  if (state.share?.blobs?.length) clearSharedImages();
  for (const u of state.capUrls || []) URL.revokeObjectURL(u);
  $("capture").hidden = true; state.share = null; state.saved = null; state.capProject = null; state.capSection = null; state.capImages = []; state.capUrls = []; state.capDraft = null;
  $("c-list").checked = false; setCaptureList();
}
for (const id of ["c-title", "c-note"]) $(id).addEventListener("input", () => autosize($(id)));
$("c-title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("c-note").focus(); } });
$("c-file").addEventListener("change", (e) => { addCaptureImages(e.target.files); e.target.value = ""; });
$("capture-form").addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.items || [])].filter((i) => i.kind === "file").map((i) => i.getAsFile());
  if (addCaptureImages(files)) e.preventDefault();
});
$("capture-form").addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); $("capture-form").classList.add("dragging"); } });
$("capture-form").addEventListener("dragleave", (e) => { if (!$("capture-form").contains(e.relatedTarget)) $("capture-form").classList.remove("dragging"); });
$("capture-form").addEventListener("drop", (e) => { $("capture-form").classList.remove("dragging"); if (e.dataTransfer.files?.length) { e.preventDefault(); addCaptureImages(e.dataTransfer.files); } });
// Images dropped anywhere on a project page open the capture sheet with them, filed in that project (Keith, 9 Dec 2026).
const pageTakesDrop = (e) => !!(state.project && projectById(state.project) && !state.bin && !state.archived
  && $("capture").hidden && [...(e.dataTransfer?.types || [])].includes("Files"));
addEventListener("dragover", (e) => { if (!pageTakesDrop(e)) return; e.preventDefault(); document.body.classList.add("file-over"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("file-over"); });
addEventListener("drop", (e) => {
  document.body.classList.remove("file-over");
  if (!pageTakesDrop(e)) return;
  e.preventDefault();
  const files = e.dataTransfer.files;
  if (![...files].some((f) => f.type.startsWith("image/"))) { toast("Only images can be dropped here"); return; }
  openCapture(null, null, state.project);
  addCaptureImages(files);
});
// + on a computer opens a small menu under it, Note or Project, like the phone's + (Keith, 8 Dec 2026).
function newMenu(open) {
  const m = $("new-menu"), b = $("new-btn");
  if (open) { const r = b.getBoundingClientRect(); m.style.right = `${Math.round(document.documentElement.clientWidth - r.right)}px`; m.style.top = `${Math.round(r.bottom + 8)}px`; $("menu").hidden = true; }
  m.hidden = !open; b.setAttribute("aria-expanded", String(open));
  if (open) $("nm-note").focus();
}
$("new-btn").addEventListener("click", (e) => { e.stopPropagation(); newMenu($("new-menu").hidden); });
$("nm-note").addEventListener("click", () => { newMenu(false); openCapture(); });
$("nm-list").addEventListener("click", () => { newMenu(false); openCapture(null, null, null, true); });
$("nm-project").addEventListener("click", () => { newMenu(false); openNewProject(); });
$("nm-study").addEventListener("click", () => { newMenu(false); openNewStudy(); });
addEventListener("click", (e) => { if (!$("new-menu").hidden && !e.target.closest("#new-menu")) newMenu(false); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("new-menu").hidden) { newMenu(false); $("new-btn").focus(); } });
// HOP-103 (Keith, 16 Dec 2026): every new note saves itself, as in Google Keep. There is no Save and no Cancel:
// Done, a tap outside the sheet or Escape closes it, and closing saves whatever is on it. An empty sheet makes no
// note. The sheet closes at once and the note saves behind it; the toast offers Undo, which moves it to the Bin.
// While Keith types, the sheet is kept on the phone as a draft (words in localStorage, pictures in the
// "hopper-draft" cache), so a save that fails, or an app closed mid-note, loses nothing. With no signal the note waits
// on the phone and saves itself when the signal is back (sendWaiting); any other failed save reopens the
// sheet, and a draft left behind is saved the next time Hopper opens.
$("capture-form").addEventListener("submit", (e) => { e.preventDefault(); finishCapture(); });
$("capture").addEventListener("click", (e) => { if (e.target.id === "capture") finishCapture(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !$("capture").hidden && $("new-menu").hidden) { e.preventDefault(); finishCapture(); } });
$("capture-form").addEventListener("input", () => draftSoon());
$("capture-form").addEventListener("change", () => draftSoon());
addEventListener("pagehide", () => writeDraft());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") writeDraft(); });

const DRAFTS = "hopper-drafts";
const readDrafts = () => { try { return JSON.parse(localStorage.getItem(DRAFTS) || "{}") || {}; } catch { return {}; } };
const keepDrafts = (all) => { try { localStorage.setItem(DRAFTS, JSON.stringify(all)); } catch { /* private mode: no safety copy */ } };
// What the sheet holds now, as plain data: the same shape a draft is kept in and a save is made from.
function sheetDraft() {
  const s = state.share;
  return { id: state.capDraft, title: $("c-title").value, note: $("c-note").value, list: $("c-list").checked,
    items: (state.capList || []).filter((i) => (i.text || "").trim()), lock: $("c-lock").checked, book: $("c-book").checked,
    split: $("c-split").checked && !$("c-split").closest("label").hidden, project: state.capProject || null,
    section: state.capProject && state.capSection ? { section_id: state.capSection.section_id, name: state.capSection.name } : null,
    shared: !!state.capShared, share: s ? { url: s.url || "", text: s.text || "", title: s.title || "" } : null,
    pics: state.capImages.length, at: Date.now() };
}
const draftEmpty = (d) => !(d.title.trim() || d.note.trim() || d.items.length || d.pics || d.share?.url || d.share?.text);
function writeDraft() {
  if ($("capture").hidden || state.saved || !state.capDraft) return;
  clearTimeout(writeDraft.t);
  const d = sheetDraft(), all = readDrafts();
  if (draftEmpty(d)) delete all[d.id]; else all[d.id] = d;
  keepDrafts(all);
}
function draftSoon() { clearTimeout(writeDraft.t); writeDraft.t = setTimeout(writeDraft, 400); }
async function draftImages() {
  if ($("capture").hidden || state.saved || !state.capDraft || !("caches" in window)) return;
  const id = state.capDraft, pics = [...state.capImages];
  try {
    const cache = await caches.open("hopper-draft");
    for (const k of await cache.keys()) if (new URL(k.url).pathname.startsWith(`/draft/${id}/`)) await cache.delete(k);
    for (let i = 0; i < pics.length; i++) await cache.put(`/draft/${id}/${i}`, new Response(pics[i]));
  } catch { /* no cache: the words are still kept */ }
  draftSoon();
}
async function draftPics(d) {
  const out = [];
  if (!d.pics || !("caches" in window)) return out;
  try { const cache = await caches.open("hopper-draft"); for (let i = 0; i < d.pics; i++) { const r = await cache.match(`/draft/${d.id}/${i}`); if (r) out.push(await r.blob()); } } catch {}
  return out;
}
async function dropDraft(id) {
  const all = readDrafts(); delete all[id]; keepDrafts(all);
  try { if ("caches" in window) { const cache = await caches.open("hopper-draft");
    for (const k of await cache.keys()) if (new URL(k.url).pathname.startsWith(`/draft/${id}/`)) await cache.delete(k); } } catch {}
}

// Close the sheet, saving what's on it.
function finishCapture() {
  if ($("capture").hidden) return;
  if (state.saved) { addNoteToSaved(); return; }
  const d = sheetDraft(), pics = [...state.capImages];
  if (draftEmpty(d)) { if (d.id) dropDraft(d.id); closeCapture(); return; }
  writeDraft();
  closeCapture();
  saveDraft(d, pics);
}

// Make the note (or notes) a draft describes. On failure the sheet comes back with it, or, if another note is open
// on the sheet by then, the draft waits on the phone and is saved the next time Hopper opens.
// A short fingerprint of a shrunk picture's data (HOP-117), the same each time the same picture is sent.
async function fingerprint(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const sendingDrafts = new Set(); // a draft being sent isn't sent again by the outbox at the same time
async function saveDraft(d, pics, { quiet = false } = {}) {
  if (d.id && sendingDrafts.has(d.id)) return;
  if (d.id) sendingDrafts.add(d.id);
  const s = d.share, listing = d.list && !d.shared, typed = listing ? "" : d.note;
  const payload = { action: "capture", title: d.title, url: s?.url || "", lock: d.lock,
    text: d.shared ? (s?.text || "") : typed, note: d.shared ? typed : "",
    // HOP-43: how the note came in, and whether the screen takes touch (iPads report themselves as Macs).
    route: s ? "share" : "new", touch: navigator.maxTouchPoints > 1, book_page: d.book && pics.length > 0,
    project_id: d.project || undefined, list_items: listing && d.items.length ? d.items : undefined };
  const each = pics.length > 1 && d.split;
  let sentSome = false;
  if (!quiet) toast("Saving…", null, 0);
  try {
    const shrunk = await Promise.all(pics.map(shrink)).catch(() => { throw new Error("Couldn't read the image"); });
    let r, ids = [];
    // HOP-117: each capture carries the draft's own key (with a fingerprint of the picture when each picture is its own
    // note), so a draft whose save went through but whose reply was lost is never saved twice when it is sent again.
    if (each) {
      // One at a time; a picture leaves the draft once its note is saved, so a failure part-way never saves twice.
      while (shrunk.length) {
        r = await api({ ...payload, images: [shrunk[0]], draft_key: d.id ? `${d.id}:${await fingerprint(shrunk[0].data)}` : undefined });
        ids.push(r?.saved?.id); shrunk.shift(); pics.shift(); sentSome = true;
      }
    } else {
      if (shrunk.length) payload.images = shrunk;
      if (d.id) payload.draft_key = d.id;
      r = await api(payload); ids.push(r?.saved?.id);
    }
    let sec = "";
    if (!r?.already) try { sec = await fileCapSection(ids.filter(Boolean), d.section, d.lock); } catch (err) { toast(`Saved, but not into the section: ${err.message}`); }
    if (d.id) dropDraft(d.id);
    if (s && d.shared) clearSharedImages();
    const n = ids.length;
    if (r?.already) toast(`Already in Hopper, saved ${fmtDate(r.saved.created_at)}`, { label: "Open", onclick: () => openNote(r.saved.id) });
    else if (quiet) toast(d.waiting ? "Signal's back: saved the note you wrote offline" : "Saved the note you were writing", r?.saved?.id ? { label: "Open", onclick: () => openNote(r.saved.id) } : null);
    else toast((n > 1 ? savedMessage(r).replace(/^Saved/, `Saved ${n} notes`) : savedMessage(r)) + sec, { label: "Undo", onclick: () => undoSave(ids.filter(Boolean)) });
    if (!state.q && !state.archived) resetFeed();
  } catch (err) {
    if (d.id && noSignal(err)) {
      // No signal: the sheet stays closed and the note waits on the phone, then sends itself when the signal's back.
      await waitDraft(d, pics, sentSome);
      if (!quiet) toast("No signal, so the note is kept on your phone. It'll save itself when you're back online.", null, 6000);
      watchOutbox();
      if (!quiet && !state.q && !state.archived && $("capture").hidden) resetFeed(); // so it shows, marked as waiting
    } else if ($("capture").hidden && !quiet) {
      reopenCapture({ ...d, pics: pics.length }, pics);
      toast(`Not saved yet: ${err.message}. Close the note to try again.`);
    } else if (!quiet) toast(`Not saved yet: ${err.message}. Hopper will try again next time it opens.`);
  } finally { if (d.id) sendingDrafts.delete(d.id); }
}
// Keep a draft that's waiting for signal. If some of its pictures already went (one note each), only the rest stay,
// so they're never saved twice.
async function waitDraft(d, pics, sentSome) {
  const all = readDrafts();
  all[d.id] = { ...d, pics: pics.length, waiting: true };
  keepDrafts(all);
  if (!sentSome || !("caches" in window)) return;
  try {
    const cache = await caches.open("hopper-draft");
    for (const k of await cache.keys()) if (new URL(k.url).pathname.startsWith(`/draft/${d.id}/`)) await cache.delete(k);
    for (let i = 0; i < pics.length; i++) await cache.put(`/draft/${d.id}/${i}`, new Response(pics[i]));
  } catch {}
}
// A note waiting for signal, on the board: a tap puts it back on the sheet to change, and closing it queues it again.
function waitingCard(d) {
  const text = d.list && !d.shared ? (d.items || []).map((i) => i.text).join("\n") : [d.note, d.share?.url].filter(Boolean).join("\n");
  return el("div", { class: "card text", "data-draft": d.id, onclick: () => openWaiting(d.id) },
    el("div", { class: "c-text" },
      d.title ? el("p", { class: "c-title" }, d.title) : null,
      text || d.pics ? el("div", { class: "c-excerpt" }, text ? text.slice(0, 220) : d.pics > 1 ? `${d.pics} pictures` : "A picture") : null),
    el("div", { class: "c-erase" }, "Waiting for signal"));
}
async function openWaiting(id) {
  const d = readDrafts()[id];
  if (!d || sendingDrafts.has(id) || !$("capture").hidden) return;
  dropCard(document.querySelector(`#feed [data-draft="${id}"]`));
  reopenCapture({ title: "", note: "", items: [], share: null, ...d }, await draftPics(d));
}
// The outbox: notes and edits kept on the phone are sent when the signal comes back, when Hopper comes back to the
// front, and every 30 seconds while anything is waiting.
async function sendWaiting() {
  if (sendWaiting.busy || !navigator.onLine || !booted) return;
  sendWaiting.busy = true;
  try {
    await saveLeftDrafts();
    for (const [id, fields] of Object.entries(readEdits())) {
      if (id === state.note?.id) { Object.assign(pending, { ...fields, ...pending }); await flushSave(); continue; }
      try { await api({ action: "update", id, ...fields }); dropEdits(id); patchKept(id, fields); toast("Signal's back: saved your changes"); }
      catch (e) { if (noSignal(e)) break; if (!/not found/i.test(e.message)) continue; dropEdits(id); } // a note gone since can't take them
    }
  } finally { sendWaiting.busy = false; watchOutbox(); }
}
const outboxFull = () => Object.keys(readDrafts()).some((id) => id !== state.capDraft) || Object.keys(readEdits()).length > 0;
function watchOutbox() {
  clearInterval(watchOutbox.t);
  if (outboxFull()) watchOutbox.t = setInterval(() => (outboxFull() ? sendWaiting() : clearInterval(watchOutbox.t)), 30000);
}
addEventListener("online", () => sendWaiting());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sendWaiting(); });
async function undoSave(ids) {
  try {
    for (const id of ids) await api({ action: "delete", id });
    toast(ids.length > 1 ? `${ids.length} notes moved to the Bin` : "Moved to the Bin");
    if (!state.q && !state.archived) resetFeed();
  } catch (e) { toast(e.message); }
}
// Put a draft back on the sheet, words, list, switches and pictures.
function reopenCapture(d, pics) {
  const s = d.share ? { ...d.share, blobs: d.shared ? pics : [] } : null;
  openCapture(s, null, d.project, false, d.id);
  state.capImages = [...pics];
  $("c-title").value = d.title; $("c-note").value = d.note;
  $("c-lock").checked = d.lock; $("c-book").checked = d.book;
  state.capSection = d.project ? d.section || null : null; renderCapProject();
  if (d.list && !$("c-list").closest("label").hidden) { $("c-list").checked = true; $("c-note").value = d.items.map((i) => i.text).join("\n"); setCaptureList(); }
  renderCapturePreview();
  $("c-split").checked = d.split && !$("c-split").closest("label").hidden;
  requestAnimationFrame(() => { autosize($("c-title")); autosize($("c-note")); });
}
// A draft left on the phone (the app was closed mid-note, or a save failed) is saved when Hopper next opens.
async function saveLeftDrafts() {
  for (const d of Object.values(readDrafts())) {
    if (!d?.id || d.id === state.capDraft) continue;
    const pics = await draftPics(d);
    const item = { title: "", note: "", items: [], share: null, ...d };
    if (draftEmpty({ ...item, pics: pics.length })) { dropDraft(d.id); continue; }
    await saveDraft(item, pics, { quiet: true }); // the draft stays on the phone until the save goes through
  }
}

// The note added after a share: the why-saved line and any title change go on the saved note, then the lock.
async function addNoteToSaved() {
  const saved = state.saved;
  const why = $("c-note").value.trim(), title = $("c-title").value.trim(), lock = $("c-lock").checked;
  const book = $("c-book").checked && state.capImages.length > 0;
  const fields = {};
  if (why) fields.why_saved = why;
  if (title !== (saved.title || "").trim()) fields.title = title;
  const proj = lock ? null : projectById(state.capProject);
  if ($("capture-save").disabled) return; // already saving: a second tap outside mustn't send it twice
  if (!Object.keys(fields).length && !lock && !book && !proj) { closeCapture(); return; }
  $("capture-save").disabled = true;
  try {
    if (Object.keys(fields).length) await api({ action: "update", id: saved.id, ...fields });
    // A share saves before the sheet opens, so the project chosen here files the saved note (HOP-105).
    let where = "";
    if (proj) { await api({ action: "tag", id: saved.id, kind: "project", name: proj.name, op: "add" }); where = ` in ${proj.name}${await fileCapSection([saved.id])}`; }
    if (book) await api({ action: "book", id: saved.id, answer: "is_pages" });
    if (lock) await api({ action: "lock", id: saved.id, lock: true });
    closeCapture();
    toast(lock ? (why ? "Note added and locked" : "Locked") : (why ? "Note added" : "Saved") + where);
    if (!state.q && !state.archived) resetFeed();
  } catch (err) { toast(err.message); }
  $("capture-save").disabled = false;
}

// A note's lines become checklist items, and the note opens again as a checklist (HOP-97).
async function makeChecklist(n, body) {
  queueSave({ format: "list", list_items: linesToItems(body), body: "" });
  await flushSave();
  if (!Object.keys(pending).length) openNote(n.id, false); // not saved: stay, so nothing typed is lost
}

// ---------- menu ----------
$("menu-btn").addEventListener("click", () => ($("menu").hidden = !$("menu").hidden));
$("all-projects-btn").addEventListener("click", openProjects);
$("signout-btn").addEventListener("click", signOut);
async function signOut() { $("menu").hidden = true; forgetKept(); await sb.auth.signOut({ scope: "local" }); } // this device only: a global sign-out also ends the phone's session and the claude.ai connector

// ---------- phone: one bar and the navigation sheet (HOP-39, designed for Keith's left thumb) ----------
// Below 700px the top header gives way to a bar at the bottom: New on the left, then one wide button that says where
// you are. It opens a sheet that grows upward from its search field: topics of the current project nearest the thumb,
// then all notes and every project (most recent lowest), then Archived, Bin and Sign out furthest away.
function renderBar() {
  const p = state.projects.find((x) => x.id === state.project);
  // Inside a project its topics float above the bar, so they're visible and one tap away.
  const row = $("lb-topics");
  row.hidden = !(p && !state.archived && !state.bin && !state.q);
  row.classList.add("cards");
  if (!row.hidden) {
    const was = row.scrollLeft;
    row.classList.toggle("cards", !studyOn());
    row.replaceChildren(...(studyOn() ? study.chips(state.sectioned ? state.topics : []) : topicCards()));
    row.scrollLeft = was;
  }
  const k = state.kind && state.kinds.find((x) => x.key === state.kind);
  const where = state.boards ? "Projects" : k ? k.name : state.stack ? coverTitle(state.stack.title) : state.bin ? "Bin" : state.archived ? "Archived" : state.books ? "Books" : state.library ? library.where()
    : (p ? p.name + (state.topic ? ` · ${state.topic}` : "") : "All notes") + (state.stacked && !state.q ? " · Stacked" : "");
  const inProject = p && !state.boards && !k && !state.stack && !state.bin && !state.archived;
  $("lb-where").replaceChildren(...[inProject ? projIcon(p) : null, where].filter(Boolean));
  $("lb-hint").textContent = state.q ? `· “${state.q}”` : state.boards ? "· Search…" : "· Search, projects…";
}
function openNav() { track("sheet"); $("ns-q").value = ""; renderNav(); $("nav-sheet").hidden = false; }
function closeNav() { $("nav-sheet").hidden = true; $("ns-q").blur(); }
function renderNav() {
  const f = $("ns-q").value.trim(), fl = f.toLowerCase();
  const match = (s) => !fl || s.toLowerCase().includes(fl);
  const normal = !state.archived && !state.bin && !state.books && !state.library;
  const row = (label, ic, on, onclick, count) => el("button", { type: "button", class: on ? "ns-row on" : "ns-row", onclick },
    typeof ic === "string" ? icon(ic) : ic, el("span", { class: "ns-name" }, label), count != null ? el("span", { class: "ns-cnt" }, count.toLocaleString("en-GB")) : null);
  const group = (label) => el("p", { class: "ns-grp" }, label);
  const leaveSearch = clearSearch;
  const kids = [];
  const views = [
    ["Sign out", "out", () => { closeNav(); signOut(); }, false],
    ["Bin", "bin", () => { closeNav(); openView("bin"); }, state.bin],
    ["Archived", "archive", () => { closeNav(); openView("archived"); }, state.archived],
  ].filter(([l]) => match(l));
  if (views.length) kids.push(group("Views"), ...views.map(([l, i, fn, on]) => row(l, i, on, fn)));
  if (match("Filter notes")) kids.push(row("Filter notes…", "filter", state.chips.some(isFilterChip), () => { closeNav(); openFilter(); }));
  // Picking a view from Archived, the Bin or an open stack goes back to the feed in that view.
  if (!fl) kids.push(group("Feed"), el("div", { class: "ns-seg" }, stackSwitch((on) => {
    closeNav();
    const away = !normal || state.stack;
    if (away) setView(null);
    if (state.stacked !== on) setStacked(on); else if (away) { renderPills(); resetFeed(); }
  })));
  const projectRow = (p) => {
    const b = row(p.name, projIcon(p), normal && state.project === p.id, () => {
      if (b.held || justPinned()) { b.held = false; return; } // a long-press pinned it (HOP-13)
      track("sheet_pick", { project_id: p.id }); closeNav(); setView(null); pickProject(p.id);
    }, p.notes);
    if (p.pinned) b.querySelector(".ns-name").append(inlineIcon("pinned", "pinned"));
    holdToPin(b, p);
    return b;
  };
  const projs = state.projects.filter((p) => match(p.name)).slice().reverse();
  const all = match("All notes") ? row("All notes", "folder", normal && !state.boards && !state.project && !state.kind && !state.q, () => { closeNav(); setView(null); pickProject(null); }) : null;
  const boards = match("Projects") && state.projects.length ? row("Projects", "folder", normal && !!state.boards, () => { closeNav(); goBoards(); }) : null;
  const shelves = match("Library") ? row("Library", "palette", !!state.library, () => { closeNav(); if (!state.library) goLibrary(); }) : null;
  const make = match("New project") ? row("New project", "plus", false, () => { closeNav(); openNewProject(); }) : null;
  // Smart boards above the projects (further from the thumb): Hopper keeps them, so they change less often.
  const kinds = state.kinds.filter((k) => match(k.name)).slice().reverse()
    .map((k) => row(k.name, "folder", normal && state.kind === k.key, () => { closeNav(); setView(null); pickKind(k.key); }, k.notes));
  if (state.bookTile && match("Books")) kinds.push(row("Books", "book", !!state.books, () => { closeNav(); openView("books"); }, state.bookTile.count));
  // Look back sits nearest the thumb of Hopper's own rows (the list runs bottom-up), as its tile leads them.
  if (state.lookBack && match("Look back")) kinds.push(row("Look back", "clock", false, () => { closeNav(); openLookBack(); }, state.lookBack.left || null));
  if (kinds.length) kids.push(group("Sorted by Hopper"), ...kinds);
  if (projs.length || all || make || boards || shelves) kids.push(group("Projects · hold one to pin it"), make, ...projs.map(projectRow), shelves, all, boards);
  if (!fl && normal && state.project && state.topics.length) {
    const chip = (label, name) => el("button", { type: "button", class: state.topic === name ? "on" : "",
      onclick: () => { track("topic", { project_id: state.project, topic: name }); closeNav(); leaveSearch(); state.topic = name; pickTopic(); } }, label);
    const p = state.projects.find((x) => x.id === state.project);
    kids.push(group(`${state.sectioned ? "Sections" : "Topics"} in ${p?.name ?? "this project"}`), el("div", { class: "ns-chips" }, chip(allLabel(), null), ...state.topics.map((t) => chip(t.name, t.name))));
  }
  if (!fl && normal && state.project) {
    const p = state.projects.find((x) => x.id === state.project);
    if (p) kids.push(row(`Delete ${p.name}…`, "bin", false, () => { closeNav(); openDeleteProject(); }),
      row(`Ink and icon for ${p.name}…`, projIcon(p), false, () => { closeNav(); openLook(); }));
  }
  if (!fl && state.q) kids.push(row(`Clear search “${state.q}”`, "close", false, () => { closeNav(); leaveSearch(); resetFeed(); }));
  // With a search on, the typed words narrow it (nearest the thumb, and what Enter does); a fresh search sits above.
  if (f && state.q) kids.push(row(`Search all notes for “${f}”`, "search", false, () => { closeNav(); newSearch(f); }));
  if (f) kids.push(el("button", { type: "submit", form: "ns-form", class: "ns-row go" }, icon("search"),
    el("span", { class: "ns-name" }, state.q ? `Narrow “${state.q}” to “${f}”` : `Search notes for “${f}”`)));
  const list = $("ns-list");
  list.replaceChildren(...kids.filter(Boolean));
  list.scrollTop = list.scrollHeight;
}
// + on the phone asks: a note or a project.
$("lb-new").addEventListener("click", () => { $("new-sheet").hidden = false; $("nw-note").focus(); });
$("nw-note").addEventListener("click", () => { closeOverlay("new-sheet"); openCapture(); });
$("nw-list").addEventListener("click", () => { closeOverlay("new-sheet"); openCapture(null, null, null, true); });
$("nw-project").addEventListener("click", () => { closeOverlay("new-sheet"); openNewProject(); });
$("nw-study").addEventListener("click", () => { closeOverlay("new-sheet"); openNewStudy(); });
$("new-sheet").addEventListener("click", (e) => { if (e.target.id === "new-sheet") closeOverlay("new-sheet"); });
$("lb-open").addEventListener("click", openNav);
$("ns-q").addEventListener("input", renderNav);
$("ns-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("ns-q").value.trim();
  if (!v) return;
  closeNav();
  // A search is on: the words narrow it, one more chip (HOP-92). "Search all notes" in the sheet starts afresh.
  if (state.q) { addChip({ raw: v }); return; }
  newSearch(v);
});
// Search covers every note, so the project filter goes, and the bar says so.
function newSearch(v) {
  setView(null);
  state.project = null; state.topic = null; state.topics = []; renderPills(); $("subpills").hidden = true;
  clearTimeout(searchTimer); startSearch(v); resetFeed();
}
$("nav-sheet").addEventListener("click", (e) => { if (e.target.id === "nav-sheet") closeNav(); });
// ---------- Look back (HOP-19, 10 Dec 2026) ----------
// A daily round of ten old notes, one at a time, after Readwise's Daily Review: passages (quotes and book pages) take
// up to half, one per book. Keep (bottom left, by Keith's thumb) sends a note away for longer each time; Forget moves it
// to the Bin. A swipe moves the card towards the button it means (left keeps, right forgets), as do the arrow keys.
const rv = { notes: [], i: 0, counts: null, busy: false };
const KEEP_BACK = ["4 weeks", "10 weeks", "6 months", "a year"];
async function openLookBack() {
  $("review-sheet").hidden = false;
  $("rv-stage").replaceChildren(el("p", { class: "muted rv-wait" }, "Finding notes from before…"));
  $("rv-actions").hidden = true; $("rv-count").textContent = "";
  try {
    const r = await api({ action: "look_back" });
    rv.notes = r.notes; rv.i = 0; rv.counts = r;
    renderLookBack();
  } catch (e) { $("rv-stage").replaceChildren(el("p", { class: "muted rv-wait" }, `Couldn't load today's notes: ${e.message}`)); }
}
const savedWhen = (d) => {
  const t = new Date(d);
  if (!d || t.getFullYear() < 1990) return "saved long ago";
  return `saved ${t.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`;
};
function rvSlug(n) {
  const what = n.passage ? (n.format === "quote" ? "A passage" : "Book pages") : n.format === "list" ? "A list" : n.host ? "A link" : n.image && !n.text ? "A picture" : "A note";
  return [what, savedWhen(n.created_at), n.kept_before ? `kept ${n.kept_before === 1 ? "once" : `${n.kept_before} times`} before` : null].filter(Boolean).join(" · ");
}
function rvCard(n) {
  const title = n.display_title || n.title;
  // display_title stands in for a file-name title ("Screenshot (4 Dec 2024 07:23:17)"). A quote's title is often its own first words; it would only repeat them.
  const showTitle = title && !(n.text && n.text.slice(0, 40).includes(title.slice(0, 24)));
  const items = Array.isArray(n.list_items) ? n.list_items.slice(0, 12) : [];
  return el("article", { class: `rv-card${n.passage ? " passage" : ""}`, "data-id": n.id },
    el("p", { class: "rv-slug" }, rvSlug(n)),
    n.image && !n.passage ? el("img", { class: "rv-img", src: n.image, alt: "", loading: "eager" }) : null,
    showTitle ? el("h3", { class: "rv-title" }, title) : null,
    n.text ? el("div", { class: "rv-text" }, ...n.text.split(/\n{2,}/).slice(0, 12).map((para) => el("p", {}, para))) : null,
    items.length ? el("ul", { class: "rv-list" }, ...items.map((x) => el("li", {}, `${x.checked ? "☑" : "☐"} ${x.text ?? ""}`))) : null,
    !n.text && !items.length && n.summary ? el("p", { class: "rv-text muted" }, n.summary) : null,
    n.work ? el("p", { class: "rv-from" }, "From ", el("cite", {}, n.work.title), n.work.author ? `, ${n.work.author}` : "") : null,
    n.host ? el("p", { class: "rv-from" }, n.host) : null,
    n.why_saved ? el("p", { class: "rv-why" }, el("span", { class: "rv-why-k" }, "You saved it "), `“${n.why_saved}”`) : null,
    n.more ? el("button", { type: "button", class: "rv-more", onclick: () => rvOpen(n) }, "Read the rest") : null,
  );
}
function renderLookBack() {
  const c = rv.counts, n = rv.notes[rv.i];
  $("rv-count").textContent = c && c.total ? `${Math.min(c.total - c.left + 1, c.total)} of ${c.total}` : "";
  if (!n) {
    $("rv-actions").hidden = true; $("rv-count").textContent = "";
    $("rv-stage").replaceChildren(!c?.total
      ? el("div", { class: "rv-end" }, risoTick("hourglass-medium"), el("h3", {}, "Nothing to look back on yet"), el("p", { class: "muted" }, "Notes come back here a month after you save them."))
      : el("div", { class: "rv-end" }, risoTick(), el("h3", {}, "Done for today"),
        el("p", { class: "muted" }, [c.kept ? `${c.kept} kept` : null, c.forgot ? `${c.forgot} in the Bin` : null].filter(Boolean).join(", ") + ". A new round tomorrow."),
        el("button", { type: "button", class: "chip-btn", onclick: () => closeLookBack() }, "Back to Hopper")));
    return;
  }
  $("rv-actions").hidden = false;
  const card = rvCard(n);
  swipeCard(card);
  $("rv-stage").replaceChildren(card);
  $("rv-stage").scrollTop = 0;
}
function swipeCard(card) {
  let x0 = null, y0 = 0, dx = 0, sideways = null;
  card.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") return; x0 = e.clientX; y0 = e.clientY; dx = 0; sideways = null; });
  card.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    dx = e.clientX - x0;
    if (sideways === null && (Math.abs(dx) > 10 || Math.abs(e.clientY - y0) > 10)) sideways = Math.abs(dx) > Math.abs(e.clientY - y0);
    if (!sideways) return;
    card.classList.add("dragging");
    card.style.translate = `${dx}px 0`;
    card.dataset.toward = dx < -60 ? "keep" : dx > 60 ? "forget" : "";
  });
  const end = () => {
    if (x0 === null) return;
    x0 = null; card.classList.remove("dragging");
    if (sideways && Math.abs(dx) > 90) answerLookBack(dx < 0 ? "keep" : "forget");
    else { card.style.translate = ""; card.dataset.toward = ""; }
  };
  card.addEventListener("pointerup", end); card.addEventListener("pointercancel", end);
}
async function answerLookBack(answer) {
  const n = rv.notes[rv.i];
  if (!n || rv.busy) return;
  rv.busy = true;
  const card = $("rv-stage").querySelector(".rv-card");
  if (card && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    card.classList.add(answer === "keep" ? "out-keep" : "out-forget");
    await new Promise((r) => setTimeout(r, 200));
  }
  rv.i += 1; renderLookBack();
  try {
    const c = await api({ action: "look_back_answer", id: n.id, answer });
    rv.counts = c; state.lookBack = { ...(state.lookBack || {}), ...c }; renderLookBack();
    const back = KEEP_BACK[Math.min(n.kept_before + 1, KEEP_BACK.length) - 1];
    toast(answer === "keep" ? `Kept · back in ${back}` : "Moved to the Bin", { label: "Undo", onclick: () => undoLookBack(n) });
  } catch (e) { rv.i -= 1; renderLookBack(); toast(e.message); }
  rv.busy = false;
}
async function undoLookBack(n) {
  try {
    const c = await api({ action: "look_back_answer", id: n.id, answer: "undo" });
    // Put the note back in front of the round, whether or not the round has moved on since.
    rv.notes.splice(rv.i, 0, n); rv.notes = rv.notes.filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);
    rv.i = rv.notes.indexOf(n); rv.counts = c; state.lookBack = { ...(state.lookBack || {}), ...c };
    if (!$("review-sheet").hidden) renderLookBack();
    if (state.boards) renderKinds();
  } catch (e) { toast(e.message); }
}
function rvOpen(n) { closeLookBack(); openNote(n.id); }
function closeLookBack() { closeOverlay("review-sheet"); if (state.boards && !$("boards").hidden) renderKinds(); }
$("rv-keep").addEventListener("click", () => answerLookBack("keep"));
$("rv-close").addEventListener("click", () => closeLookBack());
$("rv-forget").addEventListener("click", () => answerLookBack("forget"));
$("rv-open").addEventListener("click", () => { const n = rv.notes[rv.i]; if (n) rvOpen(n); });
addEventListener("keydown", (e) => {
  if ($("review-sheet").hidden || e.target.closest?.("input, textarea, [contenteditable]")) return;
  if (e.key === "Escape") { e.preventDefault(); closeLookBack(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); answerLookBack("keep"); }
  else if (e.key === "ArrowRight") { e.preventDefault(); answerLookBack("forget"); }
  else if (e.key === "Enter" && !e.target.closest?.("button")) { const n = rv.notes[rv.i]; if (n) rvOpen(n); }
});

for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => closeOverlay(b.dataset.close));
function closeOverlay(id) { $(id).hidden = true; }

boot();

// Coming back to the app (switching from another app or tab) counts as an open too.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && booted) track("open"); });
