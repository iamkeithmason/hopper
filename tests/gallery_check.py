"""Desktop gallery check (4 Dec 2026): on a wide screen a note with pictures opens as a spread, its pictures on a
stage to the left (thumbnails, arrows and keys step through them; a click zooms to the spot and back; a trackpad pinch
zooms; Z holds a loupe; F hides the note) and the note in a panel to the right. Notes like it wait on a board under the
spread ("More like this", its heading peeking), which Same look re-sorts by look through hopper-api's same_look. A
text note, a note with captured pages and every note on a phone keep the one-column view; a YouTube link with no
pictures plays on the stage. From Keith's first look (4 Dec): one dark stage for every picture, no layout shift between
the loading view and the note (a spread's loading view is already a spread), and in loupe mode the pointer shows
everywhere but over the picture. Runs the real app against a fake API in headless Chrome, like post_video_check.py.
Run:  python3 tests/gallery_check.py      (needs: pip install playwright, and Chrome or Chromium)
      GALLERY_SHOTS=dir saves screenshots.
"""
import functools, http.server, json, os, re, shutil, struct, sys, tempfile, threading, zlib

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("GALLERY_SHOTS")
PIC = "/pic.png"  # the app icon, 512 x 512
BIG = "/big.png"  # a picture far larger than the stage, 2400 x 1600


