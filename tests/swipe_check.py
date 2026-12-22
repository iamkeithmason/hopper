"""Swipe between notes (HOP-46): on a phone, a sideways drag on an open note moves to its neighbour.

Runs the real app against a fake API in headless Chrome at phone size, with touch, then at desktop size. Checks:
- a drag to the left goes on to the next (older) note and one to the right goes back, in the feed's time order; the
  address follows, and Back closes the note instead of walking through the notes swiped past
- a short drag springs back; the newest note has nothing before it, so it stays; a drag that starts at the screen's
  edge (Android's back gesture), a vertical scroll and a pull down don't move between notes
- an edit made before swiping is saved to the note it was made on
- two quick swipes end on the right note even when the first one's answer arrives last
- a related note's neighbours are the other related notes
- computer: the arrow keys do the same, stepping pictures first in a note with several (Shift moves between notes)
Run:  python3 tests/swipe_check.py      (SWIPE_SHOTS=dir saves a mid-swipe screenshot)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("SWIPE_SHOTS")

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
window.CALLS = []; window.SLOW = {};
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : Array.from({ length: 12 }, (_, i) => cardOf(i)) };
  else if (b.action === "note") { const i = Number(b.id.slice(-12)); await wait(window.SLOW[i] || 80);
    r = { note: { ...cardOf(i), body: "Body of note " + i + "\n" + "line\n".repeat(60), tags: [], links: [],
      images: i % 3 ? Array.from({ length: i === 4 ? 2 : 1 }, (_, k) => ({ id: "p" + i + k, url: PIC + "#" + k, width: 300, height: 200 })) : [] },
      related: i === 2 ? [20, 21, 22].map(cardOf) : [] }; }
  else if (b.action === "update") r = { note: { id: b.id, edited_at: new Date().toISOString() } };
  return new Response(JSON.stringify(r), { status: 200 });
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
        ctx = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_selector("#feed .card"); pg.wait_for_timeout(500)
        cdp = ctx.new_cdp_session(pg)
        def touch(kind, x=None, y=None):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if x is None else [{"x": x, "y": y, "id": 1}]})
        def drag(x0, y0, x1, y1, ms=240, hold=False):
            touch("touchStart", x0, y0)
            for k in range(1, 13):
                pg.wait_for_timeout(ms / 12); touch("touchMove", x0 + (x1 - x0) * k / 12, y0 + (y1 - y0) * k / 12)
            if not hold: touch("touchEnd"); pg.wait_for_timeout(1000)
        title = lambda: pg.input_value("#d-body textarea.title")
        def open_note(i):
            pg.locator(f'#feed .card[data-id$="{i:012d}"]').scroll_into_view_if_needed()
            pg.locator(f'#feed .card[data-id$="{i:012d}"]').tap(); pg.wait_for_timeout(1000)
        still = "() => !document.querySelector('#d-body').style.transform && !document.querySelector('#d-sheet').classList.contains('swiping')"

        open_note(1)
        check(title() == "Note 1", "a tapped card opens its note")
        drag(330, 600, 60, 610, hold=True)
        moved = pg.eval_on_selector("#d-body", "(e) => new DOMMatrix(getComputedStyle(e).transform).e")
        check(moved < -200, f"the note follows the finger ({round(moved)} px)")
        if SHOTS: pg.screenshot(path=os.path.join(SHOTS, "swipe-mid.png"))
        touch("touchEnd"); pg.wait_for_timeout(1000)
        check(title() == "Note 2", f"a drag to the left opens the next note in time order ({title()})")
        check(pg.evaluate("location.pathname").endswith("2") and pg.evaluate(still), "the address follows and the note comes to rest")
        drag(330, 600, 60, 600)
        check(title() == "Note 3", f"and again ({title()})")
        drag(80, 600, 340, 600)
        check(title() == "Note 2", f"a drag to the right goes back one ({title()})")
        drag(300, 600, 230, 600, ms=600)
        check(title() == "Note 2" and pg.evaluate(still), "a short, slow drag springs back")
        drag(10, 600, 300, 600)
        check(title() == "Note 2", "a drag from the screen's edge is left to Android")
        drag(200, 700, 215, 300)
        check(title() == "Note 2" and pg.evaluate("document.querySelector('#d-body').scrollTop") > 100, "a vertical drag scrolls the note")
        pg.evaluate("document.querySelector('#d-body').scrollTop = 0"); pg.wait_for_timeout(400)

        # an edit goes to the note it was made on
        pg.fill("#d-body textarea.title", "Note 2 edited"); pg.evaluate("document.activeElement.blur()")
        drag(330, 650, 60, 650)
        up = pg.evaluate("CALLS.filter((c) => c.action === 'update')")
        check(title() == "Note 3" and len(up) == 1 and up[0]["id"].endswith("2") and up[0]["title"] == "Note 2 edited", f"an edit is saved to its own note before moving on ({up})")

        # quick swipes, the first answer last
        pg.evaluate("SLOW = { 4: 1800 }")
        drag(330, 600, 60, 600, ms=100); drag(330, 600, 60, 600, ms=100); pg.wait_for_timeout(1500)
        check(title() == "Note 5", f"two quick swipes end two notes on, whichever answer arrives last ({title()})")

        pg.tap("#d-back"); pg.wait_for_timeout(900)
        check(pg.is_hidden("#detail") and pg.evaluate("location.pathname") == "/index.html", "Back closes the note, not one swipe")
        check(pg.evaluate("""() => { const r = document.querySelector('#feed .card[data-id$="000000000005"]').getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }"""),
              "the board shows the card of the note last read")

        open_note(0)
        drag(80, 600, 340, 600)
        check(title() == "Note 0" and pg.evaluate(still), "the newest note has none before it, so it stays")
        drag(200, 300, 205, 640)
        check(pg.is_hidden("#detail"), "a pull down still closes the note")

        open_note(2)
        pg.locator("#d-body .related .card").nth(1).scroll_into_view_if_needed(); pg.locator("#d-body .related .card").nth(1).tap(); pg.wait_for_timeout(900)
        check(title() == "Note 21", f"a related note opens ({title()})")
        drag(330, 600, 60, 600)
        check(title() == "Note 22", f"its next note is the next related one ({title()})")
        pg.go_back(); pg.wait_for_timeout(700)
        check(title() == "Note 2", "Back returns to the note the related one was opened from")
        drag(330, 600, 60, 600)
        check(title() == "Note 3", f"which still has its neighbours on the board ({title()})")
        check(not errors, f"phone: no script errors ({errors})")
        ctx.close()

        pg = b.new_page(viewport={"width": 1440, "height": 900}); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_selector("#feed .card"); pg.wait_for_timeout(500)
        pg.locator('#feed .card[data-id$="000000000003"]').click(); pg.wait_for_timeout(900)
        def key(k): pg.evaluate("document.activeElement.blur()"); pg.keyboard.press(k); pg.wait_for_timeout(600)
        key("ArrowRight"); check(title() == "Note 4", f"computer: the right arrow opens the next note ({title()})")
        key("ArrowRight"); check(title() == "Note 4" and pg.inner_text("#s-count") == "2 of 2", "in a note with several pictures it shows the next picture")
        key("Shift+ArrowRight"); check(title() == "Note 5", f"and with Shift it moves to the next note ({title()})")
        key("ArrowLeft"); check(title() == "Note 4", f"the left arrow goes back ({title()})")
        check(not errors, f"computer: no script errors ({errors})")
        b.close()

    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
