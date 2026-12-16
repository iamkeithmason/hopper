"""Sections (7 Dec 2026, Keith chose hybrid topics): a project can have its own sections, like a Pinterest board's,
which replace the AI's shared topics as its topic cards.

Checks that a sectioned project shows its sections as cards (All sections first, then the ＋ Section card), that a
section card filters the feed by its name, that ＋ Section adds one and a held (right-clicked) card renames or deletes
it, that a project without sections still shows the AI's topics and offers "Make your own", that a note shows its
sections as chips and Save to project offers its project's sections, and on a phone that the cards (and
＋ Section, even in a project with no topics) sit above the bar. Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/sections_check.py      (SECTIONS_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("SECTIONS_SHOTS")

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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"sections-{name}.png"))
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
        cardnames = lambda: pg.eval_on_selector_all("#topic-cards .tcard .t-name", "(c) => c.map((x) => x.textContent)")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        check(pg.text_content('.board[data-project="l"] .b-meta') == "712 notes · 3 sections" and pg.text_content('.board[data-project="e"] .b-meta') == "272 notes · 2 topics",
              "a board counts sections when the project has them, topics otherwise")
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(600)
        check(cardnames() == ["All sections", "2nd Age", "Tkarum", "Houses", "Section"], f"a sectioned project's cards are its sections, then ＋ Section ({cardnames()})")
        check("3 sections" in pg.inner_text("#ph-desc"), "the head counts sections")
        check(pg.inner_text("#topic-cards .tcard:has-text('Houses') .t-meta") == "0 notes", "an empty section still shows, with 0 notes")
        shot(pg, "desktop-project")
        pg.click("#topic-cards .tcard:has-text('Tkarum')"); pg.wait_for_timeout(500)
        check(pg.evaluate(feeds)[-1].get("topic") == "Tkarum" and pg.evaluate(feeds)[-1].get("project_id") == "l", "a section card filters the project's feed by its name")
        pg.click("#topic-cards .tcard.add"); pg.wait_for_timeout(300)
        check(pg.is_visible("#new-section") and "New section in Lurûn" in pg.inner_text("#sec-head") and pg.is_hidden("#sec-delete"), "＋ Section opens the new-section sheet")
        shot(pg, "desktop-new-section")
        pg.fill("#sec-name", "Undead"); pg.click("#sec-go"); pg.wait_for_timeout(600)
        check(calls("create_section")[-1:] == [{"action": "create_section", "project_id": "l", "name": "Undead"}], f"Add creates the section ({calls('create_section')})")
        check(pg.is_hidden("#new-section") and "Undead" in cardnames(), "the new section appears as a card")
        pg.click("#topic-cards .tcard:has-text('Tkarum')", button="right"); pg.wait_for_timeout(300)
        check(pg.is_visible("#new-section") and pg.input_value("#sec-name") == "Tkarum" and pg.is_visible("#sec-delete"), "a right-click (long-press on a phone) opens rename and delete")
        check(pg.evaluate(feeds)[-1].get("topic") == "Tkarum", "holding a card doesn't also tap it")
        pg.fill("#sec-name", "Tkarum Wastes"); pg.click("#sec-go"); pg.wait_for_timeout(600)
        check(calls("rename_section")[-1] == {"action": "rename_section", "section_id": "s2", "name": "Tkarum Wastes"} and "Tkarum Wastes" in cardnames(),
              "Save renames the section")
        check("on" in pg.get_attribute("#topic-cards .tcard:has-text('Tkarum Wastes')", "class"), "a renamed section stays chosen")
        pg.click("#topic-cards .tcard:has-text('Houses')", button="right"); pg.wait_for_timeout(300)
        check("keeps them in Lurûn" in pg.inner_text("#sec-note"), "the sheet says deleting keeps the notes in the project")
        pg.click("#sec-delete"); pg.wait_for_timeout(600)
        check(calls("delete_section")[-1] == {"action": "delete_section", "section_id": "s3"} and "Houses" not in cardnames(), "Delete removes the section")
        # A note's sections
        pg.click("#feed .card >> nth=0"); pg.wait_for_timeout(700)
        chips = pg.eval_on_selector_all("#d-chips .chip .k", "(c) => c.map((x) => x.textContent)")
        check("section" in chips and "Tkarum" in pg.inner_text("#d-chips"), f"a note shows its section as a chip ({chips})")
        pg.click("#d-chips .chip.edit"); pg.wait_for_timeout(200)
        # Sections are picked in Save to project (9 Dec 2026): the project's tile, then its sections.
        pg.click("#d-chips .chip.proj"); pg.wait_for_timeout(400)
        pg.click("#filer-list .ftile.in:has-text('Lurûn')"); pg.wait_for_timeout(600)
        opts = pg.inner_text("#filer-list")
        check("2nd Age" in opts and pg.locator("#filer-list .ftile.in:has-text('Tkarum')").count() == 1, f"the project's sections are offered, its own marked In ({opts[:80]!r})")
        pg.click("#filer-list .ftile:has-text('2nd Age')"); pg.wait_for_timeout(500)
        check({k: v for k, v in calls("tag")[-1].items() if k != "id"} == {"action": "tag", "kind": "section", "section_id": "s1", "op": "add"},
              f"picking one files the note by the section's id ({calls('tag')[-1:]})")
        pg.click("#d-chips .chip:has-text('Tkarum') .x"); pg.wait_for_timeout(500)
        check(calls("tag")[-1].get("op") == "remove" and calls("tag")[-1].get("section_id") == "s2", "✕ takes the note out of a section")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="e"]'); pg.wait_for_timeout(600)
        check(cardnames() == ["All topics", "Theology", "History", "Section"] and pg.inner_text("#topic-cards .tcard.add .t-meta") == "Make your own",
              f"a project without sections keeps the AI's topics and offers its own ({cardnames()})")
        check(pg.locator("#topic-cards .tcard:has-text('Theology') .tc.solo img").count() == 1, "a topic card with one picture shows it whole, no empty tiles")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        check(pg.text_content('.board[data-project="o"] .b-meta') == "1 note", "a one-note project's board doesn't count topics")
        pg.click('.board[data-project="o"]'); pg.wait_for_timeout(600)
        check(cardnames() == ["Section"], f"topics that hold every note in the project aren't shown, nor All topics ({cardnames()})")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        W, H = 412, 892
        ph = b.new_page(viewport={"width": W, "height": H}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        ph.tap('.board[data-project="l"]'); ph.wait_for_timeout(700)
        cards = ph.eval_on_selector_all("#lb-topics .tcard .t-name", "(c) => c.map((x) => x.textContent)")
        check(ph.is_visible("#lb-topics") and cards[0] == "All sections" and cards[-1] == "Section", f"phone: sections sit above the bar, ＋ Section last ({cards})")
        shot(ph, "phone-project")
        ph.tap("#lb-topics .tcard.add"); ph.wait_for_timeout(400)
        check(ph.is_visible("#new-section"), "phone: ＋ Section opens the sheet")
        shot(ph, "phone-new-section")
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        ph.tap('.board[data-project="i"]'); ph.wait_for_timeout(700)
        cards = ph.eval_on_selector_all("#lb-topics .tcard .t-name", "(c) => c.map((x) => x.textContent)")
        check(ph.is_visible("#lb-topics") and cards == ["Section"], f"phone: a project with no topics still offers ＋ Section ({cards})")
        last = ph.evaluate("Math.max(...[...document.querySelectorAll('#feed .card')].map((c) => c.getBoundingClientRect().bottom))")
        check(last <= box(ph, "#lb-topics")["y"] + 1, "phone: the newest notes clear the cards")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
