"""Post video check: a note kept from a post with a video plays the clip where its poster frame sits, by itself,
silent and looping, with controls for sound; a GIF loops silently; under reduced motion neither starts or downloads
until tapped; a plain picture stays a picture. Runs the real app against a fake
API in headless Chrome, like video_summary_check.py.
Run:  python3 tests/post_video_check.py      (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("VIDEO_SHOTS")
POSTER = "/poster.png"


def note(i, video):
    return {"id": f"{i}2222222-2222-2222-2222-222222222222", "locked": False, "title": "van Schneider (@vanschneider) on X",
            "body": None, "format": "bookmark", "created_at": "2026-12-04T08:00:00Z", "tags": [],
            "images": [{"id": f"{i}3333333-3333-3333-3333-333333333333", "url": POSTER, "caption": None, "role": None,
                        "page": None, "video": video}],
            "links": [{"url": "https://x.com/vanschneider/status/2125263712172876214", "page_title": "van Schneider on X",
                       "kind": "article", "page_text": "mymind now supports custom Repository cards."}]}


NOTES = {n["id"]: n for n in (note(1, {"url": "/clip.mp4", "ms": 19083, "loops": False}),
                               note(2, {"url": "/clip.mp4", "ms": 3000, "loops": True}),
                               note(3, None))}
KIND = {1: "video", 2: "gif", 3: "picture"}

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "note") r = { note: NOTES[b.id], related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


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
    stub = f"const NOTES = {json.dumps(NOTES)};\n" + STUB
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
    wide = "document.documentElement.scrollWidth - document.documentElement.clientWidth"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, h in ((390, 844), (1440, 900)):
            for i, (nid, n) in enumerate(NOTES.items(), start=1):
                kind = KIND[i]
                for reduced in ((False, True) if kind != "picture" else (False,)):
                    ctx = b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce" if reduced else "no-preference")
                    pg = ctx.new_page()
                    fetched = []
                    pg.route("**/clip.mp4", lambda r: (fetched.append(1), r.fulfill(status=200, body=b"", content_type="video/mp4")))
                    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
                    pg.add_init_script(f"history.replaceState(null, '', '/n/{nid}')")
                    pg.goto(url); pg.wait_for_timeout(900)
                    tag = f"{w} {kind}{' reduced' if reduced else ''}"
                    check(pg.is_visible("#detail"), f"{tag}: the note opens")
                    # On a computer the note's pictures sit on the gallery's stage (4 Dec 2026), on a phone in the note.
                    spread = w >= 1000
                    box_sel = "#d-stage #s-view" if spread else "#detail .d-images"
                    v = pg.locator(f"{box_sel} video")
                    pics = pg.locator("#s-img:visible") if spread else pg.locator("#detail .d-images img")
                    if kind == "picture":
                        check(v.count() == 0 and pics.count() == 1, f"{tag}: a picture stays a picture")
                    else:
                        check(v.count() == 1 and pics.count() == 0, f"{tag}: the clip replaces its poster")
                        check(v.get_attribute("poster") == POSTER, f"{tag}: the poster frame shows before it plays")
                        check(v.evaluate("e => e.playsInline"), f"{tag}: plays inline on a phone")
                        box = v.bounding_box(); col = pg.locator(box_sel).bounding_box()
                        if spread:
                            check(box and col and box["x"] >= col["x"] - 1 and box["x"] + box["width"] <= col["x"] + col["width"] + 1, f"{tag}: the clip sits on the stage")
                        else:
                            check(box and col and abs(box["width"] - col["width"]) < 2, f"{tag}: the clip fills the column")
                        if kind == "video":
                            if reduced:
                                check(v.evaluate("e => e.controls && !e.autoplay && e.preload === 'none'"),
                                      f"{tag}: a video waits for a tap, with controls")
                                check(not fetched, f"{tag}: nothing downloads until it's played")
                            else:
                                check(v.evaluate("e => e.controls && e.autoplay && e.muted && e.loop"),
                                      f"{tag}: a video plays by itself, silent and looping, with controls for sound")
                        else:
                            loops = v.evaluate("e => e.loop && e.muted")
                            check(loops, f"{tag}: a GIF loops silently")
                            check(v.evaluate("e => e.autoplay") == (not reduced), f"{tag}: a GIF {'stays still' if reduced else 'plays by itself'}")
                        if SHOTS and not reduced: pg.screenshot(path=os.path.join(SHOTS, f"post-{kind}-{w}.png"))
                    check(pg.evaluate(wide) <= 0, f"{tag}: the page doesn't widen ({pg.evaluate(wide)}px)")
                    check(not errors, f"{tag}: no page errors {errors[:1]}")
                    ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
