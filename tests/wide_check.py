"""Wide text notes on a phone (HOP-114, Keith 19 Dec 2026): a note with no picture spans both columns, like a line in
Keep, with larger text; picture notes stay two-up.

Runs the real app against the fake API from feed_check.py (two notes in three have no picture) and checks, at 390
and 412 wide after scrolling up through every note:
  1. every note without a picture spans the board's width, every picture note takes one column,
  2. no card overlaps another, and the blank that holds a wide card's place matches its height,
  3. the blanks that level the columns before a wide card add up to under a tenth of the board,
  4. a wide card's title and text are larger than a two-up card's,
  5. desktop has no wide cards, and narrowing a desktop window to a phone lays the board out wide,
  6. cards still don't overlap, and no big gap opens, after notes leave a project's Suggested list with Add or ✕
     (27 Dec 2026), after a note is redrawn, or when pictures arrive after their cards were placed.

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

        # Notes leaving a project's Suggested list, picture notes and wide ones.
        SUGGEST = """(() => { const f = window.fetch; window.fetch = async (u, o) => { const b = JSON.parse(o.body);
          const ok = (r) => new Response(JSON.stringify(r), { status: 200 });
          if (b.action === 'projects') return ok({ projects: [{ id: 'p', name: 'Family history', notes: 0, suggested: 24, topics: 0, sections: 0, cover: [], last_activity: '2026-12-27', description: '' }], all: { notes: 30, cover: [] }, boards: [] });
          if (b.action === 'topics') return ok({ sections: false, topics: [] });
          if (b.action === 'tag') return ok({ ok: true });
          const res = await f(u, o); if (b.action !== 'feed' || !b.suggested) return res;
          const { notes } = await res.json();
          return ok({ notes: notes.slice(0, 24).map((n) => ({ ...n, suggest_project: { project_id: 'p', name: 'Family history' } })), suggested: 24 }); }; })(); window.redraw = refreshCard;"""
        pg = b.new_page(viewport={"width": 402, "height": 890})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.route("**/app.js*", lambda r: r.fulfill(content_type="text/javascript", body=js.replace("// ---------- masonry ----------", SUGGEST, 1)))
        pg.goto(url); pg.wait_for_timeout(1200)
        pg.locator("#notes-head .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(500)
        pg.click('.board[data-project="p"]'); pg.wait_for_timeout(1500)
        d = pg.evaluate(READ)
        check(len(d["cards"]) == 24 and d["over"] == 0, f"Suggested: opens with no overlaps ({len(d['cards'])} cards, {d['over']} overlaps)")
        def answer(which, button, times, what):
            worst, gap, n = 0, 0, pg.evaluate(COUNT)
            for _ in range(times):
                pg.evaluate("([w, s]) => document.querySelector(`#feed .card${w} ${s}`).click()", [which, button]); pg.wait_for_timeout(450)
                d = pg.evaluate(READ); worst = max(worst, d["over"]); gap = max(gap, d["level"] / d["height"])
            check(pg.evaluate(COUNT) == n - times and worst == 0, f"Suggested: {what} leaves no overlaps ({worst} at worst)")
            check(gap < 0.2, f"Suggested: {what} leaves no big gaps ({gap:.0%} blank at worst)")
        answer(".has-media", ".c-no", 4, "✕ on picture notes")
        if os.environ.get("WIDE_SHOTS"): pg.screenshot(path=os.path.join(os.environ["WIDE_SHOTS"], "suggested-after.png"))
        answer(":not(.has-media)", ".c-guess:not(.c-no)", 4, "Add on notes without pictures")
        ids = pg.evaluate("[...document.querySelectorAll('#feed .card')].map((c) => [c.dataset.id, c.classList.contains('has-media')])")
        for pic in (True, False):
            i = next(x for x, m in ids if m == pic)
            pg.evaluate("(id) => redraw(id, { id, title: 'Changed', excerpt: 'Now a longer note. '.repeat(12), format: 'note', created_at: '2026-11-19T00:00:00Z', projects: [], image: null })", i)
            pg.wait_for_timeout(200); d = pg.evaluate(READ)
            check(d["over"] == 0 and next(c for c in d["cards"] if c["id"] == i)["wide"], f"a {'picture' if pic else 'wide'} note redrawn without a picture is wide and overlaps nothing")
        check(not errors, f"Suggested: no page errors {errors[:1]}")
        pg.close()

        # Pictures that arrive after the 1.5 seconds a batch waits for their sizes (the service worker would hide them from route).
        pg = b.new_page(viewport={"width": 402, "height": 890}, service_workers="block")
        held = []
        pg.route("**/img/*.svg", lambda r: r.continue_() if held is None else held.append(r))
        pg.goto(url); pg.wait_for_timeout(2600)
        n = pg.evaluate(COUNT)
        late, held = held, None
        for r in late: r.continue_()
        pg.wait_for_timeout(1200)
        d = pg.evaluate(READ)
        check(n > 0 and late and d["over"] == 0, f"pictures that arrive late push nothing over another card ({len(late)} late, {d['over']} overlaps)")
        pg.close()
        b.close()
    srv.shutdown()
    print("\nAll checks passed." if not failures else f"\n{len(failures)} failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
