"""Desktop gallery check (4 Dec 2026): on a wide screen a note with pictures opens as a spread, its pictures on a
stage to the left (thumbnails, arrows and keys step through them; a click zooms to the spot and back; a trackpad pinch
zooms; Z holds a loupe; F hides the note) and the note in a panel to the right. Notes like it wait on a board under the
spread ("More like this", its heading peeking), which Same look re-sorts by look through hopper-api's same_look. A
text note, a note with captured pages and every note on a phone keep the one-column view. Runs the real app against a
fake API in headless Chrome, like post_video_check.py.
Run:  python3 tests/gallery_check.py      (needs: pip install playwright, and Chrome or Chromium)
      GALLERY_SHOTS=dir saves screenshots.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("GALLERY_SHOTS")
PIC = "/pic.png"  # the app icon, 512 x 512


def img(i, swatches=True):
    return {"id": f"a{i}", "url": f"{PIC}?{i}", "caption": None, "role": None, "page": None, "video": None,
            "swatches": [{"hex": "#e9592c", "share": 40}, {"hex": "#1d1c1a", "share": 30}] if swatches else None}


BASE = {"locked": False, "body": "Shadcncraft branding is done.", "format": "bookmark", "created_at": "2026-12-04T08:00:00Z",
        "tags": [{"kind": "topic", "name": "branding"}], "why_saved": "One orange, one black.",
        "links": [{"url": "https://x.com/keilethh/status/1", "page_title": "Keileth on X", "kind": "article"}]}
G, T, P = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"
NOTES = {
    G: {**BASE, "id": G, "title": "Keileth (@keilethh) on X", "images": [img(1), img(2), img(3, swatches=False)]},
    T: {**BASE, "id": T, "title": "A text note", "images": [], "links": []},
    P: {**BASE, "id": P, "title": "A captured page", "images": [{**img(4), "role": "first-screen-1440", "page": "https://example.com"}],
          "links": [{"url": "https://example.com", "page_title": "Example", "page_read": {"summary": "A page."}}]},
}
REL = [{"id": f"r{i}", "title": f"Related {i}", "image": f"{PIC}?r{i}", "created_at": "2026-12-01T08:00:00Z"} for i in range(5)]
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
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "note") r = { note: NOTES[b.id], related: b.id === "11111111-1111-4111-8111-111111111111" ? REL : [] };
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
    js = open(os.path.join(tmp, "app.js")).read()
    stub = f"const NOTES = {json.dumps(NOTES)}, REL = {json.dumps(REL)}, LOOK = {json.dumps(LOOK)};\n" + STUB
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
        pg.add_init_script(f"history.replaceState(null, '', '/n/{nid}')")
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
        check(pg.evaluate("getComputedStyle(document.getElementById('d-stage')).getPropertyValue('--stage-tint').trim()") == "#e9592c",
              "1440: the stage takes the picture's main colour")
        check(pg.locator("#s-swatches button").count() == 2 and pg.is_visible("#s-same"), "1440: swatches and Same look show for a measured picture")
        shot(pg, "spread")
        pg.click("#s-next"); check(pg.inner_text("#s-count") == "2 of 3", "1440: the arrow shows the next picture")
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
