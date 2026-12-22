"""Capture the whole page (HOP-69): the note menu's way to give a lightly saved page its screenshots later.

Runs the real app against a fake API in headless Chrome at phone size. Checks:
- a saved page without screenshots offers it; one with them, a note without a link and a locked note don't
- choosing it asks for the upgrade once, says it takes a while, then shows the note again with its screenshots
- a refusal is shown in the API's words, and a note left in the meantime isn't reopened
Run:  python3 tests/upgrade_check.py      (UPGRADE_SHOTS=dir saves a screenshot of the menu)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("UPGRADE_SHOTS")

STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const id = (i) => "00000000-0000-0000-0000-" + String(i).padStart(12, "0");
const PIC = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="teal"/></svg>');
const cardOf = (i) => ({ id: id(i), locked: false, format: "note", created_at: new Date(Date.UTC(2026, 11, 7) - i * 3600e3).toISOString(),
  title: "Note " + i, excerpt: "words ".repeat(5 + (i * 7) % 30), image: i % 3 ? PIC : null, projects: [] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
window.CALLS = []; window.DONE = {};
const PAGE = { url: "https://example.com/", page_title: "Example", fetch_status: "ok" };
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {}, status = 200;
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : Array.from({ length: 6 }, (_, i) => cardOf(i)) };
  else if (b.action === "note") { const i = Number(b.id.slice(-12));
    r = { note: i === 3 ? { id: b.id, locked: true, title: "Locked", created_at: cardOf(3).created_at } : { ...cardOf(i), body: null, tags: [], links: i === 2 ? [] : [PAGE],
      images: i === 1 || window.DONE[i] ? [{ id: "s" + i, url: PIC, width: 300, height: 200, role: "first-screen-1440", page: PAGE.url }] : [] }, related: [] }; }
  else if (b.action === "upgrade") { const i = Number(b.id.slice(-12)); await wait(500);
    if (i === 4) { status = 502; r = { error: "the page wouldn't open without signing in" }; } else { window.DONE[i] = true; r = { ok: true, kept: 3 }; } }
  return new Response(JSON.stringify(r), { status });
};
"""


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class App(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(App, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        nid = lambda i: f"00000000-0000-0000-0000-{i:012d}"
        def open_(i):
            pg.click(f'#feed .card[data-id="{nid(i)}"]'); pg.wait_for_selector("#detail:not([hidden])"); pg.wait_for_timeout(600)
        def shut(): pg.click("#d-back"); pg.wait_for_timeout(500)
        upgrades = lambda: pg.evaluate("CALLS.filter((c) => c.action === 'upgrade').map((c) => c.id)")
        pg.goto(url); pg.wait_for_selector("#feed .card")

        for i, want, what in [(0, True, "a page saved lightly offers the full capture"), (1, False, "one with its screenshots doesn't"),
                              (2, False, "nor a note without a link"), (3, False, "nor a locked note")]:
            open_(i); pg.click("#d-more2"); pg.wait_for_timeout(200)
            check(pg.is_visible("#d-capture") == want, what)
            if i == 0 and SHOTS: pg.screenshot(path=os.path.join(SHOTS, "menu.png"))
            pg.click("#d-more2"); shut()

        open_(0); pg.click("#d-more2"); pg.click("#d-capture"); pg.wait_for_timeout(150)
        check(pg.is_hidden("#d-menu") and "about a minute" in pg.inner_text("#toast"), "choosing it closes the menu and says how long it takes")
        pg.wait_for_timeout(1300)
        check(upgrades() == [nid(0)], "one upgrade is asked for")
        pg.click("#d-more2"); check(pg.is_hidden("#d-capture"), "the note comes back with its screenshots, so the offer goes"); pg.click("#d-more2"); shut()

        open_(4); pg.click("#d-more2"); pg.click("#d-capture"); pg.wait_for_timeout(900)
        check("without signing in" in pg.inner_text("#toast"), "a refusal is shown in its own words"); shut()

        open_(5); pg.click("#d-more2"); pg.click("#d-capture"); pg.wait_for_timeout(100); shut(); pg.wait_for_timeout(900)
        check(pg.is_hidden("#detail"), "a note left in the meantime isn't reopened")
        check(not errs, f"no page errors ({errs})")
        b.close()
    srv.shutdown()
    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
