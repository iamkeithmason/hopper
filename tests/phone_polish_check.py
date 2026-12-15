"""Phone polish (7 Dec 2026, Keith's feedback on the boards build): five checks at phone size, with touch.

Runs the real app against a fake API in headless Chrome and checks:
  1. the wordmark is pinned to the top of the screen on the boards home and on the bottom-up feed (never above the
     loading list), slips away with the bar while scrolling up into older notes, comes back, and still goes home;
  2. nothing scrolls sideways: the boards home (with its "Sorted by Hopper" shelf), a project and an open note are no
     wider than the screen at 360, 390 and 412 px;
  3. opening a note doesn't shift: with its pictures slow to arrive, the title stays where it first lands, because
     each picture's place is held from its stored size (or the tapped card's picture is reused);
  4. every note with a picture leads with it: pictures of its own, a link's preview picture, a video link's player
     and a captured page's first screen all come before the title, and "From the page" doesn't repeat them;
  5. a double tap on a picture in a note opens it full screen; there a double tap zooms in and back, a swipe steps
     through the note's pictures, and back returns to the note, still open. A double tap on a zoomed picture in the
     note still fits it (pinch itself is in motion_check.py).
Run:  python3 tests/phone_polish_check.py      (POLISH_SHOTS=dir saves screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("POLISH_SHOTS")

STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/img/300x" + (200 + (n * 97) % 400) + ".svg" });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 712, topics: 2, description: "Multi-decade worldbuilding chronicle.", cover: [PIC(1), PIC(2), PIC(3)] },
  { id: "e", name: "Essays", notes: 272, topics: 22, description: "Essay writing and its research bank.", cover: [PIC(4), { title: "Augustine on the two cities" }] },
  { id: "t", name: "Pilgrimage", notes: 73, topics: 5, description: "Tabletop skirmish campaign game.", cover: [{ title: "Trial ideas" }] },
].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false }));
const KINDS = [{ key: "app-screens", name: "App screens", notes: 61, cover: [PIC(5)] }, { key: "type", name: "Type and lettering", notes: 40, cover: [PIC(6)] },
  { key: "palettes", name: "Colour palettes", notes: 12, cover: [PIC(7)] }, { key: "ill", name: "Illustration", notes: 9, cover: [PIC(8)] }];
const id = (i) => "00000000-0000-0000-0000-" + String(i).padStart(12, "0");
const base = { locked: false, format: "note", created_at: "2026-12-07T10:00:00Z", tags: [], body: "Words about it.", links: [], images: [] };
const NOTES = {
  // pictures of its own, slow to arrive, with stored sizes
  [id(0)]: { ...base, id: id(0), title: "Two pictures", images: [{ id: "a", url: "/slow/600x900.svg", width: 600, height: 900 }, { id: "b", url: "/slow/800x500.svg", width: 800, height: 500 }] },
  // a bookmark with only its link's preview picture (the card shows the same picture)
  [id(1)]: { ...base, id: id(1), title: "A bookmark", format: "bookmark", links: [{ url: "https://example.com/post", page_title: "A post", thumbnail_url: "/img/640x360.svg" }] },
  // a video link
  [id(2)]: { ...base, id: id(2), title: "A video", format: "bookmark", links: [{ url: "https://youtu.be/abcdefghijk", page_title: "A video", thumbnail_url: "/img/480x360.svg" }] },
  // a captured page
  [id(3)]: { ...base, id: id(3), title: "A portfolio", format: "bookmark",
    links: [{ url: "https://example.com/", page_title: "Portfolio", page_read: { summary: "A page." }, page_height_px_at_1440: 4000 }],
    images: [{ id: "f", url: "/img/1440x900.svg", width: 1440, height: 900, role: "first-screen-1440", page: "https://example.com/" },
             { id: "p", url: "/img/390x844.svg", width: 390, height: 844, role: "first-screen-390", page: "https://example.com/" }] },
};
const FAKE = Array.from({ length: 40 }, (_, i) => ({ id: id(i), locked: false, format: "note",
  created_at: new Date(Date.UTC(2026, 11, 7) - i * 3600e3).toISOString(), title: "Note " + i, excerpt: "body ".repeat(5 + (i * 13) % 40),
  image: i === 0 ? "/img/600x900.svg" : i === 1 ? "/img/640x360.svg" : i === 2 ? "/img/480x360.svg" : i === 3 ? "/img/1440x900.svg" : i % 3 === 0 ? "/img/300x" + (150 + (i * 53) % 450) + ".svg" : null,
  host: null, projects: ["Lurûn"] }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: [PIC(2), PIC(1), PIC(3)] }, boards: KINDS };
  else if (b.action === "topics") r = { topics: [{ name: "2nd Age", notes: 58, cover: [] }, { name: "Tkarum", notes: 44, cover: [] }] };
  else if (b.action === "feed") { let n = b.pinned ? [] : FAKE; if (b.before) n = n.filter((x) => x.created_at < b.before); await wait(200); r = { notes: n.slice(0, b.limit) }; }
  else if (b.action === "note") { await wait(300); r = { note: NOTES[b.id] || { ...base, id: b.id, title: "A text note", body: "Words ".repeat(80) }, related: [] }; }
  return new Response(JSON.stringify(r), { status: 200 });
};
"""

