"""Typing scroll check (20 Dec 2026): a long note stays in view while you type.

Keith wrote a long note on his Pixel (Chrome on Android) and, past a point, every keystroke threw the view away from
the words. The old autosize set each textarea's height to "auto" before measuring it: for that moment the sheet or note
was short and its scroll position was clipped to the top. Scroll anchoring can't undo a clipped position, so this
happens in Chrome as well as Safari; the browser then scrolled back to wherever it put the caret, which with the
on-screen keyboard up was not where the words were. autosize now measures a hidden twin, so the textarea only ever grows
or shrinks to its new height.

Checks, at phone and computer sizes, with Chrome's scroll anchoring on and then off (as in Safari): that autosize leaves a scrolled
capture sheet where it was; that typing at the end of a long note keeps the textarea's last line on screen and never
jumps; that autosize gives the same heights as before (an empty note keeps its three rows); and that a long suggested
title (the grey placeholder an untitled note shows) wraps onto as many lines as it needs.

Runs the real app against a fake API in headless Chrome, like autosave_check.py.
Run:  python3 tests/typing_scroll_check.py      (needs: pip install playwright, and Chrome or Chromium)
"""
import os, re, sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import autosave_check as base  # noqa: E402  (its STUB and helpers)

LONG = " ".join(f"word{i}" for i in range(500))


def main():
    import functools, http.server, shutil, tempfile, threading
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(base.ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda m: base.STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js + "\nwindow.autosize = autosize;\n")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = base.chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, h, anchoring in ((390, 500, True), (390, 500, False), (1440, 700, False)):
            pg = b.new_page(viewport={"width": w, "height": h})
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(900)
            if not anchoring: pg.add_style_tag(content="* { overflow-anchor: none !important; }")  # as in Safari
            w = f"{w}{'' if anchoring else ' no anchoring'}"
            pg.click("#new-btn:visible, #lb-new:visible"); pg.wait_for_timeout(200)
            if pg.is_visible("#nw-note"): pg.click("#nw-note"); pg.wait_for_timeout(200)
            if pg.is_visible("#nm-note"): pg.click("#nm-note"); pg.wait_for_timeout(200)
            pg.wait_for_timeout(300)

            sizes = pg.evaluate("""(vals) => ['c-title', 'c-note'].flatMap((id) => vals.map((v) => {
                const t = document.getElementById(id); t.value = v; t.style.height = ''; autosize(t); const now = t.offsetHeight;
                t.style.height = 'auto'; const before = t.scrollHeight; t.style.height = now + 'px'; return [id, v.length, now, before]; }))""",
                ["", "a", "one two three " * 40, "line\n" * 30, "x" * 900])
            off = [s for s in sizes if abs(s[2] - s[3]) > 1]
            check(not off, f"{w}: autosize gives the same heights as before {off}")

            ph = pg.evaluate("""() => { const t = document.getElementById('c-title'); const was = t.placeholder;
                t.value = ''; autosize(t); const one = t.offsetHeight;
                t.placeholder = "Working notes on Lurûn's theology of oath-breaking and the self-giving love of the All Wise"; autosize(t);
                const long = t.offsetHeight, fits = t.scrollHeight <= t.clientHeight + 1;
                t.value = 'Short'; autosize(t); const typed = t.offsetHeight;
                t.value = ''; t.placeholder = was; autosize(t); return [one, long, fits, typed]; }""")
            check(ph[1] > ph[0] * 1.8 and ph[2], f"{w}: a long suggested title shows in full, not cut to one line {ph[:3]}")
            check(abs(ph[3] - ph[0]) < 1, f"{w}: and the box fits the words once a title is typed {ph}")

            kept = pg.evaluate("""(text) => { const s = document.getElementById('capture-form'), t = document.getElementById('c-note');
                t.value = text; autosize(t); const top = Math.min(1500, s.scrollHeight - s.clientHeight); s.scrollTop = top;
                t.value += ' more'; autosize(t); return [top, s.scrollTop]; }""", LONG)
            check(kept[0] > 0 and abs(kept[0] - kept[1]) < 1, f"{w}: autosize leaves the scrolled sheet where it was {kept}")

            pg.evaluate("() => { const t = document.getElementById('c-note'); t.value = ''; autosize(t); }")
            pg.click("#c-note"); pg.keyboard.insert_text(LONG); pg.wait_for_timeout(100)
            where = "(() => { const s = document.getElementById('capture-form'); return [s.scrollTop, document.getElementById('c-note').getBoundingClientRect().bottom]; })()"
            prev = pg.evaluate(where); jumps = []; worst = 0
            for i in range(80):
                pg.keyboard.type(" " if i % 12 == 11 else "x")
                now = pg.evaluate(where)
                if abs(now[0] - prev[0]) > 60: jumps.append((i, prev[0], now[0]))
                worst = max(worst, now[1]); prev = now
            check(not jumps, f"{w}: typing at the end of a long note never jumps {jumps[:3]}")
            check(worst <= h + 1, f"{w}: and the line being typed stays on screen (lowest {round(worst)} of {h})")
            check(not errors, f"{w}: no page errors {errors[:2]}")
            pg.close()
        b.close()
    srv.shutdown()
    print("ok" if not failures else f"{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
