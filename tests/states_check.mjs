// Page states check (HOP-70): app/api/_states.js against a local page with a search bar whose panels open on a click, a menu
// that opens on hover, one inside a shadow root, a second page behind a new-tab link, and a cookie banner.
// Checks that steps find things by their words, that each capture shows its state, that a second page is cleared of its
// banner too, and that what can't or mustn't be done stops the run with a reason, a picture and the names on the screen.
// Run from anywhere once app has its packages:  cd app && npm install && node ../tests/states_check.mjs
// CHROME=/path/to/chrome picks the browser. STATES_SHOTS=dir keeps the pictures.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const puppeteer = createRequire(path.join(here, "../app/package.json"))("puppeteer-core");
const { captureStates, readSteps } = await import(path.join(here, "../app/api/_states.js"));
const { allowed } = await import(path.join(here, "../app/api/shot.js"));

const html = fs.readFileSync(path.join(here, "fixtures/states-page.html"), "utf8");
const two = html.replace("<title>Stays", "<title>Step two").replace("<b>Stays</b>", "<b>Step two of the flow</b>");
const srv = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(q.url === "/two" ? two : html); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`;
const chrome = process.env.CHROME
  || ["/opt/pw-browsers/chromium/chrome-linux64/chrome", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"].find((p) => fs.existsSync(p));
// A browser for each run, as on Vercel: a tab in the background stops painting. Four at a time.
let free = 4;
const queue = [];
async function withBrowser(use) {
  if (free) free--; else await new Promise((r) => queue.push(r));
  const browser = await puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox"], headless: "shell" });
  try { return await use(browser); } finally { await browser.close(); const next = queue.shift(); if (next) next(); else free++; }
}

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const brief = (r) => ({ ...r, states: r.states?.map(({ image: _i, ...s }) => s), look: r.look && { ...r.look, image: undefined } });
const local = (u) => u.startsWith(url) || allowed(u);
const run = async (steps, opts = {}) => {
  const read = readSteps(steps);
  if (read.error) return read;
  const r = await withBrowser((b) => captureStates(b, url, read.steps, { ua: "Hopper-test", allowed: local, started: Date.now(), ...opts }));
  if (process.env.STATES_SHOTS) for (const s of r.states ?? []) fs.writeFileSync(path.join(process.env.STATES_SHOTS, `${s.label}.jpg`), Buffer.from(s.image, "base64"));
  return r;
};
const shut = (label) => ({ do: "capture", label });

try {
  // Reading the steps.
  check(readSteps([{ do: "click", on: "x" }]).error?.includes("no step captures"), "steps with no capture are refused");
  check(readSteps([{ do: "dance" }]).error?.startsWith("step 1: do must be"), "an unknown step is refused");
  check(readSteps([shut("A"), shut("a")]).error?.includes("two captures"), "two captures can't share a name");
  check(readSteps([{ do: "press", key: "F5" }, shut("A")]).error?.includes("one of"), "only plain keys");
  check(readSteps(Array(7).fill(0).map((_, i) => shut(`s${i}`))).error?.includes("at most 6"), "six captures at most");
  check(!allowed("http://169.254.169.254/") && allowed("https://example.com/"), "only the public web");

  const jobs = await Promise.all([
    run([{ do: "click", on: "where" }, shut("Where open"), { do: "type", on: "Destination", text: "Lis" }, { do: "wait", on: "Lisbon, Portugal" }, shut("Where typed"),
      { do: "press", key: "escape" }, { do: "click", on: "When" }, shut("When open"), { do: "press", key: "Escape" }, { do: "click", on: "Who" }, shut("Who open")]),
    run([{ do: "hover", on: "Products" }, shut("Menu"), { do: "click", on: "Account" }, shut("Account")]),
    run([{ do: "click", on: "Next step" }, { do: "click", selector: "#when" }, shut("Second page")]),
    run([{ do: "click", on: "Do nothing" }, shut("Same")]),
    run([{ do: "click", on: "Where" }, { do: "click", on: "Checkout" }, shut("Never")]),
    run([]),
    run([{ do: "type", on: "Your email", text: "a@b.c" }, shut("Never")]),
    run([{ do: "type", on: "Password", text: "x" }, shut("Never")]),
    run([{ do: "click", on: "Currency" }, shut("Never")]),
    run([{ do: "click", on: "Where" }, shut("Phone")], { view: "phone" }),
    run([{ do: "scroll", on: "Far button" }, shut("Far")]),
    run([{ do: "click", on: "Where" }, shut("Never")], { budget: 1000 }),
  ]);
  const [flow, menus, second, same, lost, look, email, pass, native, phone, far, slow] = jobs;
  const all = (r, ...labels) => r.states?.map((s) => s.label).join() === labels.join();
  check(all(flow, "Where open", "Where typed", "When open", "Who open"), "a flow gives one picture a capture, in order", brief(flow));
  check(flow.states?.every((s) => s.changed_pct > 0.2), "each one shows something new", brief(flow).states);
  check(flow.states?.[1].after.join() === 'typed "Lis" in "Destination"', "each says what was done since the one before", flow.states?.[1].after);
  check(flow.overlays?.clicked === "Reject all", "the banner is declined first", flow.overlays);
  check(all(menus, "Menu", "Account") && menus.states.every((s) => s.changed_pct > 0.1), "a hover menu and one in a shadow root", brief(menus));
  check(all(second, "Second page") && second.final_url?.endsWith("/two") && second.states[0].url.endsWith("/two"), "a new-tab link is followed in the same tab", brief(second));
  check(same.states?.[0].changed_pct < 0.2, "a click that did nothing shows as no change", brief(same));
  check(lost.stuck?.step === 2 && lost.stuck.why.includes("Checkout") && !lost.states, "a missing thing stops the run and keeps nothing", brief(lost));
  check(lost.look?.on_screen?.includes("Destination") && lost.look.image.length > 1000, "and gives the screen and its names", brief(lost).look);
  check(look.look?.on_screen?.some((n) => n.startsWith("Where")) && look.look.further_down.includes("Far button") && !look.states, "no steps only looks", brief(look));
  check(!look.look?.on_screen?.some((n) => /accept all/i.test(n)), "the banner's buttons aren't offered", look.look?.on_screen);
  check([email, pass].every((r) => r.stuck?.why.includes("doesn't type")), "nothing is typed into email or password fields", [brief(email), brief(pass)]);
  check(native.stuck?.why.includes("drop-down"), "a plain drop-down says why it can't be shown", brief(native));
  check(all(phone, "Phone") && phone.states[0].changed_pct > 0.2, "a tap on a phone", brief(phone));
  check(far.states?.[0].top > 500, "a scroll records how far down", brief(far).states);
  check(slow.stuck?.why.startsWith("out of time") && !slow.states, "out of time stops the run", brief(slow));
  const inside = await run([{ do: "click", on: "Inside" }, shut("Never")]);
  check(Boolean(inside.error || inside.stuck) && !inside.states, "a step into a private address keeps nothing", brief(inside));
} finally {
  srv.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
