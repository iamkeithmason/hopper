"""Books board (9 Dec 2026, Keith chose "A, with B as a toggle"): every book Hopper found across the notes on one board.
The boards home shows a Books board first under Sorted by Hopper; it opens the Books view (also in the menu and the
phone's navigation sheet). Covers is the default: Open Library's cover or the book's cloth cover, a status tag, and
how many notes mention it. Filters (All, Not marked, To read, Reading, Read) carry counts; sorting by title ignores a
leading "The". List shows one row a book with its status buttons; the choice is kept after a reload. A book's sheet
shows Hopper's blurb (About, Why it's in your notes, and a doubt line with Not this book when Hopper isn't sure
which book it is), marks its status (sent as book_status, tapping the same one clears it), lists the notes that mention it (a tap opens
the note; a locked note is never a link), links to Open Library, a library and a bookshop, and offers Not this book
(title and author, sent as book_fix) and Not a book (off the board, with Undo). Nothing widens the page.

Run:  python3 tests/books_check.py   (needs Playwright and Chrome or Chromium)
      BOOKS_SHOTS=dir saves screenshots at phone and desktop width.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("BOOKS_SHOTS")
COVER = "data:image/svg+xml;utf8," + "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='270'><rect width='180' height='270' fill='%232f4a3a'/></svg>"
N1 = "21111111-1111-4111-8111-111111111111"
BOOKS = [
    {"id": "b1", "title": "The City in History", "author": "Lewis Mumford", "year": 1961, "openlibrary_key": "/works/OL1W", "isbn": "9780140137170",
     "cover": COVER, "status": "to", "pages": False, "last": "2024-07-30T17:00:00Z",
     "blurb": {"about": "Mumford's history of the city from its ancient beginnings to the modern metropolis.",
               "why": "It sits on your July 2024 reading list on urbanism.", "sure": True, "doubt": None},
     "notes": [{"id": N1, "title": "Reading list", "locked": False, "pages": False}, {"id": "x", "title": "Locked note", "locked": True, "pages": False}]},
    {"id": "b2", "title": "Beowulf", "author": "Seamus Heaney", "year": 2000, "openlibrary_key": None, "isbn": None, "cover": None,
     "status": None, "pages": False, "last": "2025-01-01T00:00:00Z",
     "notes": [{"id": N1, "title": "Reading list", "locked": False, "pages": False}] * 3},
    {"id": "b3", "title": "Twilight of the Godlings: The Shadowy Beginnings", "author": "Francis Young", "year": 2023, "openlibrary_key": None,
     "isbn": None, "cover": "https://127.0.0.1:1/missing.jpg", "status": "reading", "status_by": "pages", "pages": True, "last": "2026-12-01T00:00:00Z",
     "blurb": {"about": None, "why": "You saved two pages from it in December 2026.", "sure": False, "doubt": "There may be two books by this title."},
     "notes": [{"id": N1, "title": "Pages", "locked": False, "pages": True}]},
]
for i in range(4, 19):
    BOOKS.append({"id": f"b{i}", "title": f"Another Book {i}", "author": f"Author {i}", "year": None, "openlibrary_key": None, "isbn": None,
                  "cover": None, "status": None, "pages": False, "last": "2020-01-01T00:00:00Z", "notes": [{"id": N1, "title": "Reading list", "locked": False, "pages": False}]})
BOOKS.append({**BOOKS[-1], "id": "b19", "title": "Dune", "author": "Frank Herbert"})
NOTE = {"id": N1, "locked": False, "title": "Reading list", "body": "1. The City in History", "format": "list",
        "created_at": "2024-07-30T17:00:00Z", "tags": [], "links": [], "images": [], "book": None, "book_list": None}

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const BOOKS = %s, NOTE = %s;
window.__sent = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action !== "event") window.__sent.push(b);
  if (b.action === "projects") r = { projects: [{ id: "p1", name: "Essays", notes: 3, cover: [] }], all: { notes: 3, cover: [] }, boards: [],
    books: { count: BOOKS.length, cover: [{ image: %s }] } };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "status") r = {};
  else if (b.action === "books") r = { books: JSON.parse(JSON.stringify(BOOKS)) };
  else if (b.action === "book_status") r = { ok: true, status: b.status };
  else if (b.action === "not_book") r = { ok: true };
  else if (b.action === "book_fix") r = { ok: true, found: true, book: { ...BOOKS[1], title: b.title, author: b.author, year: 1991, blurb: null } };
  else if (b.action === "note") r = { note: NOTE, related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
""" % (json.dumps(BOOKS), json.dumps(NOTE), json.dumps(COVER))