WIDE = "document.scrollingElement.scrollWidth - document.documentElement.clientWidth"



def to_boards(pg):
    """Hopper opens on every note (15 Dec 2026); the project boards are a tap on the Projects | Notes switch."""
    pg.locator("#notes-head .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(500)

def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            m = re.match(r"^/(img|slow)/(\d+)x(\d+)\.svg", self.path)
            if not m:
                return super().do_GET()
            if m.group(1) == "slow": time.sleep(1.2)
            w, h = m.group(2), m.group(3)
            body = f"<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}'><rect width='100%' height='100%' fill='#5a7'/><circle cx='50%' cy='50%' r='30%' fill='#245'/></svg>".encode()
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Cache-Control", "max-age=3600")
            self.send_header("Content-Length", str(len(body))); self.end_headers()
            try: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError): pass
    class Server(http.server.ThreadingHTTPServer):
        daemon_threads = True
        def handle_error(self, *a): pass
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)
    def shot(pg, name):
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"{name}.png"))
    def open_note(pg, i):
        pg.tap(f'#feed .card[data-id$="{i:012d}"]')

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # 1, 2: wordmark and sideways scroll, at three phone widths
        for w in (360, 390, 412):
            ctx = b.new_context(viewport={"width": w, "height": 860}, has_touch=True, is_mobile=True, color_scheme="dark" if w == 412 else "light")
            pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(1200); to_boards(pg)
            check(pg.is_visible("#boards") and pg.evaluate(WIDE) <= 0, f"{w}px: the boards home doesn't scroll sideways ({pg.evaluate(WIDE)}px over)")
            wm = pg.eval_on_selector("#wm-phone", "(e) => ({ pos: getComputedStyle(e).position, top: e.querySelector('svg').getBoundingClientRect().top })")
            check(wm["pos"] == "fixed" and 0 <= wm["top"] <= 24, f"{w}px: the wordmark is pinned to the top of the boards home ({wm})")
            one = pg.evaluate("""[...document.querySelectorAll('#kinds .boards-head > *, #kinds-grid .b-name')].map((e) => {
              const lh = parseFloat(getComputedStyle(e).lineHeight); return { t: e.textContent, lines: Math.round(e.getBoundingClientRect().height / lh),
              cut: e.scrollWidth > e.clientWidth, ell: getComputedStyle(e).textOverflow }; })""")
            check(all(o["lines"] == 1 and (not o["cut"] or o["ell"] == "ellipsis") for o in one), f"{w}px: \"Sorted by Hopper\", its line and its board names each stay on one line, cut with an ellipsis ({[o for o in one if o['lines'] != 1 or (o['cut'] and o['ell'] != 'ellipsis')]})")
            if w in (390, 412): shot(pg, f"boards-home-{w}")
            pg.tap("#boards-grid .board >> nth=0"); pg.wait_for_timeout(1200)
            check(pg.evaluate(WIDE) <= 0, f"{w}px: a project doesn't scroll sideways")
            # all notes, bottom-up
            pg.evaluate("history.back()"); pg.wait_for_timeout(600)
            pg.tap("#boards .home-switch button:has-text('Notes')"); pg.wait_for_timeout(1500)
            top = pg.eval_on_selector("#wm-phone svg", "(e) => e.getBoundingClientRect().top")
            first = pg.evaluate("Math.min(...[...document.querySelectorAll('#feed .card, #feed .skel, #more')].map((c) => c.getBoundingClientRect().top))")
            check(0 <= top <= 24, f"{w}px: on the bottom-up feed the wordmark is on screen at the top ({round(top)}px), not above the notes")
            check(pg.evaluate(WIDE) <= 0, f"{w}px: the feed doesn't scroll sideways")
            if w == 390:
                shot(pg, "feed")
                for _ in range(4): pg.mouse.wheel(0, -300); pg.wait_for_timeout(120)
                pg.wait_for_timeout(400)
                check(pg.eval_on_selector("#wm-phone", "(e) => e.classList.contains('hide')") and pg.eval_on_selector("#lbar", "(e) => e.classList.contains('hide')"),
                      "the wordmark slips away with the bar while scrolling up into older notes")
                pg.mouse.wheel(0, 400); pg.wait_for_timeout(400)
                check(not pg.eval_on_selector("#wm-phone", "(e) => e.classList.contains('hide')"), "it comes back heading down towards the newest")
                check(pg.get_attribute("#notes-head .home-switch button:has-text('Notes')", "aria-pressed") == "true"
                      and "newest first" in pg.text_content("#notes-meta"), "every note: the switch shows Notes, newest first")
                to_boards(pg); pg.tap("#wm-phone"); pg.wait_for_timeout(600)
                check(pg.is_hidden("#boards") and pg.is_visible("#notes-head"), "the pinned wordmark still goes home (every note, 15 Dec 2026)")
                # the band behind the wordmark is solid to below it, so a board's text scrolled under it can't show through
                solid = pg.evaluate("""(() => { const a = document.querySelector('#wm-phone'), w = a.querySelector('svg').getBoundingClientRect(),
                  r = a.getBoundingClientRect(); return { solidTo: r.bottom - 16, wordmarkBottom: w.bottom }; })()""")
                check(solid["solidTo"] >= solid["wordmarkBottom"], f"nothing shows through the wordmark: its band is solid to below it ({solid})")
                pg.tap("#lb-new"); pg.wait_for_timeout(400)
                check(pg.is_visible("#new-sheet"), "+ asks: a note or a project")
                shot(pg, "new-sheet")
                pg.tap("#new-sheet", position={"x": 200, "y": 100}); pg.wait_for_timeout(400)
                check(pg.is_hidden("#new-sheet"), "a tap outside the + sheet closes it")
                to_boards(pg); pg.tap("#boards .home-switch button:has-text('Notes')"); pg.wait_for_timeout(1200)
                shot(pg, "notes")
                pg.tap("#notes-head .home-switch button:has-text('Projects')"); pg.wait_for_timeout(800)
                check(pg.is_visible("#boards"), "Projects on the switch goes back to the boards")
            check(not errors, f"{w}px: no script errors ({errors})")
            ctx.close()

        ctx = b.new_context(viewport={"width": 390, "height": 860}, has_touch=True, is_mobile=True)
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(1000); to_boards(pg)
        pg.tap("#boards .home-switch button:has-text('Notes')"); pg.wait_for_timeout(1500)
        TOP = "(s) => Math.round(document.querySelector(s).getBoundingClientRect().top)"

        # 3: no shift while slow pictures arrive
        open_note(pg, 0); pg.wait_for_timeout(900)
        t1 = pg.evaluate(TOP, "#d-body textarea.title")
        pending = pg.evaluate("[...document.querySelectorAll('#d-body .d-images img')].filter((i) => !i.complete).length")
        pg.wait_for_timeout(2200)
        t2 = pg.evaluate(TOP, "#d-body textarea.title")
        check(pending >= 1 and t1 == t2, f"a note's title stays put while its pictures arrive ({t1} -> {t2}, {pending} still loading at first)")
        check(pg.evaluate(WIDE) <= 0, "an open note doesn't scroll sideways")
        shot(pg, "note-pictures")
        # 5: double tap opens full screen
        def dbl(sel, dx=0.5, dy=0.5):
            bx = pg.locator(sel).first.bounding_box(); x, y = bx["x"] + bx["width"] * dx, bx["y"] + bx["height"] * dy
            for _ in range(2): pg.touchscreen.tap(x, y); pg.wait_for_timeout(60)
            pg.wait_for_timeout(400)
        dbl("#d-body .d-images img")
        check(pg.is_visible("#viewer") and pg.get_attribute("#v-img", "src").endswith("600x900.svg"), "a double tap on a picture opens it full screen")
        vb = pg.locator("#v-img").bounding_box()
        check(abs(vb["height"] - 860) < 2 or abs(vb["width"] - 390) < 2, f"full screen, the picture is as large as fits ({round(vb['width'])}x{round(vb['height'])})")
        check(pg.inner_text("#v-count") == "1 of 2", "it says which of the note's pictures it is")
        shot(pg, "viewer")
        dbl("#v-img")
        check(pg.eval_on_selector("#v-img", "(e) => e.classList.contains('zoomed')"), "full screen, a double tap zooms in")
        dbl("#v-img")
        check(not pg.eval_on_selector("#v-img", "(e) => e.classList.contains('zoomed')"), "and a second double tap fits it again")
        cdp = ctx.new_cdp_session(pg)
        def swipe(x0, y0, x1, y1):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0, "id": 9}]})
            for k in range(1, 6):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * k / 5, "y": y0 + (y1 - y0) * k / 5, "id": 9}]})
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(300)
        swipe(300, 430, 100, 440)
        check(pg.get_attribute("#v-img", "src").endswith("800x500.svg") and pg.inner_text("#v-count") == "2 of 2", "a swipe to the left shows the next picture")
        pg.evaluate("history.back()"); pg.wait_for_timeout(500)
        check(pg.is_hidden("#viewer") and pg.is_visible("#detail") and pg.is_visible("#d-body textarea.title"), "back closes the full screen picture and the note stays open")
        # pinch in the note, then a double tap fits it and doesn't open full screen
        bx = pg.locator("#d-body .d-images img").first.bounding_box(); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + min(bx["height"] / 2, 300)
        pts = lambda d: [{"x": cx - d, "y": cy, "id": 1}, {"x": cx + d, "y": cy, "id": 2}]
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pts(20)})
        for d in (30, 45, 60): cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pts(d)})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(300)
        check(pg.eval_on_selector("#d-body .d-images img", "(e) => e.classList.contains('zoomed')"), "pinch still zooms a picture in the note")
        for _ in range(2):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": cx, "y": cy, "id": 4}]})
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(80)
        pg.wait_for_timeout(400)
        check(not pg.eval_on_selector("#d-body .d-images img", "(e) => e.classList.contains('zoomed')") and pg.is_hidden("#viewer"),
              "a double tap on a zoomed picture fits it, without opening full screen")
        pg.tap("#d-back"); pg.wait_for_timeout(700)

        # 4: media leads every note with a picture
        LEADS = """() => { const b = document.querySelector('#d-body'), t = b.querySelector('textarea.title'), m = b.querySelector('.d-images img, .d-images iframe');
          return { lead: !!m && !!(m.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING), fromPage: b.querySelectorAll('.from-page img, .from-page iframe').length }; }"""
        for i, kind, name in ((1, "img", "link preview"), (2, "iframe", "video"), (3, "img", "captured page")):
            pg.evaluate("window.scrollTo(0, document.scrollingElement.scrollHeight)")
            card_top = None
            if i == 1:
                pg.wait_for_timeout(300)
            open_note(pg, i); pg.wait_for_timeout(250)
            if i == 1: card_top = pg.evaluate(TOP, "#d-body .d-images img")
            pg.wait_for_timeout(900)
            r = pg.evaluate(LEADS)
            el = pg.eval_on_selector("#d-body .d-images", f"(e) => !!e.querySelector('{kind}')")
            check(r["lead"] and el and r["fromPage"] == 0, f"a {name} note leads with its {'player' if kind == 'iframe' else 'picture'} and doesn't repeat it lower down ({r})")
            if i == 1:
                check(card_top == pg.evaluate(TOP, "#d-body .d-images img") and pg.evaluate(TOP, "#d-body textarea.title") > 0,
                      "the link preview stays where the loading view put it")
                shot(pg, "note-link-preview")
            if i == 3: shot(pg, "note-captured-page")
            pg.tap("#d-back"); pg.wait_for_timeout(700)
        check(not errors, f"no script errors ({errors})")
        b.close()

    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
