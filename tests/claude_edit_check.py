"""Claude's edits in the app (HOP-119): a note Claude edited says so, and the note menu puts the earlier words back.

Runs the real app against a fake API in headless Chrome at phone and desktop size. Checks:
- the note's foot says "Edited by Claude" while Claude's edit is the last one, and "Edited" once Keith's is (on a phone
  the foot has no room for the line, so the menu's offer is what shows it)
- the menu offers Undo Claude's edit only while it can be undone, and never on a locked note
- choosing it asks once, then shows the earlier words and takes the offer away; a refusal is shown in the API's words
Run:  python3 tests/claude_edit_check.py      (EDIT_SHOTS=dir saves screenshots of the note and its menu)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("EDIT_SHOTS")

STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const id = (i) => "00000000-0000-0000-0000-" + String(i).padStart(12, "0");
const PIC = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="teal"/></svg>');
const cardOf = (i) => ({ id: id(i), locked: false, format: "note", created_at: new Date(Date.UTC(2026, 11, 7) - i * 3600e3).toISOString(),
  title: "Note " + i, excerpt: "words ".repeat(5 + (i * 7) % 30), image: i % 3 ? PIC : null, projects: [] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
window.CALLS = []; window.DONE = {};
const T1 = "2026-12-26T10:00:00.123Z", T2 = "2026-12-26T12:00:00.456Z";
const EDIT = { 0: [T1, { at: T1, can_undo: true }], 1: [T2, { at: T1, can_undo: false }], 2: [T1, null], 4: [T1, { at: T1, can_undo: true }] };
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {}, status = 200;
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : Array.from({ length: 6 }, (_, i) => cardOf(i)) };
  else if (b.action === "note") { const i = Number(b.id.slice(-12)), done = window.DONE[i];
    const [edited_at, claude_edit] = EDIT[i] || [null, null];
    r = { note: i === 3 ? { id: b.id, locked: true, title: "Locked", created_at: cardOf(3).created_at }
      : { ...cardOf(i), body: done ? "Unidentified" : "Bonhomme Richard", tags: [], links: [], images: [], edited_at: done ? T2 : edited_at, claude_edit: done ? null : claude_edit }, related: [] }; }
  else if (b.action === "undo_edit") { const i = Number(b.id.slice(-12));
    if (i === 4) { status = 409; r = { error: "The note has been changed since Claude's edit, so undoing it would lose those words." }; } else { window.DONE[i] = true; r = { ok: true }; } }
  return new Response(JSON.stringify(r), { status });
};
"""


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class App(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(App, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
      exe = chrome()
      b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
      for size, wide in [("phone", False), ("desktop", True)]:
        pg = b.new_page(viewport={"width": 1280, "height": 800} if wide else {"width": 390, "height": 844}, has_touch=not wide, is_mobile=not wide)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        nid = lambda i: f"00000000-0000-0000-0000-{i:012d}"
        def open_(i):
            pg.click(f'#feed .card[data-id="{nid(i)}"]'); pg.wait_for_selector("#detail:not([hidden])"); pg.wait_for_timeout(600)
        def shut(): pg.click("#detail-close" if wide else "#d-back"); pg.wait_for_timeout(500)
        more = "#d-more" if wide else "#d-more2"
        meta = lambda: pg.inner_text("#d-meta")
        undos = lambda: pg.evaluate("CALLS.filter((c) => c.action === 'undo_edit').length")
        pg.goto(url); pg.wait_for_selector("#feed .card")
        for i, says, offer, what in [(0, "Edited by Claude", True, "Claude's edit, still as Claude left it"), (1, "Edited 26", False, "a note Keith edited since"),
                                     (2, "Edited 26", False, "a note only Keith edited"), (3, "", False, "a locked note")]:
            open_(i); pg.click(more); pg.wait_for_timeout(200)
            check(says in meta() and (i == 0 or "Claude" not in meta()) and pg.is_visible("#d-undo-claude") == offer, f"{size}: {what} ({meta()!r})")
            if i == 0:
                if wide: check(pg.evaluate("(m => m.scrollWidth <= m.clientWidth)(document.getElementById('d-meta'))"), f"{size}: the line isn't cut short")
                if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"{size}.png"))
            pg.click(more); shut()

        open_(0); pg.click(more); pg.click("#d-undo-claude"); pg.wait_for_timeout(700)
        shown = pg.evaluate("[...document.querySelectorAll('#d-body textarea')].map((t) => t.value)")
        check(undos() == 1 and "Unidentified" in shown and "Claude" not in meta(), f"{size}: undo asks once and shows the earlier words ({shown})")
        pg.click(more); check(pg.is_hidden("#d-undo-claude"), f"{size}: and the offer goes"); pg.click(more); shut()
        open_(4); pg.click(more); pg.click("#d-undo-claude"); pg.wait_for_timeout(500)
        check("would lose those words" in pg.inner_text("#toast"), f"{size}: a refusal is shown in its own words")
        check(not errs, f"{size}: no page errors ({errs})"); pg.close()
      b.close()
    srv.shutdown()
    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