def big_png(path, w=2400, h=1600):
    rows = b"".join(b"\x00" + bytes((200, 120, 60)) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                           + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def img(i, swatches=True):
    return {"id": f"a{i}", "url": f"{PIC}?{i}", "caption": None, "role": None, "page": None, "video": None,
            "swatches": [{"hex": "#e9592c", "share": 40}, {"hex": "#1d1c1a", "share": 30}] if swatches else None}


BASE = {"locked": False, "body": "Shadcncraft branding is done.", "format": "bookmark", "created_at": "2026-12-04T08:00:00Z",
        "tags": [{"kind": "topic", "name": "branding"}], "why_saved": "One orange, one black.",
        "links": [{"url": "https://x.com/keilethh/status/1", "page_title": "Keileth on X", "kind": "article"}]}
G, T, P = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"
V = "44444444-4444-4444-8444-444444444444"
OWN = "/object/sign/hopper-images/app/g/0.png?token=t"  # a stored picture, as hopper-api signs it
NOTES = {
    G: {**BASE, "id": G, "title": "Keileth (@keilethh) on X", "images": [img(1), img(2), img(3, swatches=False)]},
    T: {**BASE, "id": T, "title": "A text note", "images": [], "links": []},
    P: {**BASE, "id": P, "title": "A captured page", "images": [{**img(4), "role": "first-screen-1440", "page": "https://example.com"}],
          "links": [{"url": "https://example.com", "page_title": "Example", "page_read": {"summary": "A page."}}]},
    V: {**BASE, "id": V, "title": "Fantasy as a Christian genre", "images": [], "format": "bookmark",
          "links": [{"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "page_title": "Fantasy as a Christian genre", "kind": "video",
                     "thumbnail_url": BIG}]},
}
FEED = [{"id": G, "title": "Keileth (@keilethh) on X", "image": OWN, "media": {"kind": "set", "count": 3}, "created_at": "2026-12-04T08:00:00Z"},
        {"id": V, "title": "Fantasy as a Christian genre", "image": BIG, "media": {"kind": "video"}, "created_at": "2026-12-04T07:00:00Z"},
        {"id": T, "title": "A text note", "excerpt": "Words only.", "created_at": "2026-12-04T06:00:00Z"}]
REL = [{"id": f"r{i}", "title": f"Related {i}", "image": OWN if i == 0 else f"{PIC}?r{i}", "created_at": "2026-12-01T08:00:00Z"} for i in range(5)]
LOOK = [{"id": f"l{i}", "title": f"Same look {i}", "image": f"{PIC}?l{i}", "created_at": "2026-12-01T08:00:00Z"} for i in range(3)]

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; CALLS.push(b);
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned ? [] : FEED };
  else if (b.action === "note") { await new Promise((ok) => setTimeout(ok, window.NOTE_DELAY || 0));
    r = { note: NOTES[b.id] || { ...NOTES["11111111-1111-4111-8111-111111111111"], id: b.id }, related: b.id === "11111111-1111-4111-8111-111111111111" ? REL : [] }; }
  else if (b.action === "same_look") r = { notes: LOOK };
  else if (b.action === "update") r = { note: { edited_at: "2026-12-04T10:00:00Z" } };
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
    shutil.copy(os.path.join(ROOT, "app", "icon-512.png"), os.path.join(tmp, "pic.png"))
    big_png(os.path.join(tmp, "big.png"))
    os.makedirs(os.path.join(tmp, "object/sign/hopper-images/app/g"))
    shutil.copy(os.path.join(ROOT, "app", "icon-512.png"), os.path.join(tmp, "object/sign/hopper-images/app/g/0.png"))
    js = open(os.path.join(tmp, "app.js")).read()
    stub = f"const NOTES = {json.dumps(NOTES)}, REL = {json.dumps(REL)}, LOOK = {json.dumps(LOOK)}, FEED = {json.dumps(FEED)};\n" + STUB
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
    shot = lambda pg, name: SHOTS and pg.screenshot(path=os.path.join(SHOTS, f"{name}.png"))

    def open_note(b, nid, w, h=900):
        ctx = b.new_context(viewport={"width": w, "height": h})
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.add_init_script(f"if (window === top) history.replaceState(null, '', '/n/{nid}')")
        pg.goto(url); pg.wait_for_timeout(900)
        return ctx, pg, errors

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # A note with three pictures, on a computer.
        ctx, pg, errors = open_note(b, G, 1440)
        check(pg.is_visible("#d-stage"), "1440: a note with pictures opens as a spread")
        stage, body = pg.locator("#d-stage").bounding_box(), pg.locator("#d-body").bounding_box()
        check(stage and body and stage["x"] < body["x"] and stage["width"] > body["width"], "1440: pictures on the left, the note on the right")
        check(pg.locator("#d-body .d-images").count() == 0, "1440: the pictures aren't repeated in the panel")
        check(pg.locator("#s-thumbs button").count() == 3, "1440: one thumbnail a picture")
        check(pg.inner_text("#s-count") == "1 of 3", "1440: the count says 1 of 3")
        ground = "getComputedStyle(document.getElementById('d-stage')).backgroundColor"
        dark = pg.evaluate(ground)
        check(dark == "rgb(22, 21, 20)", f"1440: the stage is the one dark ground ({dark})")
        check(pg.locator("#s-swatches button").count() == 2 and pg.is_visible("#s-same"), "1440: swatches and Same look show for a measured picture")
        shot(pg, "spread")
        pg.click("#s-next"); check(pg.inner_text("#s-count") == "2 of 3", "1440: the arrow shows the next picture")
        check(pg.evaluate(ground) == dark, "1440: the ground stays the same on the next picture")
        pg.keyboard.press("ArrowRight"); check(pg.inner_text("#s-count") == "3 of 3", "1440: the right arrow key steps on")
        check(not pg.is_visible("#s-same"), "1440: no Same look for a picture without a measured palette")
        pg.click("#s-thumbs button >> nth=0"); check(pg.inner_text("#s-count") == "1 of 3", "1440: a thumbnail jumps to its picture")
        pct = lambda: int(pg.inner_text("#s-pct").rstrip("%"))
        fit = pct()
        v = pg.locator("#s-view").bounding_box()
        pg.mouse.click(v["x"] + v["width"] / 2 + 40, v["y"] + v["height"] / 2 + 40); pg.wait_for_timeout(400)
        check(pct() > fit and pg.is_visible("#s-map"), f"1440: a click zooms in ({fit}% to {pct()}%) and shows where you are")
        shot(pg, "zoomed")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
        check(pct() == fit, "1440: Escape fits the picture again")
        pg.mouse.move(v["x"] + v["width"] / 2, v["y"] + v["height"] / 2)
        pg.keyboard.down("Control"); pg.mouse.wheel(0, -100); pg.keyboard.up("Control"); pg.wait_for_timeout(200)
        check(pct() > fit, "1440: a trackpad pinch (ctrl + wheel) zooms in")
        pg.keyboard.press("0"); pg.wait_for_timeout(400)
        pg.keyboard.down("z"); pg.mouse.move(v["x"] + v["width"] / 2 + 5, v["y"] + v["height"] / 2 + 5)
        check(pg.is_visible("#s-loupe"), "1440: holding Z shows the loupe over the picture")
        check(pg.evaluate("getComputedStyle(document.getElementById('s-view')).cursor") == "none", "1440: over the picture the loupe stands in for the pointer")
        pg.hover("#s-pct")
        check(not pg.is_visible("#s-loupe") and pg.evaluate("getComputedStyle(document.getElementById('s-pct')).cursor") != "none",
              "1440: in loupe mode the pointer shows over the zoom controls")
        z = pg.locator("#s-view").bounding_box(); pg.mouse.move(z["x"] + 6, z["y"] + 6)
        check(pg.evaluate("getComputedStyle(document.getElementById('s-view')).cursor") != "none", "1440: and over the dark round the picture")
        pg.keyboard.up("z"); check(not pg.is_visible("#s-loupe"), "1440: letting go of Z hides it")
        pg.keyboard.press("f"); pg.wait_for_timeout(200)
        check(not pg.is_visible("#d-body .quiet.title"), "1440: F hides the note")
        pg.keyboard.press("f"); pg.wait_for_timeout(200)
        check(pg.is_visible("#d-body .quiet.title"), "1440: F brings it back")
        pg.click("#d-body .quiet.title"); pg.keyboard.press("f"); pg.wait_for_timeout(200)
        check(pg.is_visible("#d-body .quiet.title") and "f" in pg.input_value("#d-body .quiet.title"), "1440: typing in the note isn't taken as a key")
        # More like this: its heading peeks under the spread; the panel's foot jumps to it.
        rel = pg.locator("#d-related").bounding_box()
        check(rel and rel["y"] < 900, "1440: the More like this board peeks under the spread")
        check("5" in pg.inner_text("#d-more-link"), "1440: the panel's foot says how many related notes")
        pg.click("#d-more-link"); pg.wait_for_timeout(700)
        check(pg.locator("#dr-board .card").count() == 5, "1440: the board shows the related notes")
        check(pg.locator("#d-related").bounding_box()["y"] < 200, "1440: More like this scrolls the board into view")
        pg.click("#d-related [data-look=look]"); pg.wait_for_timeout(400)
        check(any(c.get("action") == "same_look" and c.get("id") == G for c in pg.evaluate("CALLS")), "1440: Same look asks hopper-api for same_look")
        check(pg.locator("#dr-board .card").count() == 3 and "Same look" in pg.inner_text("#dr-title"), "1440: the board re-sorts by look")
        shot(pg, "same-look")
        pg.evaluate("document.getElementById('detail').scrollTop = 0"); pg.wait_for_timeout(200)
        pg.click("#s-same"); pg.wait_for_timeout(700)
        check(pg.locator("#d-related").bounding_box()["y"] < 200 and pg.locator("#dr-board .card").count() == 3, "1440: Same look on the picture jumps to the board, sorted by look")
        check(pg.evaluate(wide) <= 0, f"1440: the page doesn't widen ({pg.evaluate(wide)}px)")
        check(not errors, f"1440: no page errors {errors[:1]}")
        ctx.close()

        # A YouTube link with no pictures: the player on the stage, once.
        ctx, pg, errors = open_note(b, V, 1440)
        check(pg.is_visible("#d-stage") and pg.locator("#s-view iframe").count() == 1, "1440: a video link plays on the stage")
        check(pg.locator("#d-body iframe").count() == 0, "1440: the player isn't repeated in the panel")
        check(pg.evaluate(ground) == dark, "1440: the video's stage is the same dark ground")
        shot(pg, "video")
        check(not errors, f"1440: video note: no page errors {errors[:1]}")
        ctx.close()

        # Tapping a card: the loading view already has the final layout, so nothing moves when the note arrives.
        boxes = "['s-view', 'd-more-link', 'detail-close'].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })"
        ctx = b.new_context(viewport={"width": 1440, "height": 900}); pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(900); pg.evaluate("window.NOTE_DELAY = 800")
        # The video note twice: the second time its still is already in the browser's memory, as when Keith saw it huge.
        for nid, what in ((V, "a video note"), (G, "a note with pictures"), (V, "a video note, opened again")):
            pg.click(f"#feed .card[data-id='{nid}']"); pg.wait_for_timeout(60)
            loading = (pg.is_visible("#d-stage"), pg.evaluate(boxes))
            # The loading picture (the card's own, already in the browser's memory) is fitted to the stage from the
            # first frame, never shown at full size in a corner (Keith, 4 Dec: a video's still came up huge).
            if True:
                off = pg.evaluate("""(() => { const v = document.getElementById('s-view').getBoundingClientRect(), i = document.getElementById('s-img');
                  const r = i.getBoundingClientRect(); return getComputedStyle(i).visibility !== 'visible' ? 'hidden'
                  : [Math.round(r.x + r.width / 2 - v.x - v.width / 2), Math.round(r.y + r.height / 2 - v.y - v.height / 2)]; })()""")
                check(off == [0, 0], f"tap: {what}: the loading picture sits fitted in the middle of the stage (off by {off})")
            pg.wait_for_timeout(1100)
            loaded = (pg.is_visible("#d-stage"), pg.evaluate(boxes))
            check(loading[0] and loaded[0], f"tap: {what} loads as a spread and stays one")
            check(loading[1] == loaded[1], f"tap: {what}: the stage and panel don't move as it loads {loading[1]} {loaded[1]}")
            pg.click("#detail-close"); pg.wait_for_timeout(600)
        pg.click(f"#feed .card[data-id='{T}']"); pg.wait_for_timeout(350)
        check(not pg.is_visible("#d-stage"), "tap: a text note loads in one column")
        pg.wait_for_timeout(1100); pg.click("#detail-close"); pg.wait_for_timeout(600)
        # A card from More like this, inside an open spread: the spread stays while the next note loads.
        pg.click(f"#feed .card[data-id='{G}']"); pg.wait_for_timeout(1300)
        pg.click("#d-more-link"); pg.wait_for_timeout(600); pg.click("#dr-board .card >> nth=0"); pg.wait_for_timeout(300)
        check(pg.is_visible("#d-stage") and pg.locator("#d-body .d-images").count() == 0, "tap: a related card's note loads as a spread, not one column")
        check(not errors, f"tap: no page errors {errors[:1]}")
        ctx.close()

        # Notes that keep the one-column view.
        for nid, w, what in ((T, 1440, "a text note on a computer"), (P, 1440, "a captured page on a computer"), (G, 390, "a note with pictures on a phone"), (G, 900, "a note with pictures in a narrow window")):
            ctx, pg, errors = open_note(b, nid, w, 844 if w == 390 else 900)
            check(pg.is_visible("#detail") and not pg.is_visible("#d-stage") and not pg.is_visible("#d-related"), f"{w}: {what} keeps one column")
            if nid == G:
                check(pg.locator("#d-body .d-images img").count() == 3, f"{w}: the pictures sit in the note")
                check("related in your hopper" in pg.inner_text("#d-body").lower(), f"{w}: related notes stay under the note")
            check(pg.evaluate(wide) <= 0, f"{w}: {what}: the page doesn't widen")
            check(not errors, f"{w}: {what}: no page errors {errors[:1]}")
            ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
