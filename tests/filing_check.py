"""Filing faster (9 Dec 2026, Keith: adding notes to projects should be quicker, and notes took ~2 s to open).

Checks that a note starts loading when the button goes down on its card and the open reuses that load; that the tag
picker offers Create project for a name no project has (not for an existing one in another case), which opens New
project with the name filled in, makes it, files the note in it and stays on the note; and that clicking outside the
picker or pressing Escape closes it. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/filing_check.py      (FILE_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("FILE_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
let PROJECTS = [{ id: "p", name: "Portfolio and job search", notes: 4, suggested: 0, topics: 0, sections: 0, cover: [] }]
  .map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false, description: "" }));
const NOTES = Array.from({ length: 4 }, (_, i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i,
  excerpt: "Words " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: [], image: null }));
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 4, cover: [] }, boards: [] };
  else if (b.action === "topics") r = { sections: false, topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : NOTES };
  else if (b.action === "tag_options") r = { projects: PROJECTS.map((p) => p.name), topics: ["Software"] };
  else if (b.action === "create_project") { const p = { id: "c", name: b.name, notes: 0, suggested: 0, topics: 0, sections: 0, cover: [], last_activity: "2026-12-09", pinned: false, description: b.description };
    PROJECTS = [...PROJECTS, p]; r = { project: p, suggestions: [], suggested: 0 }; }
  else if (b.action === "tag") r = { ok: true };
  else if (b.action === "note") { await new Promise((res) => setTimeout(res, 400));
    r = { note: { id: b.id, title: "A note", body: "", format: "note", created_at: "2026-12-08T12:00:00Z", tags: [], sections: [], links: [], images: [] }, related: [] }; }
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
    def shot(pg, name):
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"file-{name}.png"))
    notes = lambda pg: pg.evaluate("() => CALLS.filter((c) => c.action === 'note').length")
    last = lambda pg, action: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{action}').at(-1)")

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        pg.click("#pills button:has-text('Notes'), .seg button:has-text('Notes')") if pg.locator("#feed .card").count() == 0 else None
        pg.wait_for_timeout(600)
        # The note starts loading when the button goes down, and the click reuses that load.
        card = pg.locator("#feed .card:has-text('Note 1')").first
        box = card.bounding_box(); pg.mouse.move(box["x"] + 20, box["y"] + 20)
        pg.mouse.down(); pg.wait_for_timeout(300)
        check(notes(pg) == 1, "pressing on a card starts loading its note")
        pg.mouse.up(); pg.wait_for_timeout(900)
        check(notes(pg) == 1 and pg.is_visible("#detail") and "A note" in pg.input_value("#d-body textarea.title"), "the open uses that load, not a second one")
        # Picker: a name no project has offers to make it, with the note in it.
        pg.click("#d-chips .chip.edit"); pg.wait_for_timeout(200)
        pg.click("#d-chips .chip.add"); pg.wait_for_timeout(500)
        pg.fill("#tag-filter", "portfolio AND job search"); pg.wait_for_timeout(200)
        check(pg.locator("#tag-list button.create").count() == 0, "an existing project's name (any case) offers no create")
        pg.fill("#tag-filter", "Cheesecake Factory"); pg.wait_for_timeout(200)
        c = pg.locator("#tag-list button.create")
        check(c.count() == 1 and "Create project “Cheesecake Factory”" in c.inner_text(), "a new name offers Create project")
        shot(pg, "picker-create")
        c.click(); pg.wait_for_timeout(300)
        check(pg.is_hidden("#tag-sheet") and pg.is_visible("#new-project") and pg.input_value("#np-name") == "Cheesecake Factory", "it opens New project with the name filled in")
        pg.fill("#np-desc", "Menus and interiors"); pg.click("#np-go"); pg.wait_for_timeout(700)
        cp = last(pg, "create_project"); t = last(pg, "tag")
        check(cp and cp["name"] == "Cheesecake Factory" and cp["description"] == "Menus and interiors", f"the project is made ({cp})")
        check(t == {"action": "tag", "id": "00000001-0000-0000-0000-000000000000", "kind": "project", "name": "Cheesecake Factory", "op": "add"}, f"and the note goes in it ({t})")
        check(pg.is_visible("#detail") and "Cheesecake Factory" in pg.inner_text("#d-chips"), "Keith stays on the note, which shows the project")
        check("with this note in it" in pg.inner_text("#toast"), "a toast says so")
        # Clicking outside the picker, or Escape, closes it.
        pg.click("#d-chips .chip.add"); pg.wait_for_timeout(500)
        check(pg.locator("#tag-list button:has-text('Cheesecake Factory')").count() == 0, "the picker knows the new project (and that the note is in it)")
        pg.mouse.click(20, 20); pg.wait_for_timeout(400)
        check(pg.is_hidden("#tag-sheet"), "clicking outside the picker closes it")
        pg.click("#d-chips .chip.add"); pg.wait_for_timeout(400)
        pg.click("#tag-list"); pg.wait_for_timeout(200)
        check(pg.is_visible("#tag-sheet"), "a click inside the picker leaves it open")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
        check(pg.is_hidden("#tag-sheet"), "Escape closes it")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        check(not errors, f"no script errors ({errors[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
