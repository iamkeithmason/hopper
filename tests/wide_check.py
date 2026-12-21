"""Wide text notes on a phone (HOP-114, Keith 19 Dec 2026): a note with no picture spans both columns, like a line in
Keep, with larger text; picture notes stay two-up.

Runs the real app against the fake API from feed_check.py (two notes in three have no picture) and checks, at 390
and 412 wide after scrolling up through every note:
  1. every note without a picture spans the board's width, every picture note takes one column,
  2. no card overlaps another, and the blank that holds a wide card's place matches its height,
  3. the blanks that level the columns before a wide card add up to under a tenth of the board,
  4. a wide card's title and text are larger than a two-up card's,
  5. desktop has no wide cards, and narrowing a desktop window to a phone lays the board out wide.

Run:  python3 tests/wide_check.py         (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from feed_check import STUB, TOTAL, COUNT, chrome  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NEWEST = "00000000-0000-0000-0000-000000000000"
# Where each card on screen is, by id, relative to the viewport.
ON_SCREEN = """(() => { const m = {}; document.querySelectorAll('#feed .card').forEach((c) => { const r = c.getBoundingClientRect();
  if (r.bottom > 0 && r.top < innerHeight) m[c.dataset.id] = Math.round(r.top); }); return m; })()"""
# Older batches take 800ms to arrive.
SLOW_OLDER = """(() => { const f = window.fetch; window.fetch = async (u, o) => { if (JSON.parse(o.body).before) await new Promise((r) => setTimeout(r, 800)); return f(u, o); }; })()"""
FROM_BOTTOM = "Math.round(document.scrollingElement.scrollHeight - scrollY - innerHeight)"


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            m = re.match(r"^/img/(\d+)\.svg", self.path)
            if not m:
                return super().do_GET()
            body = f"<svg xmlns='http://www.w3.org/2000/svg' width='300' height='{m.group(1)}'><rect width='100%' height='100%' fill='#456'/></svg>".encode()
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Content-Length", str(len(body))); self.end_headers()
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

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())
        READ = """(() => { const f = document.querySelector('#feed').getBoundingClientRect(), cards = [...document.querySelectorAll('#feed .card')];
          const r = cards.map((c) => { const x = c.getBoundingClientRect(); return { id: c.dataset.id, pic: c.classList.contains('has-media'), wide: c.classList.contains('wide'),
            l: x.left, t: x.top, r: x.right, b: x.bottom, w: x.width, h: x.height,
            hold: c._hold ? Math.round(c._hold.getBoundingClientRect().height) : null }; });
          let over = 0;
          for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
            const a = r[i], z = r[j];
            if (Math.min(a.r, z.r) - Math.max(a.l, z.l) > 1 && Math.min(a.b, z.b) - Math.max(a.t, z.t) > 1) over++;
          }
          const level = [...document.querySelectorAll('#feed .wide-level')].reduce((n, x) => n + x.getBoundingClientRect().height, 0);
          const col = document.querySelector('#feed > .col').getBoundingClientRect().width;
          const size = (sel) => { const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
          return { feed: f.width, col, cards: r, over, level, height: f.height,
            wideTitle: size('#feed .card.wide .c-title'), narrowLine: size('#feed .card.has-media .c-line') }; })()"""
        for w, h in ((390, 844), (412, 915)):
            pg = b.new_page(viewport={"width": w, "height": h})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(1500)
            for _ in range(40):
                if pg.evaluate(COUNT) >= TOTAL: break
                pg.evaluate("scrollTo(0, 0)"); pg.wait_for_timeout(500)
            pg.wait_for_timeout(500)
            d = pg.evaluate(READ)
            text = [c for c in d["cards"] if not c["pic"]]
            pics = [c for c in d["cards"] if c["pic"]]
            check(len(d["cards"]) == TOTAL, f"{w}x{h}: every note loaded ({len(d['cards'])} of {TOTAL})")
            check(text and all(c["wide"] and abs(c["w"] - d["feed"]) <= 2 for c in text),
                  f"{w}x{h}: every note without a picture spans the board ({sum(1 for c in text if c['wide'])} of {len(text)})")
            check(pics and all(not c["wide"] and abs(c["w"] - d["col"]) <= 2 for c in pics), f"{w}x{h}: picture notes stay one column wide")
            check(d["over"] == 0, f"{w}x{h}: no card overlaps another ({d['over']} overlaps)")
            check(all(abs(c["hold"] - round(c["h"])) <= 1 for c in text), f"{w}x{h}: each wide card's place is held to its height")
            check(d["level"] < d["height"] * 0.1, f"{w}x{h}: levelling blanks stay under a tenth of the board ({round(d['level'])} of {round(d['height'])}px)")
            check(d["wideTitle"] and d["narrowLine"] and d["wideTitle"] > d["narrowLine"], f"{w}x{h}: wide cards have larger text ({d['wideTitle']} vs {d['narrowLine']}px)")
            if os.environ.get("WIDE_SHOTS") and w == 390:
                pg.evaluate("scrollTo(0, document.scrollingElement.scrollHeight)"); pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(os.environ["WIDE_SHOTS"], "wide-phone.png"))
            check(not errors, f"{w}x{h}: no page errors {errors[:1]}")
            pg.close()

        pg = b.new_page(viewport={"width": 1280, "height": 900})
        pg.goto(url); pg.wait_for_timeout(1500)
        check(pg.evaluate("document.querySelectorAll('#feed .card.wide').length") == 0, "desktop: no wide cards")
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(800)
        d = pg.evaluate(READ)
        check(any(c["wide"] for c in d["cards"]) and d["over"] == 0, "narrowing to a phone lays the board out with wide cards and no overlaps")
        pg.set_viewport_size({"width": 1280, "height": 900}); pg.wait_for_timeout(800)
        check(pg.evaluate("document.querySelectorAll('#feed .card.wide, #feed .wide-hold, #feed .wide-level').length") == 0, "widening back to desktop leaves no wide cards or blanks")
        pg.close()
        b.close()
    srv.shutdown()
    print("\nAll checks passed." if not failures else f"\n{len(failures)} failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
