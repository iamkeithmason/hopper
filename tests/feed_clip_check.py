"""Feed clip check: a card whose cover is a post's clip plays it in the feed, silent and looping, while at least half
of it is on screen (Keith, 4 Dec 2026). Checks that no clip downloads before its card comes into view, that at most
two play at once, that clips pause when they leave the screen or a note opens, and that reduced motion and the
browser's data saver keep the poster. Runs the real app against a fake API in headless Chrome, like feed_check.py.
Headless Chromium can't decode X's H.264, so play() and pause() are recorded rather than run, and a clip counts
as downloadable once it has a source (preload is none until then).
Run:  python3 tests/feed_clip_check.py      (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOTAL = 40
CLIPS = {0, 1, 2, 3, 30}  # notes whose cover is a clip; 30 sits far from the first screen

CARDS = [{"id": f"00000000-0000-0000-0000-{i:012d}", "locked": False, "title": f"Note {i}", "excerpt": None,
          "format": "bookmark", "created_at": f"2026-12-{4 - i // 24:02d}T{23 - i % 24:02d}:00:00Z",
          "image": "/poster.png", "host": "x.com", "projects": [], "pinned": False, "color": None, "media": None,
          "video": {"url": f"/clip{i}.mp4", "loops": False} if i in CLIPS else None} for i in range(TOTAL)]

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : CARDS };
  else if (b.action === "note") r = { note: { id: b.id, locked: false, title: "A note", body: "", format: "note",
    created_at: "2026-12-04T08:00:00Z", tags: [], images: [], links: [] }, related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""

# play() and pause() only mark the element, so the check can count what is playing.
SPY = """
HTMLMediaElement.prototype.play = function () { this.dataset.playing = "1"; return Promise.resolve(); };
HTMLMediaElement.prototype.pause = function () { delete this.dataset.playing; };
"""

PLAYING = "[...document.querySelectorAll('#feed video.c-clip[data-playing]')].map((v) => v.closest('.card').dataset.id.slice(-2))"


def chrome():
    for p in ("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
        if os.path.isfile(p):
            return p
    return None


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    shutil.copy(os.path.join(ROOT, "app", "icon-512.png"), os.path.join(tmp, "poster.png"))
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: f"const CARDS = {json.dumps(CARDS)};\n" + STUB, js, count=1, flags=re.M)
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

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, h in ((390, 844), (1440, 900)):
            for mode in ("normal", "reduced", "data saver"):
                ctx = b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce" if mode == "reduced" else "no-preference")
                pg = ctx.new_page()
                fetched = []
                pg.route(re.compile(r".*/clip\d+\.mp4$"), lambda r: (fetched.append(r.request.url.rsplit("/", 1)[1]), r.fulfill(status=200, body=b"", content_type="video/mp4")))
                errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.add_init_script(SPY)
                if mode == "data saver":
                    pg.add_init_script("Object.defineProperty(navigator, 'connection', { value: { saveData: true } })")
                pg.goto(url); pg.wait_for_selector("#feed .card"); pg.wait_for_timeout(800)
                tag = f"{w} {mode}"
                clips = pg.locator("#feed video.c-clip")
                if mode != "normal":
                    check(clips.count() == 0, f"{tag}: the poster stays and no clip is made")
                    check(not fetched, f"{tag}: nothing downloads")
                else:
                    check(clips.count() == len(CLIPS), f"{tag}: each clip card carries its clip ({clips.count()})")
                    far_src = lambda: pg.evaluate(f"document.querySelector(\"#feed .card[data-id$='{30:012d}'] video\").getAttribute('src') || ''")
                    playing = pg.evaluate(PLAYING)
                    check(1 <= len(playing) <= 2, f"{tag}: one or two clips play on the first screen ({playing})")
                    check(not far_src(), f"{tag}: a clip off screen has no source yet, so it can't download")
                    v = clips.first
                    check(v.evaluate("e => e.muted && e.loop && e.playsInline && !e.controls"), f"{tag}: clips are silent, looping, inline, no controls")
                    gap = v.evaluate("""e => { const a = e.getBoundingClientRect(), b = e.parentNode.querySelector('img').getBoundingClientRect();
                      return Math.max(Math.abs(a.width - b.width), Math.abs(a.height - b.height), Math.abs(a.top - b.top)); }""")
                    check(gap < 1, f"{tag}: the clip covers its poster exactly ({gap}px off)")
                    # Scroll the first screen away: its clips pause, and the far clip plays once it's in view.
                    far = pg.locator(f"#feed .card[data-id$='{30:012d}']")
                    far.scroll_into_view_if_needed(); pg.wait_for_timeout(500)
                    playing = pg.evaluate(PLAYING)
                    check("30" in playing and len(playing) <= 2, f"{tag}: the far clip plays once in view, still two at most ({playing})")
                    check(far_src().endswith("/clip30.mp4"), f"{tag}: the far clip gets its source when it comes into view")
                    pg.evaluate("window.scrollTo(0, document.scrollingElement.scrollHeight * (document.documentElement.clientWidth < 700 ? 1 : 0))")
                    pg.wait_for_timeout(500)
                    check("30" not in pg.evaluate(PLAYING), f"{tag}: a clip pauses once it leaves the screen")
                    # Opening a note pauses the feed; closing it starts them again.
                    playing = pg.evaluate(PLAYING)
                    pg.locator("#feed .card:has(video[data-playing])").first.click(); pg.wait_for_timeout(900)
                    check(pg.is_visible("#detail") and not pg.evaluate(PLAYING), f"{tag}: the feed's clips pause while a note is open")
                    pg.go_back(); pg.wait_for_timeout(900)
                    check(pg.is_hidden("#detail") and len(pg.evaluate(PLAYING)) >= 1, f"{tag}: they play again when the note closes")
                check(not errors, f"{tag}: no page errors {errors[:1]}")
                ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
