"""Suggested projects (9 Dec 2026, Keith: projects are conscious acts by him, Hopper only suggests).

A project holds only what Keith filed. Hopper's own guess is a dashed chip on the note and a card in the project's
Suggested list. Checks that boards count what's filed and say how many suggestions wait (an empty project says No notes
yet and opens on its suggestions), that the project switch reads In project · N | Suggested · M and asks the feed for
suggested notes, that Add confirms the project and ✕ refuses it (the card leaves, counts move, Undo restores through
unsuggest), that a sectioned project offers All | Unsorted | Suggested, and that on a note the chip adds or refuses with
a why line. Runs the real app against a fake API in headless Chrome, on a computer and a phone.
Run:  python3 tests/suggested_projects_check.py      (SUG_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("SUG_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PROJECTS = [
  { id: "p", name: "Portfolio and job search", notes: 4, suggested: 3, topics: 0, sections: 0, cover: [] },
  { id: "d", name: "Paideia", notes: 0, suggested: 2, topics: 0, sections: 0, cover: [] },
  { id: "l", name: "Lurûn", notes: 10, suggested: 1, topics: 1, sections: 1, cover: [] },
  { id: "e", name: "Essays", notes: 5, suggested: 0, topics: 0, sections: 0, cover: [] },
].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false, description: "" }));
const NOTES = Array.from({ length: 6 }, (_, i) => ({ id: "0000000" + i + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i,
  excerpt: "Words " + i, format: "note", created_at: "2026-11-2" + i + "T20:00:00Z", projects: [], image: null }));
const SUG = { p: [0, 1, 2], d: [3, 4], l: [5] };
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  const proj = PROJECTS.find((x) => x.id === b.project_id);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 30, cover: [] }, boards: [] };
  else if (b.action === "topics") r = b.project_id === "l" ? { sections: true, topics: [{ section_id: "s0", name: "Houses", notes: 3, cover: [] }] } : { sections: false, topics: [] };
  else if (b.action === "feed") {
    if (b.pinned || b.before) r = { notes: [] };
    else if (b.suggested) r = { notes: SUG[b.project_id].map((i) => ({ ...NOTES[i], suggest_project: { project_id: proj.id, name: proj.name, near: "Case study" } })), suggested: SUG[b.project_id].length };
    else r = { notes: NOTES.slice(0, Math.min(proj?.notes ?? 6, 6)).map((n) => ({ ...n, projects: proj ? [proj.name] : [] })), ...(b.unsorted ? { unsorted: 2 } : {}) };
  } else if (b.action === "tag" || b.action === "unsuggest") r = { ok: true };
  else if (b.action === "note") r = { note: { id: b.id, title: "4 Vibecoded Apps", body: "", format: "bookmark", created_at: "2026-12-08T12:00:00Z",
    tags: [{ kind: "topic", name: "Software" }], sections: [], links: [], images: [],
    suggest_project: { project_id: "p", name: "Portfolio and job search", near: "Case study: onboarding flow" } }, related: [] };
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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"sug-{name}.png"))
    feeds = "() => CALLS.filter((c) => c.action === 'feed' && !c.pinned)"
    last = lambda pg, action: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{action}').at(-1)")
    meta = lambda pg, pid: pg.inner_text(f'.board[data-project="{pid}"] .b-meta').lower()

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        check("4 notes" in meta(pg, "p") and "3 suggested" in meta(pg, "p"), f"a board counts what's filed and the suggestions ({meta(pg, 'p')!r})")
        check("no notes yet" in meta(pg, "d") and "2 suggested" in meta(pg, "d"), f"an empty project says so ({meta(pg, 'd')!r})")
        check("suggested" not in meta(pg, "e"), "a project with no suggestions doesn't mention them")
        shot(pg, "desktop-boards")
        pg.click('.board[data-project="p"]'); pg.wait_for_timeout(800)
        head = pg.inner_text("#sort-head")
        check("In project · 4" in head and "Suggested · 3" in head, f"the switch reads In project | Suggested ({head!r})")
        check(not pg.evaluate(feeds)[-1].get("suggested") and pg.locator("#feed .c-sug").count() == 0, "a project opens on what's filed, without chips")
        pg.click("#sort-head .seg button:has-text('Suggested')"); pg.wait_for_timeout(700)
        f = pg.evaluate(feeds)[-1]
        check(f.get("suggested") is True and f.get("project_id") == "p" and not f.get("stacked"), "Suggested asks the feed for the project's suggestions, never stacked")
        check(pg.locator("#feed .card").count() == 3 and pg.locator("#feed .c-sug").count() == 3, "each suggested note carries Add and ✕")
        check("Nothing is filed until you add it" in pg.inner_text("#sort-head"), "the hint says nothing is filed until he adds it")
        shot(pg, "desktop-suggested")
        pg.click("#feed .card:has-text('Note 0') .c-sug .c-guess:not(.c-no)"); pg.wait_for_timeout(500)
        t = last(pg, "tag")
        check(t == {"action": "tag", "id": "00000000-0000-0000-0000-000000000000", "kind": "project", "name": "Portfolio and job search", "op": "confirm"},
              f"Add confirms the project ({t})")
        check(pg.is_hidden("#detail") or not pg.evaluate("state?.note"), "Add doesn't open the note")
        head = pg.inner_text("#sort-head")
        check(pg.locator("#feed .card").count() == 2 and "In project · 5" in head and "Suggested · 2" in head, f"the card leaves and both counts move ({head!r})")
        check("Added to Portfolio and job search" in pg.inner_text("#toast"), "a toast says where it went")
        pg.click("#toast .toast-act"); pg.wait_for_timeout(700)
        u = last(pg, "unsuggest")
        check(u == {"action": "unsuggest", "id": "00000000-0000-0000-0000-000000000000", "project_id": "p", "added": True}, f"Undo puts the suggestion back ({u})")
        check("In project · 4" in pg.inner_text("#sort-head") and "Suggested · 3" in pg.inner_text("#sort-head"), "Undo restores the counts")
        pg.click("#feed .card:has-text('Note 1') .c-no"); pg.wait_for_timeout(500)
        t = last(pg, "tag")
        check(t.get("op") == "remove" and t.get("name") == "Portfolio and job search", f"✕ refuses the project ({t})")
        check("won't suggest" in pg.inner_text("#toast") and "In project · 4" in pg.inner_text("#sort-head"), "a refusal says so and files nothing")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="d"]'); pg.wait_for_timeout(800)
        check(pg.evaluate(feeds)[-1].get("suggested") is True, "an empty project opens on its suggestions")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(800)
        segs = pg.eval_on_selector_all("#sort-head .seg button", "(b) => b.map((x) => x.textContent)")
        check(len(segs) == 3 and segs[0].startswith("All") and segs[1].startswith("Unsorted") and segs[2].startswith("Suggested"), f"a sectioned project offers All | Unsorted | Suggested (15 Dec 2026) ({segs})")
        pg.click("#sort-head .seg button:has-text('Suggested')"); pg.wait_for_timeout(700)
        check(pg.evaluate(feeds)[-1].get("suggested") is True and pg.locator("#feed .c-guess.c-no").count() == 1 and not pg.evaluate(feeds)[-1].get("unsorted"),
              "its Suggested list shows suggestions, not the sorting inbox")
        pg.goto(url); pg.wait_for_timeout(800); to_boards(pg)
        pg.click('.board[data-project="e"]'); pg.wait_for_timeout(700)
        check(pg.is_hidden("#sort-head"), "a project with no suggestions and no sections shows no switch")
        # On a note
        pg.click("#feed .card:has-text('Note 0')"); pg.wait_for_timeout(900)
        chip = pg.locator("#d-chips .chip.sug")
        check(chip.count() == 1 and "Portfolio and job search?" in chip.inner_text(), "a note shows Hopper's suggestion as a dashed chip")
        check("close to “Case study: onboarding flow”" in pg.inner_text("#d-chips .sug-why"), "and why it thinks so")
        shot(pg, "desktop-note")
        pg.click("#d-chips .chip.sug .sug-add"); pg.wait_for_timeout(500)
        t = last(pg, "tag")
        check(t.get("op") == "confirm" and t.get("id") == "00000000-0000-0000-0000-000000000000", f"the chip's add confirms it ({t})")
        check(pg.locator("#d-chips .chip.sug").count() == 0 and "Portfolio and job search" in pg.inner_text("#d-chips"), "the note now shows the project as filed")
        # HOP-105: the section step comes next; Just the project leaves it at the project, with Undo on the toast.
        check(pg.is_visible("#filer") and "Added to Portfolio and job search." in pg.inner_text("#filer-step"), "then it asks for the section")
        pg.click("#filer-list .ftile.none"); pg.wait_for_timeout(300)
        pg.click("#toast .toast-act"); pg.wait_for_timeout(600)
        check(pg.locator("#d-chips .chip.sug").count() == 1, "Undo brings the suggestion back")
        pg.click("#d-chips .chip.sug .sug-no"); pg.wait_for_timeout(500)
        check(last(pg, "tag").get("op") == "remove" and pg.locator("#d-chips .chip.sug").count() == 0, "the chip's ✕ refuses it")
        pg.click("#d-chips .chip.edit"); pg.wait_for_timeout(300)
        check(pg.locator("#d-chips .chip.sug").count() == 0, "editing tags hides the suggestion")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        check(not errors, f"no script errors on a computer ({errors[:2]})")

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(800); to_boards(ph)
        ph.tap('.board[data-project="p"]'); ph.wait_for_timeout(800)
        ph.tap("#sort-head .seg button:has-text('Suggested')"); ph.wait_for_timeout(800)
        check(ph.locator("#feed .c-sug").count() == 3 and "Tap Add" in ph.inner_text("#sort-head"), "phone: the Suggested list shows, with a tap hint")
        shot(ph, "phone-suggested")
        ph.locator("#feed .card:has-text('Note 2') .c-sug .c-guess:not(.c-no)").tap(); ph.wait_for_timeout(500)
        check(last(ph, "tag").get("op") == "confirm" and ph.locator("#feed .card").count() == 2, "phone: Add files the note")
        widths = ph.eval_on_selector_all("#feed .c-sug", "(c) => c.map((x) => x.getBoundingClientRect().right)")
        check(max(widths) <= 412, "phone: the chips fit on the card")
        check(not perr, f"phone: no script errors ({perr[:2]})")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
