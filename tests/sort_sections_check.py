"""Sorting notes into sections (7 Dec 2026, Keith chose "Build it as shown" from the mock-up).

Inside a project with sections, with no section picked, the feed shows all its notes (15 Dec 2026; the Unsorted inbox
until then) under the section cards, with an All | Unsorted switch. Checks that the inbox asks for unsorted notes and shows their count in an Unsorted | All switch, that a guess chip files a note
in one tap (the card leaves, the section counts it, Undo takes it out again), that dragging a note onto a section card
files it there (and doesn't open the note), that All shows every note without chips, that an empty inbox says All
sorted, that a project without sections and a picked section show no switch, and on a phone that holding a note opens
the section row into a grid of every section. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/sort_sections_check.py      (SORT_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("SORT_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 20, topics: 8, sections: 8, description: "Worldbuilding.", cover: [] },
  { id: "e", name: "Essays", notes: 5, topics: 2, sections: 0, description: "Essays.", cover: [] },
].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false }));
const SEC = ["2nd Age", "Arehalrim", "Gwedaurghen", "Tkarum", "Houses", "Sarath", "Maps", "Undead"].map((name, i) => ({ section_id: "s" + i, name }));
const NOTES = Array.from({ length: 10 }, (_, i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i,
  excerpt: "Words " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: ["Lurûn"], image: null,
  section: i < 4 ? null : i % 8, guess: i < 3 ? i + 3 : null }));
const count = (i) => 10 + NOTES.filter((n) => n.section === i).length;
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 25, cover: [] }, boards: [] };
  else if (b.action === "topics") r = b.project_id === "l" ? { sections: true, topics: SEC.map((s, i) => ({ ...s, notes: count(i), cover: [] })) }
    : { sections: false, topics: [{ name: "Theology", notes: 2, cover: [] }, { name: "History", notes: 1, cover: [] }] };
  else if (b.action === "feed") {
    let list = b.project_id === "l" ? NOTES : b.project_id === "e" ? NOTES.slice(0, 2) : [];
    if (b.pinned || b.before) list = [];
    else if (b.unsorted) list = list.filter((n) => n.section == null);
    else if (b.topic) list = list.filter((n) => n.section != null && SEC[n.section].name === b.topic);
    r = { notes: list.map(({ section, guess, ...n }) => ({ ...n, ...(b.unsorted ? { suggest: guess == null ? null : SEC[guess] } : {}) })) };
    if (b.unsorted) r.unsorted = NOTES.filter((n) => n.section == null).length;
  } else if (b.action === "tag" && b.kind === "section") {
    const n = NOTES.find((x) => x.id === b.id); n.section = b.op === "add" ? +b.section_id.slice(1) : null; r = { ok: true };
  } else if (b.action === "note") r = { note: { id: b.id, title: "Note", body: "", format: "note", created_at: "2026-11-21T20:00:00Z", tags: [], sections: [], links: [], images: [], related: [] } };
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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"sort-{name}.png"))
    feeds = "() => CALLS.filter((c) => c.action === 'feed' && !c.pinned)"
    tags = "() => CALLS.filter((c) => c.action === 'tag')"

    def drag(pg, card, target):
        c = pg.locator(card).bounding_box()
        x, y = c["x"] + c["width"] / 2, c["y"] + min(c["height"] / 2, 30)
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 15, y + 15, steps=3); pg.wait_for_timeout(100)
        t = pg.locator(target).bounding_box()
        pg.mouse.move(t["x"] + 20, t["y"] + 20, steps=8); pg.wait_for_timeout(80)
        over = pg.locator(".tcard.drop").count()
        pg.mouse.up(); pg.wait_for_timeout(500)
        return over

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(800)
        # 15 Dec 2026 (Keith): a project opens on all its notes, sorted or not; the inbox is a tap on Unsorted.
        segs = pg.eval_on_selector_all("#sort-head .seg button", "(b) => b.map((x) => [x.textContent, x.getAttribute('aria-pressed')])")
        check(not pg.evaluate(feeds)[-1].get("unsorted") and pg.locator("#feed .c-guess").count() == 0 and segs[:2] == [["All · 20", "true"], ["Unsorted", "false"]],
              f"a sectioned project opens on All, before Unsorted ({segs})")
        pg.click("#sort-head .seg button:has-text('Unsorted')"); pg.wait_for_timeout(800)
        check(pg.evaluate(feeds)[-1].get("unsorted") is True and pg.evaluate(feeds)[-1].get("stacked") is False, "a sectioned project's feed asks for the unsorted inbox, never stacked")
        check(pg.is_visible("#sort-head") and "Unsorted · 4" in pg.inner_text("#sort-head"), f"the switch counts the inbox ({pg.inner_text('#sort-head')!r})")
        check(pg.locator("#feed .card").count() == 4, "the inbox holds the unsorted notes")
        check(pg.locator("#feed .c-guess").count() == 3 and "→Houses?" in pg.inner_text("#feed .card:has-text('Note 1')").replace(" ", "").replace("\n", ""),
              "notes with a guess show it as a chip; one without shows none")
        shot(pg, "desktop-inbox")
        houses = lambda: pg.inner_text("#topic-cards .tcard:has-text('Houses') .t-meta")
        was = houses()
        pg.click("#feed .card:has-text('Note 1') .c-guess"); pg.wait_for_timeout(500)
        check(pg.evaluate(tags)[-1] == {"action": "tag", "id": "00000001-0000-0000-0000-000000000000", "kind": "section", "section_id": "s4", "op": "add"},
              f"a guess chip files the note in that section ({pg.evaluate(tags)[-1:]})")
        check(pg.is_hidden("#detail") or not pg.evaluate("state?.note"), "tapping the chip doesn't open the note")
        check(pg.locator("#feed .card").count() == 3 and "Unsorted · 3" in pg.inner_text("#sort-head"), "the card leaves the inbox and the count drops")
        check(was == "11 notes" and houses() == "12 notes", f"the section card counts it straight away ({was} → {houses()})")
        check("Filed in Houses" in pg.inner_text("#toast"), "a toast says where it went")
        pg.click("#toast .toast-act"); pg.wait_for_timeout(700)
        check(pg.evaluate(tags)[-1].get("op") == "remove" and pg.locator("#feed .card").count() == 4, "Undo takes it out of the section and back into the inbox")
        over = drag(pg, "#feed .card:has-text('Note 3')", "#topic-cards .tcard:has-text('Maps')")
        check(over == 1, "dragging over a section card highlights it")
        check(pg.evaluate(tags)[-1] == {"action": "tag", "id": "00000003-0000-0000-0000-000000000000", "kind": "section", "section_id": "s6", "op": "add"},
              f"dropping a note on a section card files it there ({pg.evaluate(tags)[-1:]})")
        check(pg.is_hidden("#detail"), "the drop doesn't open the note")
        check(pg.locator(".drag-ghost").count() == 0 and not pg.evaluate("document.body.classList.contains('sorting-drag')"), "the drag cleans up after itself")
        pg.click("#sort-head .seg button:has-text('All')"); pg.wait_for_timeout(600)
        check(not pg.evaluate(feeds)[-1].get("unsorted") and pg.locator("#feed .card").count() == 10 and pg.locator("#feed .c-guess").count() == 0,
              "All shows every note, sorted or not, without chips")
        pg.click("#sort-head .seg button:has-text('Unsorted')"); pg.wait_for_timeout(600)
        for _ in range(3):
            pg.locator("#feed .c-guess").first.click(); pg.wait_for_timeout(450)
        check(pg.is_visible("#sort-empty") and "All sorted" in pg.inner_text("#sort-empty") and pg.get_attribute("#sort-head .seg button:has-text('Unsorted')", "aria-pressed") == "true",
              "an empty inbox says All sorted")
        shot(pg, "desktop-all-sorted")
        pg.click("#sort-all"); pg.wait_for_timeout(600)
        check(pg.is_hidden("#sort-empty") and pg.locator("#feed .card").count() == 10, "Show all notes switches to All")
        pg.click("#topic-cards .tcard:has-text('Houses')"); pg.wait_for_timeout(600)
        check(pg.is_hidden("#sort-head") and not pg.evaluate(feeds)[-1].get("unsorted"), "a picked section shows its notes, no switch")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="e"]'); pg.wait_for_timeout(600)
        check(pg.is_hidden("#sort-head") and not pg.evaluate(feeds)[-1].get("unsorted") and pg.locator("#feed .c-guess").count() == 0,
              "a project without sections has no inbox")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        ph.tap('.board[data-project="l"]'); ph.wait_for_timeout(800)
        ph.tap("#sort-head .seg button:has-text('Unsorted')"); ph.wait_for_timeout(800)
        check(ph.is_visible("#sort-head") and "Unsorted · 4" in ph.inner_text("#sort-head"), "phone: the switch shows")
        sh, lb = ph.locator("#sort-head").bounding_box(), ph.locator("#lb-topics").bounding_box()
        check(sh["y"] + sh["height"] <= lb["y"], "phone: the switch clears the section cards")
        shot(ph, "phone-inbox")
        c = ph.locator("#feed .card:has-text('Note 0')").bounding_box()
        x, y = c["x"] + c["width"] / 2, c["y"] + 20
        ph.mouse.move(x, y); ph.mouse.down(); ph.mouse.move(x + 15, y + 15, steps=3); ph.wait_for_timeout(100)
        widths = ph.eval_on_selector_all("#lb-topics .tcard[data-section]", "(c) => c.map((x) => x.getBoundingClientRect().right)")
        check(ph.evaluate("document.body.classList.contains('sorting-drag')") and max(widths) <= 412, f"phone: dragging opens every section into reach ({max(widths):.0f})")
        shot(ph, "phone-drag")
        t = ph.locator("#lb-topics .tcard:has-text('Undead')").bounding_box()
        ph.mouse.move(t["x"] + 20, t["y"] + 20, steps=8); ph.wait_for_timeout(80); ph.mouse.up(); ph.wait_for_timeout(500)
        check(ph.evaluate(tags)[-1].get("section_id") == "s7", "phone: dropping files the note")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
