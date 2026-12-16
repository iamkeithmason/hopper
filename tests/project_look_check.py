"""Project inks and icons (8 Dec 2026, Keith picked "A · Overprint").

Checks that every project prints its icon in its ink (the light shape in the ink, the outline in the text's colour)
on the boards home, the project pills, a note's project chip, the phone's bar and navigation sheet; that a project
with nothing to show yet gets its icon large on a halftone of its ink; that a project not given a look yet still gets
one from its name; and that the icon by a project's name (computer) or "Ink and icon for …" (phone) opens a sheet where
a picked ink or icon saves at once (style_project), searching finds icons by their words, and Let Hopper choose asks
again (auto). Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/project_look_check.py      (LOOK_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from project_delete_check import STUB as BASE, chrome  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("LOOK_SHOTS")

STUB = BASE.replace(
    # The icon list is a plain file the app fetches; only API calls go to the fake.
    'window.fetch = async (url, o) => {', 'const realFetch = window.fetch.bind(window);\nwindow.fetch = async (url, o) => {\n  if (!o?.body) return realFetch(url, o);', 1).replace(
    '].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false }));',
    '].map((p) => ({ ...p, last_activity: "2026-12-07", pinned: false, ink: { l: "purple", e: "burgundy", i: "flat-gold" }[p.id] ?? null,'
    ' icon: { l: "castle-turret", e: "pen-nib", i: "archive" }[p.id] ?? null }));', 1).replace(
    'else if (b.action === "tag") r = { ok: true };',
    'else if (b.action === "tag") r = { ok: true };\n'
    '  else if (b.action === "style_project") { const p = PROJECTS.find((x) => x.id === b.project_id);'
    ' if (b.auto) Object.assign(p, { ink: "teal", icon: "compass" }); else { if (b.ink) p.ink = b.ink; if (b.icon) p.icon = b.icon; }'
    ' r = { project: { id: p.id, ink: p.ink, icon: p.icon } }; }', 1)
assert "realFetch" in STUB and "style_project" in STUB and 'ink: { l: "purple"' in STUB, "the base stub changed; update this check"



def to_boards(pg):
    """Hopper opens on every note (15 Dec 2026); the project boards are a tap on the Projects | Notes switch."""
    pg.locator("#notes-head .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(500)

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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"project-look-{name}.png"))
    # The icon an element shows: its file, its ink, and whether both plates drew.
    look = """(sel) => { const s = document.querySelector(sel); if (!s) return null;
      const [f, l] = s.querySelectorAll('use'); const r = s.getBoundingClientRect();
      return { href: f?.getAttribute('href'), ink: getComputedStyle(f).fill, line: getComputedStyle(l).fill, colour: getComputedStyle(s).color,
               w: Math.round(r.width), drawn: f?.getBBox?.().width > 0 && l?.getBBox?.().width > 0 }; }"""
    riso = lambda pg, key: pg.evaluate(f"""() => {{ const d = document.createElement('i'); d.style.color = 'var(--riso-{key})'; document.body.append(d);
      const c = getComputedStyle(d).color; d.remove(); return c; }}""")

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for scheme in ("light", "dark"):
            pg = b.new_page(viewport={"width": 1440, "height": 900}, color_scheme=scheme)
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            calls = lambda a: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{a}')")
            pg.goto(url); pg.wait_for_timeout(1200); to_boards(pg)
            lur = pg.evaluate(look, '.board[data-project="l"] .b-name .pi')
            check(bool(lur) and lur["href"] == "/icons/ph/castle-turret.svg#f" and lur["ink"] == riso(pg, "purple") and lur["drawn"],
                  f"{scheme}: Lurûn's board prints a castle turret in purple, both plates drawn ({lur})")
            check(bool(lur) and lur["line"] == lur["colour"], f"{scheme}: the outline takes the text's colour")
            none = pg.evaluate(look, '.board[data-project="o"] .b-name .pi')
            check(bool(none) and none["href"] == "/icons/ph/stack.svg#f" and none["ink"].startswith("rgb"), f"{scheme}: a project with no look yet still gets one ({none})")
            cov = pg.evaluate("""() => { const c = document.querySelector('.board[data-project="i"] .ink-cover'); if (!c) return null;
              const r = c.getBoundingClientRect(), i = c.querySelector('.pi').getBoundingClientRect(); return { cw: r.width, iw: i.width }; }""")
            check(bool(cov) and cov["iw"] > cov["cw"] * 0.3, f"{scheme}: Intruder, with nothing to show, gets its icon large on its ink ({cov})")
            shot(pg, f"boards-{scheme}")
            if scheme == "dark":
                check(not errors, f"dark: no script errors ({errors[:2]})"); pg.close(); continue

            pg.click('.board[data-project="l"]'); pg.wait_for_timeout(700)
            pill = pg.evaluate(look, '#pills button.on .pi')
            check(bool(pill) and "castle-turret" in pill["href"], f"the project's pill carries its icon ({pill})")
            head = pg.evaluate(look, '#ph-look .pi')
            check(bool(head) and head["w"] == 27, f"the icon by the project's name is set at the heading's size ({head})")
            shot(pg, "project")
            pg.click("#ph-look"); pg.wait_for_timeout(500)
            check(pg.is_visible("#look-sheet") and pg.inner_text("#lk-name") == "Lurûn", "the icon by the name opens Ink and icon")
            check(pg.locator(".lk-ink").count() == 16 and pg.locator('.lk-ink[aria-checked="true"]').get_attribute("aria-label") == "Purple",
                  "16 inks, Purple chosen")
            check(pg.locator(".lk-icon.on").get_attribute("aria-label") == "castle turret", "the project's icon is chosen in the grid")
            shot(pg, "sheet")
            pg.click('.lk-ink[aria-label="Teal"]'); pg.wait_for_timeout(500)
            check(calls("style_project")[-1:] == [{"action": "style_project", "project_id": "l", "ink": "teal"}], "picking an ink saves it")
            check(pg.evaluate(look, '#pills button.on .pi')["ink"] == riso(pg, "teal"), "the pill reprints in the new ink at once")
            pg.fill("#lk-q", "ship"); pg.wait_for_timeout(700)
            found = pg.evaluate("() => [...document.querySelectorAll('.lk-icon')].map((b) => b.getAttribute('aria-label'))")
            check("boat" in found or "sailboat" in found, f"searching 'ship' finds boats by their words ({found[:6]})")
            pg.fill("#lk-q", "zzqx"); pg.wait_for_timeout(500)
            check(pg.is_visible("#lk-none"), "a search with no icons says so")
            pg.fill("#lk-q", "sailboat"); pg.wait_for_timeout(500)
            pg.click('.lk-icon[aria-label="sailboat"]'); pg.wait_for_timeout(500)
            check(calls("style_project")[-1] == {"action": "style_project", "project_id": "l", "icon": "sailboat"}, "picking an icon saves it")
            check("sailboat" in pg.evaluate(look, '#ph-look .pi')["href"], "the heading's icon changes at once")
            pg.click("#lk-auto"); pg.wait_for_timeout(500)
            check(calls("style_project")[-1] == {"action": "style_project", "project_id": "l", "auto": True}, "Let Hopper choose asks again")
            check("compass" in pg.evaluate(look, '#lk-big .pi')["href"], "Hopper's new pick shows in the sheet")
            pg.click("#look-sheet [data-close]:has-text('Done')"); pg.wait_for_timeout(400)
            check(pg.is_hidden("#look-sheet"), "Done closes the sheet")
            check(not errors, f"no script errors on a computer ({errors[:2]})")
            pg.close()

        # ---- phone ----
        ph = b.new_page(viewport={"width": 412, "height": 892}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(1000); to_boards(ph)
        ph.tap('.board[data-project="e"]'); ph.wait_for_timeout(700)
        bar = ph.evaluate(look, '#lb-where .pi')
        check(bool(bar) and "pen-nib" in bar["href"], f"phone: the bar names the project with its icon ({bar})")
        ph.tap("#lb-open"); ph.wait_for_timeout(500)
        rows = ph.evaluate("() => [...document.querySelectorAll('#ns-list .ns-row')].filter((r) => r.querySelector('.pi')).map((r) => r.textContent.trim())")
        check(any(r.startswith("Lurûn") for r in rows) and any(r.startswith("Essays") for r in rows), f"phone: projects in the sheet carry their icons ({rows[:4]})")
        shot(ph, "phone-sheet")
        ph.locator("#ns-list .ns-row:has-text('Ink and icon for Essays')").tap(); ph.wait_for_timeout(500)
        check(ph.is_visible("#look-sheet") and ph.inner_text("#lk-name") == "Essays", "phone: Ink and icon for Essays… opens the sheet")
        shot(ph, "phone-look")
        w = ph.evaluate("() => document.documentElement.scrollWidth")
        check(w <= 412, f"phone: the sheet doesn't widen the page ({w}px)")
        ph.tap("#look-sheet [data-close]:has-text('Done')"); ph.wait_for_timeout(400)
        check(not perr, f"phone: no script errors ({perr[:2]})")
        ph.close()

        # A note's chips (computer): the project chip carries the project's icon.
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        pg.goto(url); pg.wait_for_timeout(900); to_boards(pg)
        pg.click('.board[data-project="l"]'); pg.wait_for_timeout(700)
        pg.click(".feed .card"); pg.wait_for_timeout(900)
        chip = pg.evaluate(look, "#d-chips .chip .pi")
        check(bool(chip) and "castle-turret" in chip["href"], f"a note's project chip carries the project's icon ({chip})")
        shot(pg, "note")
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
