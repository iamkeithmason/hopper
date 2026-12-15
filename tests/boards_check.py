"""Boards home (7 Dec 2026, Keith picked "A · Boards home"): Hopper opens on its projects as boards, after Pinterest's
profile page, and a project shows its topics as cards.

Checks that the app opens on every note (15 Dec 2026), that Projects opens the boards, that back returns to the notes, that each cover is the project's newest three pictures
(note titles in the spare places, the project's icon on a halftone of its ink when it has neither), that a board opens its project with
the name, description and topic cards (a card filters by its topic), that the ‹ Projects pill and the back button return to the
boards, and on a phone that the grid runs bottom-up (All notes by the thumb, ＋ New project just above the bar) and the
topic cards sit above the bar with the feed clear of them. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/boards_check.py      (BOARDS_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("BOARDS_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/icon-" + (n % 2 ? 192 : 512) + ".png" });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 712, topics: 2, description: "Multi-decade worldbuilding chronicle.", cover: [PIC(1), PIC(2), PIC(3)] },
  { id: "e", name: "Essays", notes: 272, topics: 22, description: "Essay writing and its research bank.", cover: [PIC(1), { title: "The Christians who left everything to fight demons in the desert" }, { title: "Augustine on the two cities" }] },
  { id: "t", name: "Pilgrimage", notes: 73, topics: 5, description: "Tabletop skirmish campaign game.", cover: [{ title: "Trial ideas" }, { title: "Auditing Book of Beginnings" }] },
  { id: "i", name: "Intruder", notes: 23, topics: 0, description: "Past work, kept as context.", cover: [] },
].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false }));
const fakeCard = (i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i, excerpt: "Some words for note " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: [], image: null });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: [PIC(2), PIC(1), PIC(2)] } };
  else if (b.action === "topics") r = { topics: b.project_id === "l" ? [{ name: "2nd Age", notes: 58, cover: ["/icon-192.png", "/icon-512.png"] }, { name: "Tkarum", notes: 44, cover: [] }] : [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [1, 2, 3, 4, 5, 6].map((i) => fakeCard(i)) };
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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"boards-{name}.png"))
    box = lambda pg, sel: pg.locator(sel).bounding_box()
    names = "() => [...document.querySelectorAll('#boards-grid .board .b-name')].map((b) => b.textContent.trim())"
    feeds = "() => CALLS.filter((c) => c.action === 'feed' && !c.pinned)"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        # 15 Dec 2026 (Keith): Hopper leads with every note; the boards are a tap on Projects.
        check(pg.is_hidden("#boards") and pg.is_visible("#feed") and pg.is_visible("#notes-head")
              and pg.get_attribute("#notes-head .home-switch button:has-text('Notes')", "aria-pressed") == "true", "Hopper opens on every note, Notes pressed")
        before = len(pg.evaluate(feeds))
        to_boards(pg)
        check(pg.is_visible("#boards") and pg.is_hidden("#feed") and pg.is_hidden("#pills"), "Projects shows the boards, not the feed or the pill row")
        check(pg.evaluate(names) == ["Lurûn", "Essays", "Pilgrimage", "Intruder"], f"the projects in the API's order; All notes is the switch's Notes, not a board (8 Dec 2026) ({pg.evaluate(names)})")
        cols = pg.evaluate("[getComputedStyle(document.querySelector('#boards-grid')).gridTemplateColumns.split(' ').length, getComputedStyle(document.documentElement).getPropertyValue('--cols').trim()]")
        check(str(cols[0]) == cols[1] == "4", f"the boards take the notes' columns (4 at 1440px) ({cols})")
        check(before == 1 and len(pg.evaluate(feeds)) == before, "no feed is loaded behind the boards")
        pg.go_back(); pg.wait_for_timeout(500)
        check(pg.is_hidden("#boards") and pg.is_visible("#feed"), "back from the boards returns to every note")
        to_boards(pg)
        lb = '.board[data-project="l"]'
        check(pg.locator(f"{lb} .bcover img").count() == 3, "a project with pictures shows its newest three")
        check(pg.locator('.board[data-project="e"] .bcover img').count() == 1 and pg.locator('.board[data-project="e"] .bcover .tt').count() == 0
              and pg.locator('.board[data-project="e"] .bcover .cloth').count() == 2, "small places left over take the cloth colour, never a cramped title")
        check(pg.locator('.board[data-project="t"] .bcover > .tt:first-child').count() == 1 and "Trial ideas" in pg.inner_text('.board[data-project="t"] .bcover'),
              "a project with no pictures shows a recent note title in the large place")
        check(pg.locator('.board[data-project="i"] .bcover.ink-cover .pi').count() == 1, "a project with neither shows its icon on its ink (8 Dec 2026)")
        check(pg.text_content(f"{lb} .b-meta") == "712 notes · 2 topics" and pg.text_content('.board[data-project="i"] .b-meta') == "23 notes",  # text, not the caps it is shown in
              "each board counts its notes and topics")
        check(pg.get_attribute("#boards .home-switch button:has-text('Projects')", "aria-pressed") == "true", "the Projects | Notes switch ends the boards' head row, on Projects")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        shot(pg, "desktop-home")

        pg.click(lb); pg.wait_for_timeout(600)
        check(pg.is_hidden("#boards") and pg.is_visible("#feed .card") and pg.evaluate(feeds)[-1].get("project_id") == "l", "a board opens its project's notes")
        check(pg.is_visible("#project-head") and pg.inner_text("#ph-name") == "Lurûn" and "worldbuilding" in pg.inner_text("#ph-desc")
              and "712 notes · 2 topics" in pg.inner_text("#ph-desc"), "the project's name, description and counts head the page")
        tnames = pg.eval_on_selector_all("#topic-cards .tcard:not(.add) .t-name", "(c) => c.map((x) => x.textContent)")
        check(tnames == ["All topics", "2nd Age", "Tkarum"], f"its topics are cards, All topics first ({tnames})")
        check(pg.locator("#topic-cards .tcard").nth(1).locator("img").count() == 2 and pg.locator("#topic-cards .tcard").nth(2).locator(".cloth").count() == 1,
              "a topic card shows its pictures, or the cloth colour")
        check(pg.is_hidden("#subpills") and pg.is_visible("#pills"), "the cards replace the topic chips; the pill row stays for switching")
        shot(pg, "desktop-project")
        pg.click("#topic-cards .tcard:has-text('Tkarum')"); pg.wait_for_timeout(500)
        check(pg.evaluate(feeds)[-1].get("topic") == "Tkarum" and "on" in pg.get_attribute("#topic-cards .tcard:has-text('Tkarum')", "class"),
              "a topic card filters by its topic and shows it is on")
        pg.click("#pills button:has-text('Projects')"); pg.wait_for_timeout(500)
        check(pg.is_visible("#boards") and pg.is_hidden("#project-head"), "‹ Projects goes back to the boards")
        pg.click(".home-switch button:has-text('Notes') >> visible=true"); pg.wait_for_timeout(600)
        check(pg.is_hidden("#boards") and pg.is_hidden("#project-head") and pg.evaluate(feeds)[-1].get("project_id") is None, "Notes opens the whole feed")
        gaps = pg.evaluate("[getComputedStyle(document.querySelector('#feed')).columnGap, document.querySelectorAll('#feed > .col').length]")
        check(gaps == ["16px", 4] and pg.get_attribute("#notes-head .home-switch button:has-text('Notes')", "aria-pressed") == "true",
              f"every note: the same 4 columns and 16px gutter as the boards, the switch on Notes ({gaps})")
        shot(pg, "desktop-notes")
        pg.go_back(); pg.wait_for_timeout(500)
        check(pg.is_visible("#boards"), "the browser's back button returns to the boards")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        W, H = 412, 892
        ph = b.new_page(viewport={"width": W, "height": H}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        check(ph.is_visible("#boards") and ph.text_content("#lb-where") == "Projects", "phone: opens on the boards and the bar says Projects")
        boards = ph.eval_on_selector_all("#boards-grid .board", "(bs) => bs.map((b) => [b.dataset.project, b.getBoundingClientRect().x, b.getBoundingClientRect().bottom])")
        # 7 Dec 2026 (Keith): on a phone All notes is the Notes side of a Projects | Notes switch, not a board, and New
        # project moved into +.
        first = next(x for x in boards if x[0] == "l")
        check(all(x[0] != "all" for x in boards) and first[1] == min(x[1] for x in boards) and first[2] == max(x[2] for x in boards),
              f"phone: no All notes board; the most recent project sits bottom left, by the thumb ({boards})")
        sw, bar = box(ph, "#boards .home-switch .seg"), box(ph, "#lb-open")
        check(ph.is_hidden("#boards-new") and sw and sw["y"] > first[2] and sw["y"] + sw["height"] <= bar["y"],
              f"phone: Projects | Notes sits between the boards and the bar, in place of ＋ New project ({sw})")
        check(ph.get_attribute("#boards .home-switch button:has-text('Projects')", "aria-pressed") == "true", "phone: the switch shows Projects")
        check(first[2] <= bar["y"], "phone: the boards clear the bar")
        shot(ph, "phone-home")
        ph.tap('.board[data-project="l"]'); ph.wait_for_timeout(700)
        check(ph.text_content("#lb-where") == "Lurûn" and ph.is_hidden("#project-head"), "phone: a board opens its project; the bar names it")
        cards = ph.eval_on_selector_all("#lb-topics .tcard:not(.add) .t-name", "(c) => c.map((x) => x.textContent)")
        check(ph.is_visible("#lb-topics") and cards == ["All topics", "2nd Age", "Tkarum"], f"phone: topic cards sit above the bar ({cards})")
        last = ph.evaluate("Math.max(...[...document.querySelectorAll('#feed .card')].map((c) => c.getBoundingClientRect().bottom))")
        check(last <= box(ph, "#lb-topics")["y"] + 1, f"phone: the newest notes clear the topic cards ({last} vs {box(ph, '#lb-topics')['y']})")
        shot(ph, "phone-project")
        ph.tap("#lb-topics .tcard:has-text('2nd Age')"); ph.wait_for_timeout(500)
        check(ph.text_content("#lb-where") == "Lurûn · 2nd Age", "phone: a topic card filters, and the bar says so")
        ph.go_back(); ph.wait_for_timeout(500)
        check(ph.is_visible("#boards") and ph.text_content("#lb-where") == "Projects", "phone: back returns to the boards")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
