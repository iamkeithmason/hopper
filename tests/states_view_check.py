"""Page states in the note view (HOP-70): menus Claude opened and later steps of a flow, shown under their page.

Runs the real app against a fake API in headless Chrome at phone size and at 1280 wide. Checks:
- a note with only states shows them in order with their captions, keeps its link's picture on top, and promises no page read
- a fully captured page shows its states between its first screens and the whole page
- a phone state sits narrower than a desktop one, and nothing runs off the side
Run:  python3 tests/states_view_check.py      (STATES_SHOTS=dir saves screenshots; STATES_PICS=a.jpg,b.jpg uses those as the states)
"""
import base64, functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("STATES_SHOTS")
PICS = [f"data:image/jpeg;base64,{base64.b64encode(open(p, 'rb').read()).decode()}" for p in os.environ.get("STATES_PICS", "").split(",") if p]

STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const id = (i) => "00000000-0000-0000-0000-" + String(i).padStart(12, "0");
const pic = (w, h, c) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${c}"/></svg>`);
const PICS = __PICS__;
const cardOf = (i) => ({ id: id(i), locked: false, format: "bookmark", created_at: new Date(Date.UTC(2026, 11, 7) - i * 3600e3).toISOString(),
  title: i ? "Captured in full" : "Airbnb search", excerpt: "Where, When and Who", image: null, projects: [] });
const PAGE = { url: "https://example.com/", page_title: "Example stays", fetch_status: "ok", thumbnail_url: pic(600, 300, "teal") };
const shot = (n, role, w, h, caption, c) => ({ id: "s" + n, url: role === "state" && PICS[n - 1] || pic(w, h, c), width: w, height: h, role, page: PAGE.url, caption });
const STATES = [shot(1, "state", 1440, 900, 'Where panel open. At 1440 x 900, after Hopper clicked "Where"', "salmon"),
  shot(2, "state", 1440, 900, 'When panel open. At 1440 x 900, after Hopper clicked "When"', "khaki"),
  shot(3, "state", 780, 1688, 'Where panel open. On a phone, after Hopper clicked "Where"', "plum")];
const FULL = [shot(8, "first-screen-1440", 1440, 900, "", "teal"), shot(9, "full-page", 1440, 4000, "", "navy")];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [cardOf(0), cardOf(1)] };
  else if (b.action === "note") { const i = Number(b.id.slice(-12));
    r = { note: { ...cardOf(i), body: null, tags: [], links: [PAGE], images: i ? [...FULL, ...STATES] : STATES }, related: [] }; }
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True, ignore=shutil.ignore_patterns("node_modules"))
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB.replace("__PICS__", json.dumps(PICS)), js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class App(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(App, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg, got=""):
        print(("PASS " if ok else "FAIL ") + msg + ("" if ok else f": {got}"))
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for name, w, h in [("phone", 390, 844), ("desktop", 1280, 900)]:
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            for i, what in [(0, "states only"), (1, "full capture")]:
                pg.goto(url); pg.wait_for_selector("#feed .card")
                pg.click(f'#feed .card[data-id="00000000-0000-0000-0000-{i:012d}"]')
                pg.wait_for_selector("#detail:not([hidden]) .captured-page"); pg.wait_for_timeout(700)
                caps = pg.eval_on_selector_all(".captured-page figcaption", "l => l.map((x) => x.textContent)")
                check([c.split(".")[0] for c in caps] == ["Where panel open", "When panel open", "Where panel open"], f"{name}, {what}: the states in order", caps)
                widths = pg.eval_on_selector_all(".captured-page .pg-motion img", "l => l.map((x) => x.getBoundingClientRect().width)")
                check(widths[2] < widths[0] * 0.6, f"{name}, {what}: a phone state is narrower", widths)
                check(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{name}, {what}: nothing runs off the side")
                words = pg.inner_text("#detail")
                if i == 0:
                    check(pg.locator("#detail .d-images.lead img").count() == 1, f"{name}: the link's picture still leads")
                    check("Page read on its way" not in words, f"{name}: no page read promised")
                else:
                    order = pg.eval_on_selector(".captured-page", "s => [...s.children].map((x) => x.className.split(' ')[0]).filter((c) => /thumbs|motion|whole/.test(c))")
                    check(order == ["pg-thumbs", "pg-motion", "pg-motion", "pg-motion", "pg-whole"], f"{name}: states sit before the whole page", order)
                check("null" not in words and not errs, f"{name}, {what}: no stray null and no errors", errs)
                if SHOTS and i == 0:
                    pg.locator(".captured-page").scroll_into_view_if_needed()
                    pg.eval_on_selector(".captured-page", "s => s.scrollIntoView()"); pg.wait_for_timeout(300)
                    pg.screenshot(path=os.path.join(SHOTS, f"states-{name}.png"))
            pg.close()
        b.close()
    print(f"{len(failures)} failed" if failures else "all passed")
    sys.exit(1 if failures else 0)


main()
