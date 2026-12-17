"""Filing faster (9 Dec 2026, Keith: adding notes to projects should be quick and visual, and notes took ~2 s to open).

Checks that a note starts loading when the button goes down on its card and the open reuses that load; that a card's
folder button (hover on a computer, hold on a phone) opens Save to project without opening the note; that the picker
shows projects as picture tiles two side by side, with the note's projects first and ticked, then Hopper's suggestion;
that every project then asks which section (HOP-105, 16 Dec 2026: "Just the project" first, its sections, then New
section, which makes one with the note in it), Undo takes it out, an In tile offers Take it out, and a new name makes the
project with the note in it and asks too; that the note view's Project chip and its Hopper suggestion lead to the same
step; that the capture sheet picks a project and section the same way and files the saved note there; and that
clicking outside or Escape closes it. Real app, fake API, headless Chrome.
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
let PROJECTS = [
  { id: "p", name: "Portfolio and job search", notes: 4, topics: 0, sections: false },
  { id: "l", name: "Lurûn", notes: 10, topics: 2, sections: true },
  { id: "e", name: "Essays", notes: 5, topics: 0, sections: false },
  { id: "g", name: "Pilgrimage", notes: 3, topics: 0, sections: false },
].map((p) => ({ ...p, suggested: 0, cover: [], last_activity: "2026-12-07", pinned: false, description: "" }));
const NOTES = Array.from({ length: 4 }, (_, i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i,
  excerpt: "Words " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: i === 1 ? ["Lurûn", "Essays"] : [], image: null }));
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 4, cover: [] }, boards: [] };
  else if (b.action === "topics") r = b.project_id === "l" ? { sections: true, topics: [{ section_id: "s1", name: "Tkarum", notes: 4, cover: [] }, { section_id: "s2", name: "Houses", notes: 2, cover: [] }] } : { sections: false, topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : NOTES };
  else if (b.action === "tag_options") r = { projects: PROJECTS.map((p) => p.name), topics: ["Software"] };
  else if (b.action === "create_project") { const p = { id: "c", name: b.name, notes: 0, suggested: 0, topics: 0, sections: false, cover: [], last_activity: "2026-12-09", pinned: false, description: b.description };
    PROJECTS = [...PROJECTS, p]; r = { project: p, suggestions: [], suggested: 0 }; }
  else if (b.action === "tag" || b.action === "unsuggest") r = { ok: true };
  else if (b.action === "create_section") r = { ok: true, section: { id: "s9", name: b.name, project_id: b.project_id } };
  else if (b.action === "capture") r = { saved: { id: "new1", title: b.title }, filed: b.project_id ? [{ project: "Lurûn", band: "chosen" }] : [] };
  else if (b.action === "note") { await new Promise((res) => setTimeout(res, 400));
    r = { note: { id: b.id, title: "A note", body: "", format: "note", created_at: "2026-12-08T12:00:00Z",
      tags: [{ kind: "project", name: "Lurûn", confirmed: true }], sections: [], links: [], images: [],
      suggest_project: { project_id: "g", name: "Pilgrimage", near: "A wanderer" } }, related: [] }; }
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
    count = lambda pg, action: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{action}').length")
    N0, N1 = "00000000-0000-0000-0000-000000000000", "00000001-0000-0000-0000-000000000000"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        if pg.locator("#feed .card").count() == 0: pg.click(".seg button:has-text('Notes')"); pg.wait_for_timeout(600)
        # The note starts loading when the button goes down, and the click reuses that load.
        card = pg.locator("#feed .card:has-text('Note 1')").first
        box = card.bounding_box(); pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        pg.mouse.down(); pg.wait_for_timeout(300)
        check(notes(pg) == 1, "pressing on a card starts loading its note")
        pg.mouse.up(); pg.wait_for_timeout(900)
        check(notes(pg) == 1 and pg.is_visible("#detail"), "the open uses that load, not a second one")
        pg.click("#detail-close"); pg.wait_for_timeout(700)

        # Card folder button: shows on hover, opens the picker, not the note.
        card = pg.locator("#feed .card:has-text('Note 1')").first
        check(pg.eval_on_selector("#feed .card .c-file", "(b) => getComputedStyle(b).opacity") == "0", "the folder button hides until hover")
        card.hover(); pg.wait_for_timeout(300)
        check(card.locator(".c-file").evaluate("(b) => getComputedStyle(b).opacity") == "1", "hovering a card shows its folder button")
        before = notes(pg)
        card.locator(".c-file").click(); pg.wait_for_timeout(400)
        check(pg.is_visible("#filer") and pg.is_hidden("#detail") and notes(pg) == before, "the folder button opens Save to project without opening the note")
        groups = pg.eval_on_selector_all("#filer-list .group", "(g) => g.map((x) => x.textContent)")
        inn = pg.eval_on_selector_all("#filer-list .ftile.in .b-name", "(t) => t.map((x) => x.textContent)")
        check(groups[0] == "Saved in" and inn == ["Lurûn", "Essays"], f"the note's projects come first, ticked ({groups}, {inn})")
        r = pg.eval_on_selector_all("#filer-list .fgrid:last-of-type .ftile", "(t) => t.slice(0, 2).map((x) => x.getBoundingClientRect().top)")
        check(len(r) == 2 and abs(r[0] - r[1]) < 1, "tiles sit two side by side")
        shot(pg, "desktop-picker")
        # A project without sections files the note, then still asks: Just the project first, New section last.
        pg.click("#filer-list .ftile[data-project='p']"); pg.wait_for_timeout(500)
        t = last(pg, "tag")
        check(t == {"action": "tag", "id": N1, "kind": "project", "name": "Portfolio and job search", "op": "add"} and pg.is_visible("#filer"), f"a project without sections files the note and stays open ({t})")
        tiles = pg.eval_on_selector_all("#filer-list .fgrid.secs > *", "(t) => t.map((x) => x.className + ':' + x.innerText.replace(/\\s+/g, ' '))")
        check("Saved to Portfolio and job search." in pg.inner_text("#filer-step") and len(tiles) == 2 and "none" in tiles[0] and "Just the project" in tiles[0] and "New section" in tiles[1],
              f"then asks for the section: Just the project, New section ({tiles})")
        shot(pg, "desktop-no-sections")
        pg.click("#filer-list .ftile.none"); pg.wait_for_timeout(400)
        check(pg.is_hidden("#filer") and "Saved to Portfolio and job search" in pg.inner_text("#toast"), "Just the project closes and says where it went")
        pg.click("#toast .toast-act"); pg.wait_for_timeout(400)
        check(last(pg, "tag").get("op") == "remove", "Undo takes it out again")
        # An In tile shows its sections, with Take it out below.
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        pg.click("#filer-list .ftile.in[data-project='e']"); pg.wait_for_timeout(400)
        check("In Essays." in pg.inner_text("#filer-step"), "tapping an In tile asks for the section")
        pg.click("#filer-list .f-out"); pg.wait_for_timeout(400)
        t = last(pg, "tag")
        check(t.get("op") == "remove" and t.get("name") == "Essays" and "Taken out of Essays" in pg.inner_text("#toast"), f"Take it out takes the note out ({t})")
        # New section: makes it in the project, with the note in it.
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        pg.click("#filer-list .ftile[data-project='g']"); pg.wait_for_timeout(500)
        pg.click("#filer-list .ftile.new-sec"); pg.wait_for_timeout(200)
        pg.keyboard.type("Maps"); shot(pg, "desktop-new-section"); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
        cs = last(pg, "create_section"); t = last(pg, "tag")
        check(cs == {"action": "create_section", "project_id": "g", "name": "Maps"} and t == {"action": "tag", "id": N1, "kind": "section", "section_id": "s9", "op": "add"},
              f"New section makes the section with the note in it ({cs}, {t})")
        check(pg.is_hidden("#filer") and "Saved to Pilgrimage · Maps" in pg.inner_text("#toast"), "and says so")
        # A project with sections asks which.
        card = pg.locator("#feed .card:has-text('Note 2')").first
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        pg.click("#filer-list .ftile[data-project='l']"); pg.wait_for_timeout(500)
        check(last(pg, "tag") == {"action": "tag", "id": "00000002-0000-0000-0000-000000000000", "kind": "project", "name": "Lurûn", "op": "add"}, "a sectioned project files the note first")
        secs = pg.eval_on_selector_all("#filer-list .ftile .b-name", "(t) => t.map((x) => x.textContent)")
        first = pg.eval_on_selector("#filer-list .fgrid.secs > *", "(x) => x.className")
        check("Saved to Lurûn." in pg.inner_text("#filer-step") and secs == ["Tkarum", "Houses", "New section"] and "none" in first,
              f"then asks which section, Just the project first ({secs})")
        shot(pg, "desktop-sections")
        pg.click("#filer-list .ftile:has-text('Tkarum')"); pg.wait_for_timeout(400)
        t = last(pg, "tag")
        check(t == {"action": "tag", "id": "00000002-0000-0000-0000-000000000000", "kind": "section", "section_id": "s1", "op": "add"} and "Lurûn · Tkarum" in pg.inner_text("#toast"),
              f"a section tile files it there ({t})")
        # A new name makes the project with the note in it.
        card = pg.locator("#feed .card:has-text('Note 3')").first
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        pg.fill("#filer-q", "ESSAYS"); pg.wait_for_timeout(200)
        check(pg.locator("#filer-list .ftile.make").count() == 0 and pg.locator("#filer-list .ftile[data-project='e']").count() == 1, "an existing name (any case) finds the project, no create")
        pg.fill("#filer-q", "Cheesecake Factory"); pg.wait_for_timeout(200)
        mk = pg.locator("#filer-list .ftile.make")
        check(mk.count() == 1 and "Create “Cheesecake Factory”" in mk.inner_text(), "a new name offers Create")
        mk.click(); pg.wait_for_timeout(200)
        pg.keyboard.type("Menus and interiors"); shot(pg, "desktop-create")
        pg.click("#filer-list .f-new .primary"); pg.wait_for_timeout(600)
        cp = last(pg, "create_project"); t = last(pg, "tag")
        check(cp and cp["name"] == "Cheesecake Factory" and cp["description"] == "Menus and interiors", f"the project is made ({cp})")
        check(t == {"action": "tag", "id": "00000003-0000-0000-0000-000000000000", "kind": "project", "name": "Cheesecake Factory", "op": "add"}, f"with the note in it ({t})")
        check("Made Cheesecake Factory with this note in it." in pg.inner_text("#filer-step") and pg.locator("#filer-list .ftile.new-sec").count() == 1,
              "a new project asks for the section too, so its first can be made")
        pg.click("#filer-list .ftile.none"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#filer") and "Saved to Cheesecake Factory" in pg.inner_text("#toast"), "Just the project closes and says so")
        # Outside click and Escape close it.
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        check(pg.locator("#filer-list .ftile.in[data-project='c']").count() == 1, "the new project now shows the note as in it")
        pg.mouse.click(20, 450); pg.wait_for_timeout(300)
        check(pg.is_hidden("#filer"), "clicking outside the picker closes it")
        card.hover(); card.locator(".c-file").click(); pg.wait_for_timeout(300)
        pg.click("#filer-list .group >> nth=0"); pg.wait_for_timeout(200)
        check(pg.is_visible("#filer"), "a click inside leaves it open")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#filer"), "Escape closes it")
        # From the note: the Project chip opens the same picker, with Hopper's suggestion.
        pg.locator("#feed .card:has-text('Note 0')").first.click(); pg.wait_for_timeout(900)
        pg.click("#d-chips .chip.proj"); pg.wait_for_timeout(300)
        check(pg.is_visible("#filer") and pg.locator("#filer-list .ftile.in[data-project='l']").count() == 1 and pg.locator("#filer-list .ftile.sug[data-project='g']").count() == 1,
              "the note's Project chip opens the picker, with its projects and Hopper's suggestion")
        pg.click("#filer-list .ftile.sug"); pg.wait_for_timeout(400)
        check("Pilgrimage" in pg.inner_text("#d-chips") and pg.locator("#d-chips .chip.sug").count() == 0, "filing from the note updates its chips")
        pg.click("#filer-list .ftile.none"); pg.wait_for_timeout(300)
        pg.click("#toast .toast-act"); pg.wait_for_timeout(400)
        u = last(pg, "unsuggest")
        check(u == {"action": "unsuggest", "id": N0, "project_id": "g", "added": True}, f"Undo on a suggestion makes it a suggestion again ({u})")
        # The note's dashed suggestion chip: adding it asks for the section next.
        pg.click("#d-chips .chip.sug .sug-add"); pg.wait_for_timeout(500)
        check(pg.is_visible("#filer") and "Added to Pilgrimage." in pg.inner_text("#filer-step") and last(pg, "tag").get("op") == "confirm",
              "adding Hopper's suggestion on a note asks for the section")
        pg.click("#filer-list .ftile.none"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#filer") and "Saved to Pilgrimage" in pg.inner_text("#toast"), "Just the project closes it")
        # The topic sheet closes on an outside click too.
        pg.click("#d-chips .chip.edit"); pg.wait_for_timeout(200)
        pg.click("#d-chips .chip.add:not(.proj)"); pg.wait_for_timeout(400)
        check(pg.is_visible("#tag-sheet") and "Lurûn" not in pg.inner_text("#tag-list"), "+ Topic lists topics only")
        pg.mouse.click(20, 450); pg.wait_for_timeout(300)
        check(pg.is_hidden("#tag-sheet"), "clicking outside the topic sheet closes it")
        # The capture sheet: Project opens the same picker over the sheet; nothing is filed until Save.
        pg.click("#detail-close"); pg.wait_for_timeout(600)
        pg.evaluate("() => document.getElementById('new-btn').click()"); pg.wait_for_timeout(200)
        pg.evaluate("() => document.getElementById('nm-note').click()"); pg.wait_for_timeout(400)
        check(pg.is_visible("#c-proj") and pg.inner_text("#c-proj").strip() == "Project", "the capture sheet offers Project")
        tags0 = count(pg, "tag")
        pg.click("#c-proj"); pg.wait_for_timeout(300)
        bx = pg.locator("#filer .sheet").bounding_box()
        top = pg.evaluate(f"() => !!document.elementFromPoint({bx['x'] + bx['width'] / 2}, {bx['y'] + 40}).closest('#filer')")
        check(pg.is_visible("#filer") and top, "the picker opens over the capture sheet")
        pg.click("#filer-list .ftile[data-project='l']"); pg.wait_for_timeout(500)
        check("Lurûn." in pg.inner_text("#filer-step") and count(pg, "tag") == tags0, "picking a project asks for the section, and files nothing yet")
        shot(pg, "desktop-capture-sections")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
        check(pg.is_hidden("#filer") and pg.is_visible("#capture"), f"Escape in the picker closes it and leaves the sheet open")
        pg.click("#c-proj"); pg.wait_for_timeout(300)
        pg.click("#filer-list .ftile[data-project='l']"); pg.wait_for_timeout(500)
        pg.click("#filer-list .ftile:has-text('Tkarum')"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#filer") and pg.is_visible("#capture") and pg.inner_text("#c-proj").strip() == "Lurûn · Tkarum", "the sheet shows the project and section chosen")
        shot(pg, "desktop-capture-chosen")
        pg.fill("#c-title", "Fresh idea"); pg.click("#capture-save"); pg.wait_for_timeout(600)
        cap = last(pg, "capture"); t = last(pg, "tag")
        check(cap.get("project_id") == "l" and t == {"action": "tag", "id": "new1", "kind": "section", "section_id": "s1", "op": "add"},
              f"Save files the new note in the project and section ({cap.get('project_id')}, {t})")
        check("filed in Lurûn · Tkarum" in pg.inner_text("#toast"), "the toast says where it went")
        # Lock hides the choice (a locked note is never filed).
        pg.evaluate("() => document.getElementById('new-btn').click()"); pg.wait_for_timeout(200)
        pg.evaluate("() => document.getElementById('nm-note').click()"); pg.wait_for_timeout(400)
        pg.click("label:has(#c-lock)"); pg.wait_for_timeout(100)
        check(pg.is_hidden("#c-proj"), "Lock hides Project")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#capture"), "an empty sheet closes")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        check(not errors, f"no script errors ({errors[:2]})")

        # ---- phone: hold a card to show its folder button ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800)
        if ph.locator("#feed .card").count() == 0: ph.tap(".seg button:has-text('Notes')"); ph.wait_for_timeout(600)
        c = ph.locator("#feed .card:has-text('Note 2')").first
        check(c.locator(".c-file").evaluate("(b) => getComputedStyle(b).opacity") == "0", "phone: the folder button hides until a hold")
        bx = c.bounding_box(); x, y = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        cdp = ph.context.new_cdp_session(ph)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); ph.wait_for_timeout(650)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); ph.wait_for_timeout(400)
        check("filing" in (c.get_attribute("class") or "") and ph.is_hidden("#detail"), "phone: holding a card shows its folder button and doesn't open the note")
        shot(ph, "phone-hold")
        c.locator(".c-file").tap(); ph.wait_for_timeout(400)
        check(ph.is_visible("#filer"), "phone: the folder button opens the picker")
        w = ph.eval_on_selector_all("#filer-list .ftile", "(t) => t.map((x) => x.getBoundingClientRect().right)")
        check(max(w) <= 412, "phone: tiles fit")
        shot(ph, "phone-picker")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
