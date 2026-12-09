"""Book lists (9 Dec 2026): an open note that lists books shows "Books on this list (n)" after Keith's own words: a
shelf of covers (Open Library's picture, or a Hopper cloth cover when there is none or it fails to load), each with its
title, author and year, a line in italics when the book is Hopper's guess, and links to Open Library, a library
(WorldCat) and a bookshop (Bookshop.org UK), by ISBN when there is one. An entry naming only an author says so and its
links search. A note with no book list shows no shelf. Nothing widens the page on a phone, and no "null" shows as text.

Runs the real app against a fake API in headless Chrome, like book_check.py.
Run:  python3 tests/book_list_check.py   (needs: pip install playwright, and Chrome or Chromium)
      LIST_SHOTS=dir saves screenshots of the shelf at phone and desktop width.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("LIST_SHOTS")
COVER = "data:image/svg+xml;utf8," + "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='270'><rect width='180' height='270' fill='%232f4a3a'/></svg>"

BOOKS = [
    {"title": "The City in History", "author": "Lewis Mumford", "year": "1961", "as_written": "The City in History, Lewis Mumford",
     "confidence": "high", "note": None, "openlibrary_key": "/works/OL1879188W", "isbn": "9780140137170", "cover": COVER},
    {"title": "The Great Good Place", "author": "Ray Oldenburg", "year": "1989", "as_written": "The Great Good Places, Ray Oldenburg",
     "confidence": "medium", "note": "The note says 'Places'; the book is singular.", "openlibrary_key": "/works/OL2231781W",
     "isbn": None, "cover": "https://127.0.0.1:1/missing.jpg"},
    {"title": None, "author": "Cixin Liu", "year": None, "as_written": "Colin liu", "confidence": "low",
     "note": "The note says 'Colin liu'; most likely Cixin Liu.", "openlibrary_key": None, "isbn": None, "cover": None},
    {"title": "Bourgeois Utopias", "author": "Robert Fishman", "year": None, "as_written": "Bourgeois Utopias",
     "confidence": "high", "note": None, "openlibrary_key": None, "isbn": None, "cover": None},
]
LIST = {"id": "21111111-1111-4111-8111-111111111111", "locked": False, "title": None, "display_title": "Reading list",
        "body": "1. The City in History, Lewis Mumford\n2. The Great Good Places, Ray Oldenburg\n3. Colin liu\n4. Bourgeois Utopias",
        "format": "list", "created_at": "2024-07-30T17:00:00Z", "tags": [], "links": [], "images": [], "book": None,
        "book_list": BOOKS}
PLAIN = {**LIST, "id": "31111111-1111-4111-8111-111111111111", "body": "Just a note.", "format": "note", "book_list": None}
BY_ID = {n["id"]: n for n in (LIST, PLAIN)}

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const NOTES = %s;
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "note") r = { note: NOTES[b.id], related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
""" % json.dumps(BY_ID)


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
            pg.goto(url); pg.wait_for_timeout(600)

            def open_note(n):
                pg.evaluate(f"() => {{ history.pushState({{}}, '', '/n/{n['id']}'); dispatchEvent(new PopStateEvent('popstate')); }}")
                pg.wait_for_timeout(700)

            open_note(LIST)
            sec = "#d-body section.book-list"
            check(pg.is_visible(sec), f"{name}: a list note shows its shelf")
            txt = pg.inner_text(sec)
            check("books on this list (4)" in txt.lower(), f"{name}: the shelf says how many books")
            items = pg.locator(f"{sec} .bl-book")
            check(items.count() == 4, f"{name}: one item per book")
            check("Lewis Mumford · 1961" in items.nth(0).inner_text(), f"{name}: author and year")
            check(items.nth(0).locator(".bl-cover img").count() == 1, f"{name}: Open Library's cover when there is one")
            check(items.nth(1).locator(".bl-cover .cover").count() == 1, f"{name}: a cloth cover when the picture fails")
            check(items.nth(3).locator(".bl-cover .cover").count() == 1, f"{name}: a cloth cover when there is no picture")
            check("singular" in items.nth(1).locator(".bl-guess").inner_text(), f"{name}: a guess says what changed")
            check(items.nth(0).locator(".bl-guess").count() == 0, f"{name}: a sure book carries no guess line")
            check("Cixin Liu (no title given)" in items.nth(2).inner_text(), f"{name}: an author-only entry says so")
            links = items.nth(0).locator(".bl-links a")
            hrefs = [links.nth(i).get_attribute("href") for i in range(links.count())]
            check(hrefs == ["https://openlibrary.org/works/OL1879188W", "https://search.worldcat.org/search?q=bn:9780140137170",
                            "https://uk.bookshop.org/search?keywords=9780140137170"], f"{name}: links by Open Library key and ISBN ({hrefs})")
            h2 = items.nth(2).locator(".bl-links a").first.get_attribute("href")
            check(h2 == "https://openlibrary.org/search?q=Cixin%20Liu", f"{name}: an author-only entry searches ({h2})")
            check("Not found on Open Library" in items.nth(3).inner_text(), f"{name}: a book Open Library doesn't know says so")
            check(all(links.nth(i).get_attribute("target") == "_blank" for i in range(links.count())), f"{name}: links open outside Hopper")
            wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
            check(not wide, f"{name}: nothing widens the page")
            check("null" not in pg.inner_text("#d-body"), f"{name}: no 'null' as text")
            if SHOTS:
                os.makedirs(SHOTS, exist_ok=True)
                pg.locator(sec).screenshot(path=os.path.join(SHOTS, f"book-list-{name}.png"))

            open_note(PLAIN)
            check(pg.locator("#d-body section.book-list").count() == 0, f"{name}: a note without a list shows no shelf")
            check(not errors, f"{name}: no script errors ({errors[:2]})")
            ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
