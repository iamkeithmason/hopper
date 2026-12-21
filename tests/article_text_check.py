"""Article text check (HOP-113): a note whose link kept a whole article shows its opening with "Read the whole text",
which opens every paragraph in place, and "Show less" folds it again; a short page text shows whole with no button.
HOP-49: an article's own pictures load only when the whole text is opened, each after its paragraph.
Runs the real app against a fake API in headless Chrome, like video_summary_check.py.
Run:  python3 tests/article_text_check.py      (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARAS = [f"Paragraph {i} of the article talks about letterforms, spacing and the rhythm of a page set by hand. " * 3 for i in range(1, 6)]
ARTICLE = "\n\n".join(PARAS)
def note(i, text):
    return {"id": f"{i}2222222-2222-2222-2222-222222222222", "locked": False, "title": "An essay on type", "body": None,
            "format": "bookmark", "created_at": "2026-12-19T10:00:00Z", "tags": [], "images": [],
            "links": [{"url": "https://example.com/essay", "page_title": "An essay on type", "page_text": text}]}
LONG, SHORT = note(1, ARTICLE), note(2, "A short description of the essay.")
PICS = note(3, ARTICLE)
PICS["inline_images"] = [{"id": "a", "url": "/pic/top.svg", "width": 600, "height": 300, "alt": "Top", "after": -1},
                         {"id": "b", "url": "/pic/two.svg", "width": 600, "height": 400, "alt": "Two", "after": 1},
                         {"id": "c", "url": "/pic/end.svg", "width": 600, "height": 200, "alt": None, "after": 99}]
NOTES = {n["id"]: n for n in (LONG, SHORT, PICS)}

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
    js = open(os.path.join(tmp, "app.js")).read()
    stub = f"const NOTES = {json.dumps(NOTES)};\n" + STUB
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: stub, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            if not self.path.startswith("/pic/"):
                return super().do_GET()
            body = b"<svg xmlns='http://www.w3.org/2000/svg' width='600' height='300'><rect width='100%' height='100%' fill='#567'/></svg>"
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body)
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
            pg = b.new_page(viewport={"width": w, "height": h})
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script(f"history.replaceState(null, '', '/n/{LONG['id']}')")
            pg.goto(url); pg.wait_for_timeout(900)
            check(pg.is_visible("#detail"), f"{w}: the long note opens")
            desc = pg.locator(".from-page .p-desc")
            more = pg.locator(".from-page .p-act", has_text="Read the whole text")
            check(desc.count() == 1 and len(desc.inner_text()) <= 601 and desc.inner_text().endswith("…"), f"{w}: the opening shows, cut with …")
            words = len(ARTICLE.split())
            check(more.count() == 1 and f"{words:,} words" in more.inner_text(), f"{w}: the button says the article's length")
            more.click()
            check(desc.count() == len(PARAS), f"{w}: every paragraph shows ({desc.count()})")
            check("null" not in pg.locator(".from-page").inner_text(), f"{w}: no stray 'null' text")
            check(pg.evaluate(wide) <= 0, f"{w}: the page doesn't widen ({pg.evaluate(wide)}px)")
            pg.locator(".from-page .p-act", has_text="Show less").click()
            check(desc.count() == 1 and more.count() == 1, f"{w}: Show less folds it again")
            check(not errors, f"{w}: no page errors {errors[:1]}")
            pg.close()

            pg = b.new_page(viewport={"width": w, "height": h})
            pg.add_init_script(f"history.replaceState(null, '', '/n/{SHORT['id']}')")
            pg.goto(url); pg.wait_for_timeout(900)
            check(pg.locator(".from-page .p-desc").inner_text() == "A short description of the essay.", f"{w}: a short text shows whole")
            check(pg.locator(".from-page .p-act", has_text="Read the whole text").count() == 0, f"{w}: no button on a short text")
            pg.close()

            # HOP-49: pictures in the article, fetched only once the whole text is opened.
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if os.environ.get("SHOTS") else 1)
            asked = []; pg.on("request", lambda r: asked.append(r.url) if "/pic/" in r.url else None)
            pg.add_init_script(f"history.replaceState(null, '', '/n/{PICS['id']}')")
            pg.goto(url); pg.wait_for_timeout(900)
            more = pg.locator(".from-page .p-act", has_text="Read the whole text")
            check(more.count() == 1 and "3 pictures" in more.inner_text(), f"{w}: the button counts the pictures ({more.inner_text() if more.count() else ''})")
            check(not asked and pg.locator(".from-page .p-fig").count() == 0, f"{w}: no picture loads before the text is opened ({len(asked)})")
            more.click(); pg.wait_for_timeout(400)
            order = pg.evaluate("""[...document.querySelectorAll('.from-page .p-desc, .from-page .p-fig img')].map((e) => e.tagName === 'IMG' ? 'img:' + e.getAttribute('src').split('/').pop() : 'p')""")
            want = ["img:top.svg", "p", "p", "img:two.svg", "p", "p", "p", "img:end.svg"]
            check(order == want, f"{w}: pictures sit after their paragraphs ({order})")
            check(len(set(asked)) == 3, f"{w}: the three pictures load once opened ({len(set(asked))})")
            check(pg.evaluate(wide) <= 0, f"{w}: the page doesn't widen with pictures")
            if os.environ.get("SHOTS"):
                pg.locator(".from-page .p-fig").nth(1).scroll_into_view_if_needed(); pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(os.environ["SHOTS"], f"inline-{w}.png"))
            pg.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
