"""Smart boards (7 Dec 2026): Hopper groups notes by what they are (app screens, type and lettering, colour palettes...)
from its own reads of each picture, so a bulk import never has to be filed by hand. They sit on the boards home after
the projects; on a phone, one swipeable shelf just above the bar.

Checks that the smart boards show with their counts, that one opens its notes (the feed asks for that kind, with no
pinned row and no stacks) under a head that says Hopper gathered them, that the bar and the phone's navigation sheet
name it, that back returns to the boards, and that a search naming a board ("app screenshots") says it brings the
whole board first and offers to open it. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/smart_boards_check.py      (SMART_SHOTS=dir to save screenshots; SMART_IMGS=imgs.json for pictures)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("SMART_SHOTS")
IMGS = json.load(open(os.environ["SMART_IMGS"])) if os.environ.get("SMART_IMGS") else None

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const IMGS = __IMGS__;
const PIC = (set, n) => IMGS ? { image: IMGS[set][n % IMGS[set].length] } : { image: "/icon-" + (n % 2 ? 192 : 512) + ".png" };
const cov = (set, a = 0) => [PIC(set, a), PIC(set, a + 1), PIC(set, a + 2)];
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 712, topics: 2, cover: cov("lurun") },
  { id: "p", name: "Paideia", notes: 140, topics: 9, cover: cov("paideia") },
  { id: "o", name: "Portfolio and job search", notes: 96, topics: 7, cover: cov("portfolio") },
  { id: "h", name: "Hopper", notes: 61, topics: 6, cover: cov("hopper") },
  { id: "s", name: "Stromata", notes: 44, topics: 4, cover: cov("stromata") },
].map((p) => ({ ...p, description: "A project.", last_activity: "2026-12-07", pinned: false }));
const BOARDS = [
  { key: "app", name: "App screens", notes: 59, cover: cov("portfolio", 1) },
  { key: "illustration", name: "Illustration", notes: 55, cover: cov("lurun", 3) },
  { key: "web", name: "Websites", notes: 35, cover: cov("portfolio", 3) },
  { key: "print", name: "Print and editorial", notes: 23, cover: cov("stromata") },
  { key: "type", name: "Type and lettering", notes: 30, cover: cov("type") },
  { key: "palette", name: "Colour palettes", notes: 20, cover: cov("colour") },
  { key: "chart", name: "Charts and diagrams", notes: 20, cover: cov("hopper") },
  { key: "book", name: "Book pages", notes: 21, cover: [] },
];
const fakeCard = (i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i, excerpt: "Some words for note " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: [], image: null });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: cov("lurun", 5) }, boards: BOARDS };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [1, 2, 3, 4, 5, 6].map((i) => fakeCard(i)) };
  else if (b.action === "search") r = { notes: [1, 2, 3].map((i) => fakeCard(i)), board: /app/.test(b.q) ? { key: "app", name: "App screens", notes: 59, narrowed: false } : null };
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
    stub = STUB.replace("__IMGS__", json.dumps(IMGS))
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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"smart-{name}.png"), full_page=full)
    feeds = "() => CALLS.filter((c) => c.action === 'feed')"
    knames = "() => [...document.querySelectorAll('#kinds-grid .board .b-name')].map((b) => b.textContent.trim())"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=2 if SHOTS else 1)
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        check(pg.is_visible("#kinds") and pg.evaluate(knames)[:2] == ["App screens", "Illustration"], f"smart boards show after the projects ({pg.evaluate(knames)})")
        kb, pb = pg.locator("#kinds").bounding_box(), pg.locator("#boards-grid").bounding_box()
        check(kb["y"] > pb["y"] + pb["height"] - 1, "on a computer they come after the project boards")
        check(pg.text_content('.board[data-kind="app"] .b-meta') == "59 notes", "each smart board counts its notes")
        check(pg.locator('.board[data-kind="book"] .bcover.solo .cloth').count() == 1, "a board with no pictures shows a cloth colour")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        shot(pg, "desktop-home", full=True)

        pg.click('.board[data-kind="app"]'); pg.wait_for_timeout(600)
        last = pg.evaluate(feeds)[-1]
        check(pg.is_hidden("#boards") and pg.is_visible("#feed .card") and last.get("kind") == "app" and not last.get("project_id") and not last.get("stacked"),
              f"a smart board opens its notes, unstacked ({last})")
        check(not any(c.get("pinned") and c.get("kind") for c in pg.evaluate(feeds)) and pg.is_hidden("#pinned-wrap"), "no pinned row on a smart board")
        check(pg.is_visible("#project-head") and pg.inner_text("#ph-name") == "App screens" and "gathered by Hopper" in pg.inner_text("#ph-desc")
              and pg.is_hidden("#topic-cards"), "its head names it and says Hopper gathered it")
        shot(pg, "desktop-board")
        pg.go_back(); pg.wait_for_timeout(500)
        check(pg.is_visible("#boards") and pg.is_hidden("#project-head"), "back returns to the boards")
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(500)
        check(pg.evaluate(feeds)[-1].get("kind") is None, "opening a project after a smart board drops the kind")

        pg.fill("#q", "app screenshots"); pg.wait_for_timeout(1100)  # typing searches as you go; Enter would make a chip (HOP-92)
        st = pg.inner_text("#status")
        check("All 59 notes in App screens first" in st and pg.locator("#status button:has-text('Open App screens')").count() == 1,
              f"a search naming a board says it brings the whole board and offers to open it ({st})")
        shot(pg, "desktop-search")
        pg.click("#status button"); pg.wait_for_timeout(500)
        check(pg.evaluate(feeds)[-1].get("kind") == "app" and pg.input_value("#q") == "", "Open App screens opens the board and clears the search")
        pg.fill("#q", "rainy cottages"); pg.wait_for_timeout(1100)  # typing searches as you go; Enter would make a chip (HOP-92)
        check(pg.inner_text("#status").startswith("Closest matches"), "an ordinary search reads as before")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        W, H = 412, 892
        ph = b.new_page(viewport={"width": W, "height": H}, has_touch=True, is_mobile=True, device_scale_factor=2 if SHOTS else 1)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        kb, pb, bar = ph.locator("#kinds").bounding_box(), ph.locator("#boards-grid").bounding_box(), ph.locator("#lb-open").bounding_box()
        check(kb["y"] >= pb["y"] + pb["height"] - 1 and kb["y"] + kb["height"] <= bar["y"], "phone: smart boards are a shelf between the projects and the bar")
        tiles = ph.eval_on_selector_all("#kinds-grid .board", "(bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top))")
        check(len(set(tiles)) == 1 and ph.evaluate("document.getElementById('kinds-grid').scrollWidth > innerWidth"), f"phone: one row that swipes sideways ({tiles})")
        check(ph.evaluate("innerWidth >= document.documentElement.scrollWidth"), "phone: the shelf never widens the page")
        shot(ph, "phone-home")
        if SHOTS:  # the boards above the fold; scrolling up hides the bar, so come back down after
            ph.evaluate("window.scrollTo(0, 0)"); ph.wait_for_timeout(200); shot(ph, "phone-home-top")
            ph.evaluate("window.scrollTo(0, document.scrollingElement.scrollHeight)"); ph.wait_for_timeout(400)
        else:
            ph.evaluate("window.scrollTo(0, document.scrollingElement.scrollHeight)"); ph.wait_for_timeout(300)
        ph.tap('.board[data-kind="type"]'); ph.wait_for_timeout(700)
        check(ph.text_content("#lb-where") == "Type and lettering" and ph.evaluate(feeds)[-1].get("kind") == "type", "phone: a smart board opens; the bar names it")
        ph.tap("#lb-open"); ph.wait_for_timeout(300)
        rows = ph.eval_on_selector_all("#ns-list .ns-row .ns-name", "(r) => r.map((x) => x.textContent)")
        check("App screens" in rows and "Type and lettering" in rows, "phone: the navigation sheet lists the smart boards")
        on = ph.eval_on_selector_all("#ns-list .ns-row.on .ns-name", "(r) => r.map((x) => x.textContent)")
        check(on == ["Type and lettering"], f"phone: and marks the open one ({on})")
        shot(ph, "phone-sheet")
        ph.tap("#ns-list .ns-row:has-text('App screens')"); ph.wait_for_timeout(500)
        check(ph.evaluate(feeds)[-1].get("kind") == "app", "phone: picking one in the sheet opens it")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
