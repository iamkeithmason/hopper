"""Through the hopper (8 Dec 2026, Keith): while Hopper's background sweeps have work waiting, the boards home shows a
progress bar for the slowest step, and a note whose own steps still wait ends with its checkpoints.

Checks that the bar shows the step with the longest wait ("Hopper has read 475 of 1,003 pictures · about 4 days to
go"), names how many other steps wait, carries progressbar values, and is gone when nothing waits; that on a phone it
sits on its own line below the project count and above the bar; that a note with a waiting step ends with Saved,
Filed, Searchable, Words and Design read, the waiting one marked with its wait; and that a note whose steps are all
done shows no checkpoints. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/status_check.py      (STATUS_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("STATUS_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/icon-" + (n % 2 ? 192 : 512) + ".png" });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 692, topics: 25, sections: 25, description: "Worldbuilding.", cover: [PIC(1), PIC(2), PIC(3)] },
  { id: "e", name: "Essays", notes: 274, topics: 22, description: "Essays.", cover: [PIC(2)] },
].map((p) => ({ ...p, last_activity: "2026-12-08", pinned: false }));
const step = (key, label, unit, done, total, hours) => ({ key, label, unit, done, total, waiting: total - done, hours });
window.STATUS = { waiting: true, steps: [
  step("filed", "Filed", "note", 2591, 2591, 0), step("searchable", "Searchable", "note", 2591, 2591, 0),
  step("words", "Words", "picture", 879, 904, 0.7), step("design", "Design read", "picture", 475, 1003, 88),
  step("book", "Book pages", "note", 21, 21, 0), step("motion", "Motion", "clip", 8, 8, 0)] };
const through = (designDone) => [
  { key: "saved", label: "Saved", done: true, at: "2026-12-08T14:05:00Z" },
  { key: "filed", label: "Filed", done: true, hours: 0 }, { key: "searchable", label: "Searchable", done: true, hours: 0 },
  { key: "words", label: "Words", done: true, hours: 0 },
  { key: "design", label: "Design read", done: designDone, hours: designDone ? 0 : 50 }];
const NOTE = (id, designDone) => ({ id, locked: false, title: "Misty cedar forest", body: "", format: "image", created_at: "2026-12-08T14:05:00Z",
  why_saved: "Pinterest board World Building", tags: [{ kind: "project", name: "Lurûn" }],
  sections: [{ id: "s1", name: "Arehalrim", project: "Lurûn", filed: true }], images: [], links: [], through: through(designDone) });
const CARD = (id) => ({ id, locked: false, title: "Note " + id.slice(-1), excerpt: "Words", format: "note", created_at: "2026-12-08T14:05:00Z" });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 2591 }, boards: [] };
  else if (b.action === "status") r = window.STATUS;
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : ["n0000001", "n0000002"].map(CARD) };
  else if (b.action === "note") r = { note: NOTE(b.id, b.id.endsWith("2")), related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""



def to_boards(pg):
    """Hopper opens on every note (15 Dec 2026); the project boards are a tap on the Projects | Notes switch."""
    pg.locator("#notes-head .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(500)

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
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB, js, count=1, flags=re.M)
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
    def shot(pg, name):
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"status-{name}.png"))
    box = lambda pg, sel: pg.locator(sel).bounding_box()

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(900); to_boards(pg)
        check(pg.is_visible("#hstat"), "the boards home shows Hopper's progress while work waits")
        text = pg.inner_text("#hstat")
        check("Hopper has read 475 of 1,003 pictures" in text and "about 4 days to go" in text,
              f"the bar names the slowest step, its count and its wait ({text!r})")
        check("1 other step waiting" in text, f"and how many other steps wait ({text!r})")
        check(pg.get_attribute("#hstat .hs-bar", "aria-valuenow") == "475" and pg.get_attribute("#hstat .hs-bar", "aria-valuemax") == "1003",
              "the bar is a progressbar with its values")
        w = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('#hstat .hs-bar i')).width) / document.querySelector('#hstat .hs-bar').clientWidth")
        check(0.45 < w < 0.49, f"the bar fills to the share done ({w:.2f})")
        meta, st = box(pg, "#boards-meta"), box(pg, "#hstat")
        check(st["x"] > meta["x"] + meta["width"] and abs((st["y"] + st["height"] / 2) - (meta["y"] + meta["height"] / 2)) < 16,
              "on a computer it sits beside the project count")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        shot(pg, "desktop-home")

        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(600)
        pg.click('#feed .card[data-id="n0000001"]' if pg.locator('#feed .card[data-id="n0000001"]').count() else "#feed .card >> nth=0")
        pg.wait_for_timeout(900)
        labels = pg.eval_on_selector_all("#d-body .thru .step .t", "(s) => s.map((x) => x.textContent)")
        check(labels == ["Saved", "Filed", "Searchable", "Words", "Design read"], f"a note with a waiting step ends with its checkpoints ({labels})")
        check(pg.locator("#d-body .thru .step.wait").count() == 1 and "about 2 days" in pg.inner_text("#d-body .thru .step.wait"),
              "the waiting checkpoint is marked with its wait")
        subs = pg.eval_on_selector_all("#d-body .thru .step.done .s", "(s) => s.map((x) => x.textContent)")
        check(subs[:3] == ["8 Dec", "Lurûn · Arehalrim", "by meaning"], f"done checkpoints say when, where and how ({subs})")
        shot(pg, "desktop-note-waiting")
        pg.go_back(); pg.wait_for_timeout(700)
        pg.click("#feed .card >> nth=1"); pg.wait_for_timeout(900)
        check(pg.locator("#d-body .thru").count() == 0, "a note whose steps are all done shows no checkpoints")
        check(not errors, f"no script errors on a computer ({errors[:2]})")
        pg.close()

        # ---- nothing waiting ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        pg.route("**/app.js", lambda route: route.fulfill(status=200, content_type="text/javascript",
            body=js.replace("step(\"design\", \"Design read\", \"picture\", 475, 1003, 88)", "step(\"design\", \"Design read\", \"picture\", 1003, 1003, 0)")
                   .replace("step(\"words\", \"Words\", \"picture\", 879, 904, 0.7)", "step(\"words\", \"Words\", \"picture\", 904, 904, 0)")))
        pg.goto(url); pg.wait_for_timeout(900); to_boards(pg)
        check(pg.is_hidden("#hstat"), "the bar is gone when nothing waits")
        pg.close()

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(900); to_boards(ph)
        meta, st, bar = box(ph, "#boards-meta"), box(ph, "#hstat"), box(ph, "#lb-open")
        check(st and st["y"] >= meta["y"] + meta["height"] and st["y"] + st["height"] <= bar["y"] and st["width"] > 300,
              f"phone: the progress has its own line below the project count and above the bar ({st})")
        check(ph.evaluate("document.documentElement.scrollWidth <= innerWidth"), "phone: nothing widens the page")
        shot(ph, "phone-home")
        ph.click('.board[data-project="l"]'); ph.wait_for_timeout(600)
        ph.click("#feed .card >> nth=0"); ph.wait_for_timeout(900)
        ph.locator("#d-body .thru").scroll_into_view_if_needed(); ph.wait_for_timeout(200)
        steps = ph.eval_on_selector_all("#d-body .thru .step", "(s) => s.map((x) => x.getBoundingClientRect().right)")
        check(len(steps) == 5 and max(steps) <= 412, f"phone: five checkpoints fit across the note ({steps})")
        shot(ph, "phone-note-waiting")
        check(not perr, f"no script errors on a phone ({perr[:2]})")
        b.close()

    srv.shutdown()
    if failures:
        print(f"\n{len(failures)} check(s) failed"); sys.exit(1)
    print("\nAll status checks passed")


if __name__ == "__main__":
    main()