def to_boards(pg):
    """Hopper opens on every note (15 Dec 2026); the project boards are a tap on the Projects | Notes switch."""
    pg.locator("#notes-head .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(500)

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
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(700); to_boards(pg)
            sent = lambda a: [x for x in pg.evaluate("() => window.__sent") if x["action"] == a]
            shot = lambda f: SHOTS and (os.makedirs(SHOTS, exist_ok=True) or pg.screenshot(path=os.path.join(SHOTS, f"books-{f}-{name}.png")))

            tile = pg.locator('#kinds-grid [data-kind="books"]')
            check(tile.count() == 1 and pg.locator("#kinds-grid .board").first.get_attribute("data-kind") == "books", f"{name}: Books leads Sorted by Hopper")
            check(name == "phone" or "19 books" in tile.inner_text().lower(), f"{name}: the tile counts the books (phones show names only)")
            shot("home")
            tile.click(); pg.wait_for_timeout(500)
            check(pg.is_visible("#books") and not pg.is_visible("#boards"), f"{name}: the tile opens the Books view")
            check("19 books in your notes" in pg.inner_text("#bk-count"), f"{name}: the head counts the books")
            tiles = pg.locator("#bk-grid .bk-tile")
            check(tiles.count() == 19, f"{name}: one cover a book")
            check(tiles.first.get_attribute("data-book") == "b2", f"{name}: most mentioned first")
            city = pg.locator('#bk-grid [data-book="b1"]')
            check(city.locator("img").count() == 1 and "To read" in city.inner_text(), f"{name}: Open Library cover and status tag")
            check(pg.locator('#bk-grid [data-book="b3"] .cover').count() == 1, f"{name}: a cloth cover when the picture fails")
            check("Twilight of the Godlings" in pg.inner_text('#bk-grid [data-book="b3"] .bk-t') and "Shadowy" not in pg.inner_text('#bk-grid [data-book="b3"] .bk-t'), f"{name}: tile title drops the subtitle")
            check("1 note · pages" in pg.inner_text('#bk-grid [data-book="b3"]'), f"{name}: book pages say so")
            shot("covers")
            pg.select_option(".bk-sort", "title"); pg.wait_for_timeout(100)
            order = pg.eval_on_selector_all("#bk-grid .bk-tile", "ts => ts.map(t => t.dataset.book)")
            check(order.index("b2") < order.index("b1") < order.index("b19") < order.index("b3"), f"{name}: title sort ignores a leading 'The'")
            pg.locator('.bk-pill:has-text("Reading")').first.click(); pg.wait_for_timeout(100)
            check(tiles.count() == 1 and tiles.first.get_attribute("data-book") == "b3", f"{name}: Reading filter")
            pg.locator('.bk-pill:has-text("Not marked")').click(); pg.wait_for_timeout(100)
            check(tiles.count() == 17, f"{name}: Not marked filter ({tiles.count()})")
            pg.locator('.bk-pill:has-text("All")').click(); pg.select_option(".bk-sort", "mentions"); pg.wait_for_timeout(100)

            # List mode
            pg.locator('#bk-mode button:has-text("List")').click(); pg.wait_for_timeout(100)
            rows = pg.locator("#bk-grid .bk-row")
            check(rows.count() == 19, f"{name}: List shows one row a book")
            check("Seamus Heaney · 2000 · 3 notes" in rows.first.inner_text(), f"{name}: row says author, year and notes")
            rows.first.locator('.bk-st button:has-text("Read")').last.click(); pg.wait_for_timeout(200)
            st = sent("book_status")
            check(st and st[-1] == {"action": "book_status", "id": "b2", "status": "read"}, f"{name}: marking sends book_status ({st[-1:]})")
            check(pg.locator('#bk-grid [data-book="b2"] .bk-st button[aria-pressed="true"]').inner_text() == "Read", f"{name}: the row shows it at once")
            shot("list")
            pg.reload(); pg.wait_for_timeout(700)
            pg.locator('#kinds-grid [data-kind="books"]').click(); pg.wait_for_timeout(400)
            check(pg.locator("#bk-grid .bk-row").count() == 19, f"{name}: List is kept after a reload")
            pg.locator('#bk-mode button:has-text("Covers")').click(); pg.wait_for_timeout(100)

            # The sheet
            pg.locator('#bk-grid [data-book="b1"]').click(); pg.wait_for_timeout(400)
            check(pg.is_visible("#book-sheet"), f"{name}: a cover opens its sheet")
            body = pg.inner_text("#bs-body")
            check("Mentioned in 2 notes" in body and "Lewis Mumford · 1961" in body, f"{name}: sheet says who, when and how many notes")
            check(pg.locator("#bs-body .bs-notes li").nth(1).locator("button").count() == 0, f"{name}: a locked note is not a link")
            check("About" in body and "ancient beginnings" in body and "Why it's in your notes" in body and "July 2024 reading list" in body,
                  f"{name}: the sheet shows what the book is and why it is in the notes")
            check(pg.locator("#bs-body .bs-doubt").count() == 0, f"{name}: no doubt line for a book Hopper is sure of")
            hrefs = pg.eval_on_selector_all("#bs-body .bs-links a", "as => as.map(a => a.href)")
            check(hrefs == ["https://openlibrary.org/works/OL1W", "https://search.worldcat.org/search?q=bn:9780140137170",
                            "https://uk.bookshop.org/search?keywords=9780140137170"], f"{name}: links by key and ISBN ({hrefs})")
            shot("sheet")
            pg.locator('#bs-body .bk-st button:has-text("To read")').click(); pg.wait_for_timeout(200)
            check(sent("book_status")[-1]["status"] is None, f"{name}: tapping the same status clears it")
            check("saved pages" not in pg.inner_text("#bs-body"), f"{name}: a status Keith set says nothing about pages")
            check(pg.locator('#bs-body .bk-st button[aria-pressed="true"]').count() == 0, f"{name}: the sheet shows it cleared")
            pg.locator('#bs-body button:has-text("Not this book")').click(); pg.wait_for_timeout(100)
            pg.fill('#bs-body input[name="title"]', "Beauty: The Value of Values"); pg.fill('#bs-body input[name="author"]', "Frederick Turner")
            pg.locator('#bs-body button:has-text("Save")').click(); pg.wait_for_timeout(300)
            fx = sent("book_fix")
            check(fx and fx[-1] == {"action": "book_fix", "id": "b1", "title": "Beauty: The Value of Values", "author": "Frederick Turner"}, f"{name}: Not this book sends book_fix")
            check("Frederick Turner · 1991" in pg.inner_text("#bs-body"), f"{name}: the sheet shows the corrected book")
            pg.locator('#bs-body button:has-text("Reading list")').first.click(); pg.wait_for_timeout(700)
            check(pg.is_hidden("#book-sheet") and pg.is_visible("#detail"), f"{name}: a note in the sheet opens the note")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
            if pg.is_visible("#detail"):
                pg.go_back(); pg.wait_for_timeout(500)
            n0 = pg.locator("#bk-grid .bk-tile").count()
            pg.locator('#bk-grid [data-book="b3"]').click(); pg.wait_for_timeout(300)
            b3 = pg.inner_text("#bs-body")
            check("isn't sure this is the right book: There may be two books" in b3 and pg.locator("#bs-body .bs-doubt button").count() == 1,
                  f"{name}: an unsure blurb says so and offers Not this book")
            check("About" not in b3 and "two pages from it" in b3, f"{name}: a missing line is left out")
            check("Marked Reading when you saved pages of it" in b3, f"{name}: a book marked Reading by its pages says so (HOP-86)")
            pg.locator('#bs-body button:has-text("Not a book")').click(); pg.wait_for_timeout(300)
            check(pg.locator("#bk-grid .bk-tile").count() == n0 - 1 and pg.is_hidden("#book-sheet"), f"{name}: Not a book takes it off the board")
            pg.locator("#toast .toast-act").click(); pg.wait_for_timeout(300)
            nb = sent("not_book")
            check(nb[-1].get("undo") is True and pg.locator("#bk-grid .bk-tile").count() == n0, f"{name}: Undo puts it back")

            wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
            check(not wide, f"{name}: nothing widens the page")
            check("null" not in pg.inner_text("#books"), f"{name}: no 'null' as text")
            pg.click("#view-exit"); pg.wait_for_timeout(300)
            check(pg.is_hidden("#books") and not pg.evaluate("() => document.getElementById('home').classList.contains('in-books')"), f"{name}: Back to notes leaves the Books view")
            check(not errors, f"{name}: no script errors ({errors[:2]})")
            ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
