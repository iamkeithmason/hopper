"""New project from the app (HOP-84): "＋ New project" heads the boards home, "+ New project" ends the pill row and sits in the phone's navigation sheet.

The sheet asks for a name and a one-line description (both required), creates the project and opens it straight away.
Since 9 Dec 2026 the notes Hopper thinks belong wait on the project's Suggested list as picture cards (Keith: a list of
titles to tick can't be judged), so a new project with suggestions opens on that list and files nothing itself.
Runs the real app against a fake API in headless Chrome, like pin_check.py.
Run:  python3 tests/new_project_check.py   (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pin_check import chrome

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PROJECTS = [{ id: "a", name: "Alpha", notes: 3, last_activity: "2026-11-25", pinned: false }];
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS };
  else if (b.action === "create_project") {
    if (PROJECTS.some((p) => p.name.toLowerCase() === b.name.toLowerCase())) return new Response(JSON.stringify({ error: "There's already a project called " + b.name + "." }), { status: 409 });
    const p = { id: "n", name: b.name, description: b.description };
    const suggested = b.name === "Empty" ? 0 : 2;
    PROJECTS.push({ id: "n" + PROJECTS.length, name: b.name, notes: 0, suggested, last_activity: null, pinned: false });
    p.id = "n" + (PROJECTS.length - 1);
    r = { project: p, suggestions: [], suggested };
  }
  else if (b.action === "tag") r = { ok: true };
  else if (b.action === "feed") r = b.suggested ? { notes: [{ id: "s1", title: "Kiln notes", excerpt: "Firing", format: "note", created_at: "2026-11-25T10:00:00Z", projects: [],
      suggest_project: { project_id: b.project_id, name: "Pottery", near: null } }], suggested: 2 } : { notes: [] };
  else if (b.action === "topics") r = { topics: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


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
    calls = lambda pg, action: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{action}')")

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        # + asks for a note or a project on a computer too (8 Dec 2026); the head row's ＋ New project has gone.
        check(pg.is_hidden("#boards-new"), "no ＋ New project button in the boards' head row")
        pg.click("#new-btn"); pg.wait_for_timeout(300)
        check(pg.is_visible("#nm-note") and pg.is_visible("#nm-project"), "+ asks: a note or a project")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(250)
        check(pg.is_hidden("#new-menu"), "Escape closes the + menu")
        pg.click("#new-btn"); pg.wait_for_timeout(300); pg.click("#nm-project"); pg.wait_for_timeout(200)
        check(pg.is_visible("#new-project"), "the new-project sheet opens")
        pg.fill("#np-name", "Pottery"); pg.click("#np-go"); pg.wait_for_timeout(200)
        check(not calls(pg, "create_project"), "no description, no project: the description is required")
        pg.fill("#np-desc", "Glazes, kilns and forms I want to try"); pg.click("#np-go"); pg.wait_for_timeout(400)
        made = calls(pg, "create_project")
        check(len(made) == 1 and made[0]["description"].startswith("Glazes"), "Create sends the name and description")
        pg.wait_for_timeout(500)
        check(not pg.is_visible("#new-project"), "the sheet closes straight after Create: no list of titles to tick")
        check(not calls(pg, "tag"), "nothing is filed by creating a project")
        check(pg.evaluate("() => document.querySelector('#pills button.on')?.textContent.trim()") == "Pottery", "the new project opens")
        feeds = [c for c in calls(pg, "feed") if not c.get("pinned")]
        check(feeds and feeds[-1].get("suggested") is True, "it opens on its Suggested list")
        check(pg.locator("#feed .c-sug").count() == 1 and "Suggested · 2" in pg.inner_text("#sort-head"), "suggestions show as cards with Add and ✕")
        check("Hopper suggests 2 notes" in (pg.text_content("#toast") or ""), f"a toast says how many wait ({pg.text_content('#toast')!r})")
        pills = pg.evaluate("() => [...document.querySelectorAll('#pills > button')].map((b) => b.textContent.trim())")
        check(pills[-1] == "+ New project", f"+ New project ends the pill row of projects; only the Free / Stacked switch follows it ({pills})")

        pg.click("#pills button:has-text('New project')"); pg.wait_for_timeout(200)
        pg.fill("#np-name", "alpha"); pg.fill("#np-desc", "x"); pg.click("#np-go"); pg.wait_for_timeout(400)
        check("already a project" in (pg.text_content("#toast") or ""), "a clashing name says so")
        check(pg.is_visible("#np-fields") and pg.is_visible("#new-project"), "and the form stays for another name")
        pg.fill("#np-name", "Empty"); pg.click("#np-go"); pg.wait_for_timeout(400)
        check(not pg.is_visible("#new-project") and "No existing notes" in (pg.text_content("#toast") or ""), "no suggestions: the sheet closes and says so")

        ph = b.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        ph.on("pageerror", lambda e: errors.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800)
        ph.click("#lb-open"); ph.wait_for_timeout(300)
        rows = ph.evaluate("() => [...document.querySelectorAll('#ns-list .ns-row')].map((b) => b.textContent.trim())")
        check("New project" in rows, f"the phone's navigation sheet has a New project row ({rows})")
        ph.click("#ns-list .ns-row:has-text('New project')"); ph.wait_for_timeout(300)
        check(ph.is_visible("#new-project"), "it opens the new-project sheet")
        ph.click("#new-project [data-close]"); ph.wait_for_timeout(300)
        ph.tap("#lb-new"); ph.wait_for_timeout(300)
        ph.tap("#nw-project"); ph.wait_for_timeout(300)
        check(ph.is_visible("#new-project") and ph.is_hidden("#new-sheet"), "+ then Project opens the new-project sheet too (7 Dec 2026)")
        check(not errors, f"no script errors ({errors[:2]})")
        b.close()
    srv.shutdown(); shutil.rmtree(tmp)
    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
