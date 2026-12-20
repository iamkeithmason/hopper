"""Note rise check (20 Dec 2026): on a phone, scrolling down into a note lifts its card to the top of the screen.

Keith's ask: an open note sits a little below the top, with a strip of the feed showing above it. Scrolling down used to
scroll only inside the card, so the strip stayed. Now the card rises to fill the screen as soon as he scrolls down,
and settles back when he scrolls to the very top again, ready to pull away. A note with too little to scroll stays put.
On a computer nothing changes.

Runs the real app against a fake API in headless Chrome, like checklist_check.py.
Run:  python3 tests/note_rise_check.py         (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LONG, SHORT = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const base = { tags: [], images: [], links: [], created_at: "2026-12-20T10:00:00Z", locked: false, format: "note" };
window.NOTES = {
  "%s": { ...base, id: "%s", title: "Working notes", body: "A thought that runs on and on. ".repeat(160) },
  "%s": { ...base, id: "%s", title: "Short", body: "Two lines." },
};
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "note") r = { note: JSON.parse(JSON.stringify(window.NOTES[b.id])), related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
""" % (LONG, LONG, SHORT, SHORT)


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

    def open_note(pg, nid):
        pg.evaluate(f"() => {{ history.pushState({{}}, '', '/n/{nid}'); dispatchEvent(new PopStateEvent('popstate')); }}")
        pg.wait_for_timeout(1000)
    top = "() => Math.round(document.getElementById('d-sheet').getBoundingClientRect().top)"
    def scroll(pg, y):
        pg.evaluate(f"() => document.getElementById('d-body').scrollTop = {y}"); pg.wait_for_timeout(700)

    shots = os.environ.get("SHOTS")
    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 390, "height": 844})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(900)

        open_note(pg, LONG)
        start = pg.evaluate(top)
        check(start > 20, f"phone: an open note starts below the top of the screen ({start}px)")
        if shots: pg.screenshot(path=os.path.join(shots, "rise-1-open.png"))
        scroll(pg, 120)
        check(pg.evaluate(top) == 0, f"phone: scrolling down lifts the card to the top ({pg.evaluate(top)}px)")
        check(pg.evaluate("() => document.getElementById('d-body').scrollTop") > 0, "phone: and the note is still scrolled down")
        if shots: pg.screenshot(path=os.path.join(shots, "rise-2-scrolled.png"))
        scroll(pg, 600)
        check(pg.evaluate(top) == 0, "phone: it stays up while scrolling further")
        scroll(pg, 0)
        check(abs(pg.evaluate(top) - start) <= 1, f"phone: back at the very top it settles down again ({pg.evaluate(top)}px)")

        scroll(pg, 200)
        pg.evaluate("() => document.getElementById('detail-close').click()"); pg.wait_for_timeout(900)
        open_note(pg, SHORT)
        check(abs(pg.evaluate(top) - start) <= 1, "phone: the next note opens below the top again, not risen")
        scroll(pg, 40)
        check(abs(pg.evaluate(top) - start) <= 1, "phone: a note with little to scroll stays put")
        check(not errors, f"phone: no page errors {errors[:2]}")
        pg.close()

        pg = b.new_page(viewport={"width": 1440, "height": 900})
        pg.goto(url); pg.wait_for_timeout(900)
        open_note(pg, LONG)
        before = pg.evaluate(top); scroll(pg, 300)
        check(pg.evaluate(top) == before, "computer: the centred note doesn't move")
        b.close()
    srv.shutdown()
    print("ok" if not failures else f"{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
