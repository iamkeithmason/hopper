"""Book pages (3 Dec 2026): an open note of book pages shows "From the book": the book Hopper is sure of (with Yes and
Not this book), or a question when it isn't (Yes, Not this, or type the book), or "Which book is this?" when it can't
tell, then each page's words with the page number, the reader's highlights and Copy, then other notes from the same
book. An identified or confirmed book shows its reading status (To read, Reading, Read; HOP-86), says when saving
pages marked it Reading, and a tap sends book_status. While pages are being read it says so. The capture sheet's Book page switch appears only with an image and sends
book_page. Nothing widens the page on a phone, and no "null" shows as text.

Runs the real app against a fake API in headless Chrome, like video_summary_check.py.
Run:  python3 tests/book_check.py   (needs: pip install playwright, and Chrome or Chromium)
      BOOK_SHOTS=dir saves screenshots of each state at phone width.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("BOOK_SHOTS")
PIXEL = "data:image/svg+xml;utf8," + "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='450'><rect width='300' height='450' fill='%23f4efe4'/></svg>"
# Walden (1854), public domain.
P150 = ("I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I "
        "could not learn what it had to teach, and not, when I came to die, discover that I had not lived.\n\n"
        "I did not wish to live what was not life, living is so dear; nor did I wish to practise resignation, unless it was "
        "quite necessary.")
P151 = "Still we live meanly, like ants; though the fable tells us that we were long ago changed into men."
WALDEN = {"title": "Walden", "author": "Henry David Thoreau", "year": "1854", "edition": None, "publisher": "Ticknor and Fields",
          "confidence": "high", "basis": "Running head 'Walden' and the passage itself.", "openlibrary_key": "/works/OL53908W"}


def note(i, book, pages=True):
    imgs = [{"id": f"a{i}", "url": PIXEL, "caption": None, "role": None, "page": None, "text": P150 if pages else None,
             "page_label": "150" if pages else None, "highlights": ["to front only the essential facts of life"] if pages else []},
            {"id": f"b{i}", "url": PIXEL, "caption": None, "role": None, "page": None, "text": P151 if pages else None,
             "page_label": "151" if pages else None, "highlights": []}]
    return {"id": f"{i}1111111-1111-4111-8111-111111111111", "locked": False, "title": None, "display_title": "Walden pages",
            "body": None, "format": "image", "created_at": "2026-12-03T17:00:00Z", "tags": [], "links": [], "images": imgs,
            "book": book}


NOTES = [
    note(1, {"status": "identified", "book": WALDEN, "candidates": [WALDEN], "page": "150–151",
             "others": [{"id": "51111111-1111-4111-8111-111111111111", "title": "Walden, Economy", "page": "12"}],
             "work": {"id": "w1", "title": "Walden", "status": "reading", "by": "pages"}}),
    note(2, {"status": "ask", "book": None, "page": "150–151", "others": [],
             "candidates": [{**WALDEN, "confidence": "medium", "basis": "The passage reads like Thoreau, but no page names the book."}]}),
    note(3, {"status": "unknown", "book": None, "candidates": [], "page": None, "others": []}),
    note(4, {"status": "reading", "book": None, "candidates": [], "page": None, "others": []}, pages=False),
    note(5, {"status": "confirmed", "book": WALDEN, "candidates": [], "page": "12", "others": [],
             "work": {"id": "w1", "title": "Walden", "status": None, "by": None}}),
]
BY_ID = {n["id"]: n for n in NOTES}

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const NOTES = %s;
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "note") r = { note: NOTES[b.id], related: [] };
  else if (b.action === "book") r = { ok: true, book: NOTES[b.id].book };
  else if (b.action === "book_status") r = { ok: true, status: b.status };
  else if (b.action === "capture") r = { saved: { id: "x", title: "" }, filed: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
""" % json.dumps(BY_ID)


