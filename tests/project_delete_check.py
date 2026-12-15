"""Deleting a project, and the wordmark as the way home (7 Dec 2026, Keith asked for both).

Checks that a project's ⋯ button (on a computer) and its "Delete …" row in the phone's navigation sheet open the delete
sheet, which says the notes stay in Hopper and offers, unticked, to move notes in no other project to the Bin; that
Delete sends delete_project (with bin_notes only when ticked) and returns to the boards; and that the wordmark goes to
every note (15 Dec 2026; the boards until then) from a project and from an open note. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/project_delete_check.py      (DELETE_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("DELETE_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/icon-" + (n % 2 ? 192 : 512) + ".png" });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 712, topics: 3, sections: 3, description: "Multi-decade worldbuilding chronicle.", cover: [PIC(1), PIC(2), PIC(3)] },
  { id: "e", name: "Essays", notes: 272, topics: 2, sections: 0, description: "Essay writing and its research bank.", cover: [PIC(1)] },
  { id: "i", name: "Intruder", notes: 23, topics: 0, sections: 0, description: "Past work, kept as context.", cover: [] },
  { id: "o", name: "English life trails", notes: 1, topics: 3, sections: 0, description: "Walks.", cover: [PIC(1)] },
].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false }));
let SECTIONS = [{ section_id: "s1", name: "2nd Age", notes: 58, cover: ["/icon-192.png", "/icon-512.png"] },
                { section_id: "s2", name: "Tkarum", notes: 44, cover: [] }, { section_id: "s3", name: "Houses", notes: 0, cover: [] }];
const fakeCard = (i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i, excerpt: "Some words for note " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: ["Lurûn"], image: null });
const NOTE = (id) => ({ id, locked: false, title: "Note 1", body: "Words", format: "note", created_at: "2026-11-21T20:00:00Z",
  tags: [{ kind: "project", name: "Lurûn", confidence: "high", confirmed: true }, { kind: "topic", name: "Worldbuilding lore", confidence: "high" }],
  sections: [{ id: "s2", name: "Tkarum", project_id: "l", project: "Lurûn", filed: true, confirmed: false, added_by: "ai", confidence: "high" },
             { id: "s3", name: "Houses", project_id: "l", project: "Lurûn", filed: false, confirmed: null, added_by: null, confidence: null }],
  links: [], images: [], related: [] });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: [PIC(2)] } };
  else if (b.action === "topics") r = b.project_id === "l" ? { sections: true, topics: SECTIONS }
    : { sections: false, topics: b.project_id === "e" ? [{ name: "Theology", notes: 120, cover: ["/icon-192.png"] }, { name: "History", notes: 40, cover: [] }]
      : b.project_id === "o" ? ["Family", "Philosophy", "Politics"].map((name) => ({ name, notes: 1, cover: ["/icon-192.png"] })) : [] };
  else if (b.action === "create_section") { SECTIONS = [...SECTIONS, { section_id: "s9", name: b.name, notes: 0, cover: [] }]; r = { ok: true }; }
  else if (b.action === "rename_section") { SECTIONS = SECTIONS.map((s) => s.section_id === b.section_id ? { ...s, name: b.name } : s); r = { ok: true }; }
  else if (b.action === "delete_section") { SECTIONS = SECTIONS.filter((s) => s.section_id !== b.section_id); r = { ok: true }; }
  else if (b.action === "note") r = { note: NOTE(b.id) };
  else if (b.action === "tag_options") r = { projects: ["Lurûn", "Essays"], topics: ["Theology"] };
  else if (b.action === "tag") r = { ok: true };
  else if (b.action === "delete_project") r = b.preview ? { name: "x", notes: 23, only_here: 5 } : { ok: true, binned: b.bin_notes ? 5 : 0 };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [1, 2, 3, 4].map((i) => fakeCard(i)) };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""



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
    def shot(pg, name):
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"project-delete-{name}.png"))
    box = lambda pg, sel: pg.locator(sel).bounding_box()
    names = "() => [...document.querySelectorAll('#boards-grid .board .b-name')].map((b) => b.textContent.trim())"
    feeds = "() => CALLS.filter((c) => c.action === 'feed' && !c.pinned)"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        calls = lambda a: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{a}')")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="i"]'); pg.wait_for_timeout(600)
        pg.click("#ph-more"); pg.wait_for_timeout(500)
        check(pg.is_visible("#project-sheet") and pg.inner_text("#pd-head") == "Delete Intruder?", "the project's ⋯ opens the delete sheet")
        check("23 notes stay in Hopper" in pg.inner_text("#pd-note") and "other projects" in pg.inner_text("#pd-note"), f"it says the notes stay ({pg.inner_text('#pd-note')!r})")
        check(pg.is_visible("#pd-bin") and not pg.is_checked("#pd-bin") and "5 notes in no other project" in pg.inner_text("#pd-bin-row"),
              "moving notes to the Bin is offered, unticked")
        shot(pg, "desktop-sheet")
        pg.click("#pd-go"); pg.wait_for_timeout(600)
        last = [c for c in calls("delete_project") if not c.get("preview")]
        check(last == [{"action": "delete_project", "project_id": "i", "bin_notes": False}], f"Delete keeps the notes unless ticked ({last})")
        check(pg.is_hidden("#project-sheet") and pg.is_visible("#boards"), "after deleting, Hopper shows the boards")
        pg.click('.board[data-project="i"]'); pg.wait_for_timeout(600)
        pg.click("#ph-more"); pg.wait_for_timeout(500); pg.check("#pd-bin"); pg.click("#pd-go"); pg.wait_for_timeout(600)
        last = [c for c in calls("delete_project") if not c.get("preview")][-1]
        check(last.get("bin_notes") is True, "ticking the Bin sends bin_notes")
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(600)
        pg.click("#top .wm-home"); pg.wait_for_timeout(500)
        check(pg.is_hidden("#boards") and pg.is_visible("#notes-head") and pg.is_hidden("#project-head"), "the wordmark goes to every note from a project (15 Dec 2026)")
        to_boards(pg); pg.click("#top .wm-home"); pg.wait_for_timeout(500)
        check(pg.is_hidden("#boards") and pg.is_visible("#notes-head"), "the wordmark goes to every note from the boards")
        pg.fill("#q", "dragons"); pg.press("#q", "Enter"); pg.wait_for_timeout(600)
        pg.click("#top .wm-home"); pg.wait_for_timeout(600)
        check(pg.is_hidden("#boards") and pg.is_visible("#notes-head") and pg.input_value("#q") == "", "the wordmark goes to every note from a search, and clears it")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        ph.tap('.board[data-project="e"]'); ph.wait_for_timeout(700)
        ph.tap("#lb-open"); ph.wait_for_timeout(500)
        row = ph.locator("#ns-list .ns-row:has-text('Delete Essays')")
        check(row.count() == 1, "phone: the navigation sheet offers Delete Essays… inside the project")
        row.tap(); ph.wait_for_timeout(600)
        check(ph.is_visible("#project-sheet"), "phone: it opens the delete sheet")
        shot(ph, "phone-sheet")
        ph.tap("#project-sheet [data-close]:has-text('Cancel')"); ph.wait_for_timeout(400)
        ph.evaluate("window.scrollTo(0, 0)"); ph.wait_for_timeout(300)
        ph.tap(".wm-phone"); ph.wait_for_timeout(600)
        check(ph.is_hidden("#boards") and ph.is_visible("#notes-head"), "phone: the wordmark goes to every note")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
