"""Empty and done states wear the riso mark (Keith chose "Build all eight as shown", 10 Dec 2026).

The mark is Look back's done tick (overcut: an ink block with the icon knocked out to the paper, over a pink plate out
of register). Checks that each state shows it with its heading and a way on: All sorted (an empty Unsorted inbox), No
suggestions waiting (an empty Suggested list), Nothing here yet (a project with no notes, in the project's own ink),
The Bin is empty (and Empty Bin hides), Nothing archived, Nothing close to a search (the small mark), and Nothing to
look back on yet; that the ways on work; and that the state goes when the view changes.
Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/empty_states_check.py      (EMPTY_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("EMPTY_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/icon-" + (n % 2 ? 192 : 512) + ".png" });
const NOTE = (i) => ({ id: "n" + i, locked: false, title: "Note " + i, format: "note", text: "Words", created_at: "2026-12-0" + (1 + i % 8) + "T10:00:00Z", tags: [] });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 20, topics: 2, sections: 2, cover: [PIC(1)], suggested: 0 },
  { id: "t", name: "Tellings", notes: 0, topics: 0, cover: [], ink: "teal", icon: "feather", suggested: 0 },
  { id: "e", name: "Essays", notes: 4, topics: 0, cover: [PIC(2)], suggested: 2 },
].map((p) => ({ ...p, last_activity: "2026-12-08", pinned: false }));
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 24 }, boards: [], look_back: { total: 0, left: 0, kept: 0, forgot: 0 } };
  else if (b.action === "status") r = { steps: [] };
  else if (b.action === "topics") r = b.project_id === "l" ? { sections: true, topics: [{ name: "Houses", notes: 10, cover: [] }, { name: "Roads", notes: 10, cover: [] }] } : { topics: [] };
  else if (b.action === "feed") {
    if (b.unsorted) r = { notes: [], unsorted: 0 };
    else if (b.suggested) r = { notes: [], suggested: 0 };
    else if (b.archived || b.project_id === "t") r = { notes: [] };
    else r = { notes: [0, 1, 2, 3].map(NOTE) };
  }
  else if (b.action === "bin") r = { notes: [], bin_days: 30, total: 0 };
  else if (b.action === "search") r = { notes: [] };
  else if (b.action === "look_back") r = { day: "2026-12-10", total: 0, left: 0, kept: 0, forgot: 0, notes: [] };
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


MARK = """(sel) => { const m = document.querySelector(sel + ' .riso-tick'); if (!m) return null;
  const s = getComputedStyle(m), a = getComputedStyle(m, '::after'), b = getComputedStyle(m, '::before');
  return { w: m.getBoundingClientRect().width, ink: a.backgroundColor, plate: b.backgroundColor,
    icon: m.querySelector('use').getAttribute('href'), h: document.querySelector(sel + ' h3')?.textContent || '' }; }"""
BLUE, PINK, TEAL = "rgb(0, 120, 191)", "rgb(255, 72, 176)", "rgb(0, 131, 138)"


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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, name + ".png"))

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for label, vp in (("desktop", {"width": 1280, "height": 900}), ("phone", {"width": 390, "height": 844})):
            pg = b.new_page(viewport=vp, device_scale_factor=2 if SHOTS else 1)
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)

            pg.click('.board[data-project="l"]'); pg.wait_for_timeout(800)
            pg.click("#sort-head .seg button:has-text('Unsorted')"); pg.wait_for_timeout(800)  # a project opens on All (15 Dec 2026)
            m = pg.evaluate(MARK, "#sort-empty")
            check(pg.is_visible("#sort-empty") and m and m["ink"] == BLUE and m["plate"] == PINK and "check-fat" in m["icon"] and m["h"] == "All sorted",
                  f"{label}: All sorted wears the riso tick ({m})")
            check(m and abs(m["w"] - 88) < 1, f"{label}: the mark is --size-tick wide ({m and m['w']})")
            shot(pg, f"{label}-all-sorted")
            pg.click("#sort-all"); pg.wait_for_timeout(600)
            check(pg.is_hidden("#sort-empty") and pg.is_hidden("#empty"), f"{label}: Show all notes leaves the done state")

            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
            pg.click('.board[data-project="t"]'); pg.wait_for_timeout(800)
            m = pg.evaluate(MARK, "#empty")
            check(pg.is_visible("#empty") and m and m["ink"] == TEAL and "feather" in m["icon"] and m["h"] == "Nothing here yet"
                  and "Tellings" in pg.inner_text("#empty"), f"{label}: a project with no notes shows its own ink and icon ({m})")
            shot(pg, f"{label}-new-project")

            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
            pg.click('.board[data-project="e"]'); pg.wait_for_timeout(800)
            pg.click("#sort-head .seg button:has-text('Suggested')"); pg.wait_for_timeout(800)
            m = pg.evaluate(MARK, "#empty")
            check(m and "check-fat" in m["icon"] and m["h"] == "No suggestions waiting", f"{label}: an empty Suggested list is done ({m})")
            shot(pg, f"{label}-suggested")
            pg.click("#empty .chip-btn"); pg.wait_for_timeout(700)
            check(pg.is_hidden("#empty") and pg.locator("#feed .card").count() > 0, f"{label}: Back to the project shows its notes")

            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
            pg.evaluate("document.getElementById('bin-btn').click()"); pg.wait_for_timeout(700)
            m = pg.evaluate(MARK, "#empty")
            check(m and "trash" in m["icon"] and m["h"] == "The Bin is empty" and "30 days" in pg.inner_text("#empty"),
                  f"{label}: The Bin is empty, with how long notes wait ({m})")
            check(pg.is_hidden("#view-empty") and not pg.inner_text("#status").strip(), f"{label}: no Empty Bin button and no status line")
            shot(pg, f"{label}-bin")
            pg.click("#empty .chip-btn"); pg.wait_for_timeout(700)
            check(pg.is_hidden("#empty") and pg.locator("#feed .card").count() > 0, f"{label}: Back to notes leaves the Bin")

            pg.evaluate("document.getElementById('archived-btn').click()"); pg.wait_for_timeout(700)
            m = pg.evaluate(MARK, "#empty")
            check(m and "archive" in m["icon"] and m["h"] == "Nothing archived", f"{label}: Nothing archived ({m})")

            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
            # The phone keeps search in its sheet, so type into the box directly.
            pg.evaluate("""() => { const q = document.getElementById('q'); q.value = 'gouache tram tickets'; q.dispatchEvent(new Event('input')); }""")
            pg.wait_for_timeout(1100)
            m = pg.evaluate(MARK, "#empty")
            check(m and "magnifying-glass" in m["icon"] and abs(m["w"] - 40) < 1 and "gouache tram tickets" in m["h"],
                  f"{label}: a search with nothing close gets the small mark ({m})")
            shot(pg, f"{label}-search")

            pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
            pg.click(".look-tile"); pg.wait_for_timeout(700)
            m = pg.evaluate(MARK, ".rv-end")
            check(m and "hourglass" in m["icon"] and m["h"] == "Nothing to look back on yet", f"{label}: Look back with nothing old yet ({m})")
            shot(pg, f"{label}-look-back")
            check(not errors, f"{label}: no script errors ({errors})")
            pg.close()

        b.close()
    srv.shutdown()
    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