def tiny_png():
    """A valid 8x8 white PNG."""
    import struct, zlib
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    raw = b"".join(b"\x00" + b"\xff" * 24 for _ in range(8))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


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
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)
    png = os.path.join(tmp, "page.png")
    open(png, "wb").write(tiny_png())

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
        for name, vp in (("phone", {"width": 390, "height": 844}), ("desktop", {"width": 1440, "height": 900})):
            ctx = b.new_context(viewport=vp, device_scale_factor=2 if SHOTS else 1)
            ctx.grant_permissions(["clipboard-read", "clipboard-write"])
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(600)

            def open_note(n):
                pg.evaluate(f"() => {{ history.pushState({{}}, '', '/n/{n['id']}'); dispatchEvent(new PopStateEvent('popstate')); }}")
                pg.wait_for_timeout(500)
            def shot(tag):
                if SHOTS and name == "phone":
                    os.makedirs(SHOTS, exist_ok=True)
                    pg.evaluate("() => { document.getElementById('toast').hidden = true; }")
                    pg.locator("#d-body section.book").screenshot(path=os.path.join(SHOTS, f"book-{tag}.png"))
            def calls():
                return pg.evaluate("() => CALLS.filter((c) => c.action === 'book')")
            def no_overflow(tag):
                wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#d-body *')].some((e) => e.scrollWidth > e.closest('#d-body').clientWidth + 1 && getComputedStyle(e).overflowX === 'visible' && e.tagName !== 'DETAILS')")
                check(not wide, f"{name} {tag}: nothing widens the note")
                check("null" not in pg.inner_text("#d-body"), f"{name} {tag}: no 'null' as text")

            # Identified: the book, its basis, page, both pages with labels, the highlight, Copy, and more from the book.
            open_note(NOTES[0])
            sec = "#d-body section.book"
            check(pg.is_visible(sec), f"{name} identified: the note shows From the book")
            txt = pg.inner_text(sec)
            check("Walden" in txt and "Henry David Thoreau, 1854" in txt and "p. 150–151" in txt, f"{name} identified: title, author, year and pages")
            check(pg.locator(f"{sec} .bk-page").count() == 2 and "PAGE 150" in txt.upper() and "PAGE 151" in txt.upper(), f"{name} identified: each page with its number")
            check(pg.locator(f"{sec} .bk-marks blockquote").count() == 1, f"{name} identified: the highlight is marked")
            check(pg.locator(f"{sec} .bk-text").count() == 3, f"{name} identified: paragraphs kept")
            check("Walden, Economy" in txt and "p. 12" in txt, f"{name} identified: other notes from the same book")
            pg.locator(f"{sec} .bk-head button").first.click(); pg.wait_for_timeout(200)
            check(pg.evaluate("() => navigator.clipboard.readText()") == P150, f"{name} identified: Copy copies the page's words")
            no_overflow("identified"); shot("identified")
            # HOP-86: the reading status under the book, and why it says Reading.
            check(pg.locator(f"{sec} .bk-st button[aria-pressed='true']").inner_text() == "Reading", f"{name} identified: shows Reading")
            check("Marked Reading when you saved pages of it" in txt, f"{name} identified: says saving pages marked it")
            pg.locator(f"{sec} .bk-st button:has-text('Read')").last.click(); pg.wait_for_timeout(200)
            st = pg.evaluate("() => CALLS.filter((c) => c.action === 'book_status')")
            check(st and st[-1] == {"action": "book_status", "id": "w1", "status": "read"}, f"{name} identified: Read sends book_status ({st[-1:]})")
            check(pg.locator(f"{sec} .bk-st button[aria-pressed='true']").inner_text() == "Read"
                  and "saved pages" not in pg.inner_text(sec), f"{name} identified: shows Read at once, as Keith's")
            pg.get_by_role("button", name="Not this book").click(); pg.wait_for_timeout(400)
            check(calls()[-1] == {"action": "book", "id": NOTES[0]["id"], "answer": "no"}, f"{name} identified: Not this book rejects it")

            # Ask: a question, never a statement, with Yes, Not this and a typed book.
            open_note(NOTES[1])
            txt = pg.inner_text(sec)
            check("Is this" in txt and "Hopper isn't sure" in txt, f"{name} ask: asks rather than states")
            check(pg.locator(f"{sec} .bk-st").count() == 0, f"{name} ask: no reading status for a book Hopper isn't sure of")
            no_overflow("ask"); shot("ask")
            pg.get_by_role("button", name="Yes", exact=True).click(); pg.wait_for_timeout(400)
            check(calls()[-1] == {"action": "book", "id": NOTES[1]["id"], "answer": "yes", "candidate": 0}, f"{name} ask: Yes confirms the candidate")
            open_note(NOTES[1])
            pg.click(f"{sec} details summary")
            pg.fill(f"{sec} .bk-form input[aria-label='Book title']", "Walden; or, Life in the Woods")
            pg.fill(f"{sec} .bk-form input[aria-label='Author']", "Thoreau")
            pg.click(f"{sec} .bk-form button[type=submit]"); pg.wait_for_timeout(400)
            check(calls()[-1] == {"action": "book", "id": NOTES[1]["id"], "answer": "set", "title": "Walden; or, Life in the Woods", "author": "Thoreau"},
                  f"{name} ask: a typed book is sent")

            # Unknown: asks which book, with the form open.
            open_note(NOTES[2])
            check("Which book is this?" in pg.inner_text(sec) and pg.is_visible(f"{sec} .bk-form input[aria-label='Book title']"), f"{name} unknown: asks which book")
            no_overflow("unknown"); shot("unknown")

            # Reading: says so, no pages yet, no buttons.
            open_note(NOTES[3])
            check("Reading these pages" in pg.inner_text(sec) and pg.locator(f"{sec} .bk-page").count() == 0
                  and pg.locator(f"{sec} button").count() == 0, f"{name} reading: says it is reading")

            # Confirmed: no question.
            open_note(NOTES[4])
            check("Walden" in pg.inner_text(sec) and pg.get_by_role("button", name="Yes, that's it").count() == 0, f"{name} confirmed: no question")
            check(pg.locator(f"{sec} .bk-st button").count() == 3 and pg.locator(f"{sec} .bk-st button[aria-pressed='true']").count() == 0,
                  f"{name} confirmed: status buttons, none set")
            pg.click("#d-back") if pg.is_visible("#d-back") else pg.keyboard.press("Escape")
            pg.wait_for_timeout(400)

            # Capture: Book page switch only with an image, and it reaches the API.
            pg.evaluate("() => history.pushState({}, '', '/')")
            pg.evaluate("() => document.getElementById('new-btn').click()"); pg.wait_for_timeout(300)
            check(pg.is_hidden("label:has(#c-book)"), f"{name} capture: no Book page switch without an image")
            pg.set_input_files("#c-file", png); pg.wait_for_timeout(300)
            check(pg.is_visible("label:has(#c-book)"), f"{name} capture: Book page switch with an image")
            pg.click("label:has(#c-book)")
            pg.click("#capture-save"); pg.wait_for_timeout(500)
            cap = pg.evaluate("() => CALLS.filter((c) => c.action === 'capture').pop()")
            check(bool(cap) and cap.get("book_page") is True, f"{name} capture: book_page is sent ({pg.inner_text('#toast') if not cap else ''})")
            check(not errors, f"{name}: no script errors ({errors[:2]})")
            ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
