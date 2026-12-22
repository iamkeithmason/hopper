"""Narrowing a search step by step (HOP-92, 16 Dec 2026; Keith picked "Tap to narrow", after Pinterest's guided search).

Checks that a search offers its next steps (kinds, colours, times, projects, each with a count) as chips, that Enter
turns what's typed into a chip and the next words narrow it, that tapping an offered step adds it, that tapping a chip
or Backspace in an empty field takes one off, and that the phone shows the chips and the steps in one row above the
bar, with "Narrow" in the sheet as what Enter does and a fresh search one row up. Runs the real app against a fake API
in headless Chrome.
Run:  python3 tests/search_chips_check.py      (CHIPS_SHOTS=dir to save screenshots)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("CHIPS_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PROJECTS = [{ id: "l", name: "Lurûn", notes: 712, topics: 2, description: "", last_activity: "2026-12-07", pinned: false, cover: [] }];
const fakeCard = (i) => ({ id: String(i).padStart(8, "0") + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i, excerpt: "Some words for note " + i, format: "note", created_at: "2026-11-2" + (i % 9) + "T20:00:00Z", projects: [], image: null });
// The fake server reads typed steps as Hopper does for the few the check uses.
const read = (c) => c.raw === undefined ? c
  : /^last month$/i.test(c.raw) ? { t: "time", label: "Last month", from: "2026-11-01", to: "2026-12-01" }
  : /^-/.test(c.raw) ? { t: "not", v: c.raw.slice(1), label: c.raw.slice(1) } : { t: "word", v: c.raw, label: c.raw };
const OFFER = [
  { t: "kind", v: "photo", label: "Photography", count: 9 }, { t: "colour", v: "black", label: "black", hex: "#111111", count: 5 },
  { t: "time", label: "This year", from: "2026-01-01", to: "2027-01-01", count: 8 }, { t: "project", v: "l", label: "Lurûn", count: 4 }];
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: [] }, boards: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [1, 2, 3, 4, 5, 6].map((i) => fakeCard(i)) };
  else if (b.action === "search") {
    const chips = (b.chips || []).map(read), n = Math.max(1, 12 - 3 * chips.length);
    r = { notes: [...Array(n)].map((_, i) => fakeCard(i + 1)), chips, total: n,
          narrow: OFFER.filter((s) => !chips.some((c) => c.t === s.t && c.label === s.label)) };
  }
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


def chrome():
    for p in ("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
        if os.path.isfile(p):
            return p
    return None


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    stub = STUB
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: stub, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)
    def shot(pg, name, full=False):
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"chips-{name}.png"), full_page=full)
    searches = "() => CALLS.filter((c) => c.action === 'search')"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        chips_in = lambda pg, sel: pg.eval_on_selector_all(sel + " .qchip:not(.sugg):not(.filter)", "(cs) => cs.map((c) => c.textContent)")

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=2 if SHOTS else 1)
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        pg.fill("#q", "furniture"); pg.wait_for_timeout(900)
        last = pg.evaluate(searches)[-1]
        check(last.get("q") == "furniture" and last.get("chips") == [], f"typing still searches as you go ({last})")
        sugg = pg.eval_on_selector_all("#narrow .qchip.sugg", "(cs) => cs.map((c) => c.textContent)")
        check(pg.is_visible("#narrow") and sugg == ["Photography9", "black5", "This year8", "Lurûn4"], f"the results offer the next steps with counts ({sugg})")
        check(pg.locator("#narrow .qchip.colour .colour-dot").count() == 1, "a colour step shows its swatch")
        pg.press("#q", "Enter"); pg.wait_for_timeout(600)
        last = pg.evaluate(searches)[-1]
        check(last.get("q") == "" and last.get("chips") == [{"raw": "furniture"}], f"Enter makes a chip of what's typed ({last})")
        check(chips_in(pg, "#q-chips") == ["furniture"] and pg.input_value("#q") == "" and pg.get_attribute("#q", "placeholder") == "Narrow it…",
              "the chip sits in the field, which empties for the next step")
        pg.click("#narrow .qchip.sugg:has-text('black')"); pg.wait_for_timeout(600)
        last = pg.evaluate(searches)[-1]
        check([c.get("label", c.get("raw")) for c in last["chips"]] == ["furniture", "black"], f"tapping an offered step adds it ({last['chips']})")
        check("black" not in pg.inner_text("#narrow"), "a step taken is no longer offered")
        pg.fill("#q", "last month"); pg.press("#q", "Enter"); pg.wait_for_timeout(600)
        check(chips_in(pg, "#q-chips") == ["furniture", "black", "Last month"] and pg.locator("#q-chips .qchip.time").count() == 1,
              f"a typed time becomes a time chip ({chips_in(pg, '#q-chips')})")
        st = pg.inner_text("#status")
        check(st == "3 notes for furniture · black · Last month", f"the status says what the steps found ({st})")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        shot(pg, "desktop")
        pg.focus("#q"); pg.keyboard.press("Backspace"); pg.wait_for_timeout(600)
        check(chips_in(pg, "#q-chips") == ["furniture", "black"], "Backspace in an empty field takes the last chip off")
        pg.click("#q-chips .qchip:has-text('furniture')"); pg.wait_for_timeout(600)
        check(chips_in(pg, "#q-chips") == ["black"], "tapping a chip takes it off")
        pg.click("#pills button >> nth=0") if pg.locator("#pills button").count() else None
        pg.click(".wm-home >> nth=0"); pg.wait_for_timeout(600)
        check(chips_in(pg, "#q-chips") == [] and pg.is_hidden("#narrow"), "going home clears the chips and the steps")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True, device_scale_factor=2 if SHOTS else 1)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800)
        ph.tap("#lb-open"); ph.wait_for_timeout(300)
        ph.fill("#ns-q", "chairs"); ph.press("#ns-q", "Enter"); ph.wait_for_timeout(700)
        last = ph.evaluate(searches)[-1]
        check(last.get("q") == "chairs" and last.get("chips") == [], f"phone: the sheet starts a search ({last})")
        row = ph.locator("#lb-narrow")
        check(row.is_visible() and ph.locator("#lb-narrow .qchip.sugg").count() == 4, "phone: the next steps sit above the bar")
        rb, bar = row.bounding_box(), ph.locator("#lb-open").bounding_box()
        check(rb["y"] + rb["height"] <= bar["y"], "phone: the row is above the bar, not over it")
        shot(ph, "phone-first")
        ph.tap("#lb-open"); ph.wait_for_timeout(300)
        ph.fill("#ns-q", "black"); ph.wait_for_timeout(200)
        names = ph.eval_on_selector_all("#ns-list > *", "(r) => r.map((x) => x.textContent)")
        check(names[-1] == "Narrow “chairs” to “black”" and names[-2] == "Search all notes for “black”",
              f"phone: with a search on, the sheet offers to narrow it (nearest the thumb) or start again ({names[-2:]})")
        shot(ph, "phone-sheet")
        ph.press("#ns-q", "Enter"); ph.wait_for_timeout(700)
        last = ph.evaluate(searches)[-1]
        check([c.get("label", c.get("raw")) for c in last["chips"]] == ["chairs", "black"] and last.get("q") == "",
              f"phone: Enter in the sheet narrows ({last})")
        check(chips_in(ph, "#lb-narrow") == ["chairs", "black"], "phone: the chips so far lead the row")
        ph.tap("#lb-narrow .qchip.sugg:has-text('This year')"); ph.wait_for_timeout(700)
        check(chips_in(ph, "#lb-narrow") == ["chairs", "black", "This year"], "phone: tapping a step adds it to the row")
        check(ph.evaluate("innerWidth >= document.documentElement.scrollWidth"), "phone: the row never widens the page")
        hint = ph.text_content("#lb-hint")
        check(hint == "· “chairs black This year”", f"phone: the bar says what's searched ({hint})")
        shot(ph, "phone-narrowed")
        ph.tap("#lb-narrow .qchip:not(.sugg):has-text('black')"); ph.wait_for_timeout(700)
        check(chips_in(ph, "#lb-narrow") == ["chairs", "This year"], "phone: tapping a chip takes it off")
        ph.tap("#lb-open"); ph.wait_for_timeout(300)
        ph.fill("#ns-q", "lamps"); ph.wait_for_timeout(200)
        ph.tap("#ns-list .ns-row:has-text('Search all notes for')"); ph.wait_for_timeout(700)
        last = ph.evaluate(searches)[-1]
        check(last.get("q") == "lamps" and last.get("chips") == [] and chips_in(ph, "#lb-narrow") == [], f"phone: a fresh search drops the chips ({last})")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
