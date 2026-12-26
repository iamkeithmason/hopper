"""The Library (HOP-121, 25 Dec 2026): saved designs browsed by feel, type and colour, the third place on the
Projects | Notes | Library switch. The Feel shelf gives each feel two gallery windows of one size, Type and Colour; a
window opens the feel's page, whose Type | Colour switch and filters (Where; Hue and Tone; illustration and photos,
loaded only when asked) narrow it. The Type shelf lists styles by family and each opens its page; the Colour shelf
groups palettes by hue or by feel. A save opens a sheet: picture, how it feels, its type, its palette with colours to
copy, and saves like it. Keith's own choice of feels goes as set_feels, with Undo putting Hopper's back. Back walks out
of the sheet, the page, then the Library; a note opened from the sheet returns to it. A search typed there shows notes.
Every save in the fixture is made up.

Run:  python3 tests/library_check.py   (needs Playwright and Chrome or Chromium)
      LIBRARY_SHOTS=dir saves screenshots at phone and desktop width, light and dark.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("LIBRARY_SHOTS")
FEELS = [["Old-world", "Aged paper and old letterforms."], ["Crafted", "The hand shows."], ["Quiet", "Space and few colours."],
         ["Precise", "Grids and even strokes."], ["Mystical", "Dark grounds and ritual."]]
STYLES = ["oldstyle", "nouveau", "humanist", "grotesque", "blackletter", "mono"]
WHERE = ["Specimens", "Brand", "Print", "Websites", "Apps"]
HUES = [("red", "#b23a2e"), ("green", "#3f7a52"), ("beige", "#d8c4a4"), ("blue", "#2d62a8"), ("black", "#17151a")]
IMG = lambda c, i: "data:image/svg+xml;utf8," + f"<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='400' height='300' fill='{c.replace('#', '%23')}'/><text x='24' y='180' font-size='90' fill='white'>Ag{i}</text></svg>"
nid = lambda i: f"{i:08d}-1111-4111-8111-111111111111"


def save(i, **over):
    f, (hue, hexa) = i % 5, HUES[(i * 2) % 5]
    return {"id": f"s{i}", "note": nid(i), "title": f"Made-up save {i}", "at": "2026-12-01", "where": WHERE[i % 5], "summary": f"A specimen, number {i}.",
            "feels": [FEELS[f][0]] + ([FEELS[(f + 1) % 5][0]] if i % 3 == 0 else []), "sorted": True, "mine": False,
            "styles": [STYLES[i % 6]] + ([STYLES[(i + 1) % 6]] if i % 5 == 0 else []),
            "palette": [[hexa, 60], ["#f4efe6", 25], ["#c98a3a", 15]], "key": hexa, "hue": hue, "light": 20 + i % 50, "hues": [hue, "beige"],
            "tones": ["Dark" if hue == "black" else "Earthy"], "image": IMG(hexa, i), "fonts": [["Madeupface", "low"]], **over}


SAVES = [save(i) for i in range(1, 81)]
SAVES.append(save(81, id="none1", feels=[], sorted=False, title="Unsorted save", image=None))
PICTURES = [save(100 + i, id=f"pic{i}", where="Illustration", styles=[], image=None, title=f"Made-up picture {i}") for i in range(3)]
DATA = {"feels": [{"name": n, "description": d} for n, d in FEELS], "saves": SAVES, "pictures": PICTURES}
DETAIL = {"summary": "A specimen sheet.", "picture": {"url": IMG("#b23a2e", 0), "width": 400, "height": 300},
          "palette": [{"hex": "#b23a2e", "name": "brick red", "role": "ground", "share": 60}, {"hex": "#f4efe6", "name": "paper", "role": "type", "share": 25}],
          "colour_notes": "One ink on paper.", "borrow": "1. Set one word large. 2. Keep to one ink.",
          "type": {"classes": ["old-style serif"], "order": "One word leads.", "notes": None, "families": [{"name": "Madeupface", "confidence": "low"}]}}

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const LIB = %s, DETAIL = %s;
window.__sent = []; window.__fail = null;
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {};
  if (b.action !== "event") window.__sent.push(b);
  if (window.__fail === b.action) return new Response(JSON.stringify({ error: "No luck" }), { status: 500 });
  const note = (id) => ({ id, locked: false, title: "Made-up note", body: "Words", format: "text", created_at: "2026-12-01T10:00:00Z", tags: [], links: [], images: [], cover: [] });
  if (b.action === "projects") r = { projects: [{ id: "p1", name: "Essays", notes: 3, cover: [] }], all: { notes: 3, cover: [] }, boards: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed" || b.action === "search") r = { notes: b.offset ? [] : [note("%s")] };
  else if (b.action === "library") r = b.pictures ? { feels: LIB.feels, saves: LIB.pictures } : { feels: LIB.feels, saves: LIB.saves };
  else if (b.action === "library_save") { const s = [...LIB.saves, ...LIB.pictures].find((x) => x.id === b.id); r = { save: { id: s.id, note: s.note, ...(LIB.details?.[s.id] || DETAIL) } }; }
  else if (b.action === "library_pages") r = { pages: LIB.pages || [] };
  else if (b.action === "library_page") { const p = (LIB.pages || []).find((x) => x.id === b.id); r = { page: { id: p.id, parts: p.parts.map((x) => x.big || x.src), phone: p.phone || null, clip: p.film || null, summary: p.summary, ...(p.read || {}) } }; }
  else if (b.action === "set_feels") r = { ok: true, feels: b.feels, mine: !b.undo };
  else if (b.action === "note") r = { note: note(b.id), related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


def chrome():
    for p in ("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/opt/pw-browsers/chromium",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
        if os.path.isfile(p):
            return p
    return None


def serve(data=DATA):
    """The real app over the fake API, on a local port."""
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    stub = STUB % (json.dumps(data), json.dumps(DETAIL), nid(900))
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: stub, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/", tmp


def main():
    srv, url, _ = serve()
    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for name, vp, scheme in (("phone", (390, 844), "light"), ("desktop", (1440, 900), "light"), ("phone-dark", (390, 844), "dark"), ("desktop-dark", (1440, 900), "dark")):
            phone = name.startswith("phone")
            ctx = b.new_context(viewport={"width": vp[0], "height": vp[1]}, color_scheme=scheme, reduced_motion="reduce",
                                has_touch=phone, device_scale_factor=2 if SHOTS else 1)
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(600)
            sent = lambda a: [x for x in pg.evaluate("() => window.__sent") if x["action"] == a]
            def shot(f):
                if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.wait_for_timeout(250); pg.screenshot(path=os.path.join(SHOTS, f"library-{f}-{name}.png"))
            def fits(where):
                wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
                txt = pg.inner_text("#library") + pg.inner_text("#ls-body")
                check(not wide and not re.search(r"\b(null|undefined|NaN)\b", txt), f"{name}: {where} fits, with no stray words")
            tab = lambda t: pg.locator(f'#lib-shelves button:has-text("{t}")')
            pressed = lambda: pg.locator('#lib-shelves button[aria-pressed="true"]').inner_text()
            y = lambda: pg.evaluate("() => Math.round(scrollY)")

            pg.locator("#notes-head .home-switch button:has-text('Library')").click(); pg.wait_for_timeout(400)
            check(pg.is_visible("#library") and not pg.is_visible("#feed") and not pg.is_visible("#view-banner"), f"{name}: the switch opens the Library")
            check(pressed() == "Feel" and y() == 0, f"{name}: it opens on Feel, at the top")
            wins = pg.locator(".lib-feels .lib-win")
            check(pg.locator(".lib-feels section").count() == 5 and wins.count() == 10, f"{name}: each feel has a Type and a Colour window")
            sizes = pg.eval_on_selector_all(".lib-feels .lib-pane", "ps => [...new Set(ps.map(p => Math.round(p.offsetWidth) + 'x' + Math.round(p.offsetHeight)))]")
            check(len(sizes) == 1, f"{name}: every window is one size ({sizes})")
            gaps = pg.eval_on_selector_all(".lib-feels .lib-pane", "ps => ps.filter(p => [...p.children].reduce((a, c) => a + c.offsetWidth * c.offsetHeight, 0) < 0.97 * p.offsetWidth * p.offsetHeight).length")
            check(gaps == 0, f"{name}: pictures and palettes fill their windows ({gaps} with gaps)")
            sw = pg.locator("#library .home-switch").bounding_box()
            if phone:
                bar = pg.locator("#lbar").bounding_box()
                check(sw["y"] + sw["height"] <= bar["y"] and bar["y"] - sw["y"] - sw["height"] < 20 and sw["x"] + sw["width"] > 360, f"{name}: the switch sits just above the bar, at the right")
                check("Library" in pg.inner_text("#lb-where"), f"{name}: the bar says Library")
            fits("the Feel shelf"); shot("feel")

            # A feel's page
            pg.evaluate("() => scrollTo(0, 300)"); pg.wait_for_timeout(100); was = y()
            pg.evaluate("() => document.querySelector('[data-feel=\"Quiet\"] .lib-win:nth-child(2)').click()"); pg.wait_for_timeout(300)
            check(pg.inner_text(".lib-lead h2") == "Quiet" and "Space and few colours." in pg.inner_text(".lib-lead"), f"{name}: a window opens its feel")
            check(pg.locator('.lib-dock .seg button[aria-pressed="true"]').inner_text().startswith("Colour") and pg.locator(".lib-wall .lib-pal").count() > 0, f"{name}: on the side that was tapped")
            check(y() == 0, f"{name}: the page starts at the top")
            if phone:
                check(not pg.is_visible("#library .home-switch") and pg.locator(".lib-dock .lib-back").bounding_box()["y"] > 700, f"{name}: Back and Type | Colour sit by the thumb")
                check(pg.inner_text("#lb-where") == "Quiet", f"{name}: the bar names the feel")
            check(not sent("library")[1:], f"{name}: pictures are not fetched until asked for")
            n = pg.locator(".lib-pal").count()
            pg.locator('.lib-chips .bk-pill:has-text("Illustration and photos")').click(); pg.wait_for_timeout(300)
            check(sent("library")[-1].get("pictures") is True and pg.locator(".lib-pal").count() > n, f"{name}: Illustration and photos adds them")
            pg.locator('[aria-label="Hue"] .bk-pill').first.click(); pg.wait_for_timeout(200)
            on = pg.locator('[aria-label="Hue"] .bk-pill[aria-pressed="true"]')
            check(on.count() == 1 and int(on.locator(".n").inner_text()) == pg.locator(".lib-pal").count(), f"{name}: a hue's count is what it shows")
            check(pg.evaluate("() => document.activeElement?.getAttribute('aria-pressed')") == "true", f"{name}: focus stays on the filter")
            fits("a feel's colours"); shot("feel-colour")
            pg.locator('.lib-dock .seg button:has-text("Type")').click(); pg.wait_for_timeout(200)
            leads = pg.eval_on_selector_all(".lib-grid .lib-tile", "ts => ts.length")
            check(leads > 0, f"{name}: Type | Colour switches in place")
            fits("a feel's type"); shot("feel-type")

            # The sheet
            pg.locator(".lib-grid .lib-tile").first.click(); pg.wait_for_timeout(400)
            body = pg.inner_text("#ls-body")
            check(pg.is_visible("#library-sheet") and all(t in body for t in ("How it feels", "The type", "May be Madeupface.", "How to borrow it", "Brick red", "Pairs that read", "Palettes close to this one")), f"{name}: a save shows its type, palette and pairs")
            check(pg.locator("#ls-body .lib-sect:has-text('How to borrow it') p").count() == 2, f"{name}: each borrowing note has its line")
            fits("the sheet"); shot("save")
            sid = pg.evaluate("() => history.state.save")
            pg.locator("#ls-body .linkish:has-text('Change')").click(); pg.wait_for_timeout(100)
            for chosen in pg.locator("#ls-feels .bk-pill[aria-pressed='true']").all_inner_texts():
                pg.locator(f'#ls-feels [data-feel="{re.sub(chr(10) + ".*|[0-9]", "", chosen).strip()}"]').click()
            pg.locator('#ls-feels [data-feel="Mystical"]').click(); pg.locator('#ls-feels [data-feel="Old-world"]').click(); pg.locator('#ls-feels [data-feel="Crafted"]').click()
            pg.locator('#ls-feels [data-feel="Precise"]').click()
            check(pg.locator("#ls-feels .bk-pill[aria-pressed='true']").count() == 3, f"{name}: three feels at most")
            shot("change")
            pg.locator("#ls-body .lib-go .primary").click(); pg.wait_for_timeout(200)
            check(sent("set_feels")[-1] == {"action": "set_feels", "id": sid, "feels": ["Mystical", "Old-world", "Crafted"]}, f"{name}: the first tapped leads ({sent('set_feels')[-1:]})")
            check("Mystical, with some old-world and crafted" in pg.inner_text("#ls-body") and "Your choice" in pg.inner_text("#ls-body"), f"{name}: the sheet says it is Keith's choice")
            pg.locator("#toast .toast-act").click(); pg.wait_for_timeout(200)
            check(sent("set_feels")[-1].get("undo") is True and "Your choice" not in pg.inner_text("#ls-body"), f"{name}: Undo puts Hopper's back")
            pg.evaluate("() => { window.__fail = 'set_feels'; }")
            pg.locator("#ls-body .linkish:has-text('Change')").click(); pg.locator('#ls-feels .bk-pill[aria-pressed="false"]').first.click()
            before = pg.evaluate("() => history.state.save"); pg.locator("#ls-body .lib-go .primary").click(); pg.wait_for_timeout(200)
            check("Your choice" not in pg.inner_text("#ls-body") and "No luck" in pg.inner_text("#toast"), f"{name}: a choice that didn't save is put back, and says so")
            pg.evaluate("() => { window.__fail = null; }")

            # A note from the sheet, and the way back
            pg.locator("#ls-body .primary:has-text('Open note')").click(); pg.wait_for_timeout(600)
            check(pg.is_visible("#detail") and pg.is_hidden("#library-sheet"), f"{name}: Open note opens the note")
            pg.go_back(); pg.wait_for_timeout(600)
            check(pg.is_hidden("#detail") and pg.is_visible("#library-sheet") and pg.evaluate("() => history.state.save") == before, f"{name}: Back returns to the save")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
            check(pg.is_hidden("#library-sheet") and pg.inner_text(".lib-lead h2") == "Quiet", f"{name}: Escape closes the sheet onto its page")
            check(pg.evaluate("() => document.activeElement?.dataset.save") == before, f"{name}: focus returns to the save's tile")
            pg.go_back(); pg.wait_for_timeout(400)
            check(pg.locator(".lib-feels").count() == 1 and abs(y() - was) < 3, f"{name}: Back returns to the shelf where it was ({was} to {y()})")

            # Type and Colour shelves
            pg.evaluate("() => scrollTo(0, 0)"); tab("Type").click(); pg.wait_for_timeout(200)
            check(pressed() == "Type" and pg.locator(".lib-group h3").all_inner_texts() == ["Serif", "Sans", "Historic", "Machine"], f"{name}: styles by family, empty ones left out")
            fits("the Type shelf"); shot("type")
            pg.locator('[data-style="oldstyle"]').click(); pg.wait_for_timeout(200)
            check(pg.inner_text(".lib-lead h2") == "Old-style serif" and ", in support" in pg.inner_text(".lib-grid"), f"{name}: a style's page says which only support")
            shot("style")
            pg.locator(".lib-back").click(); pg.wait_for_timeout(200)
            tab("Colour").click(); pg.wait_for_timeout(200)
            check("Red" in pg.locator(".lib-group h3").first.inner_text() and pg.locator(".lib-group").first.locator(".lib-pal").count() == 12, f"{name}: palettes by hue, twelve each")
            pg.locator(".lib-group").first.locator(".lib-more").click(); pg.wait_for_timeout(100)
            check(pg.locator(".lib-group").first.locator(".lib-pal").count() > 12, f"{name}: Show all opens a group")
            fits("the Colour shelf"); shot("colour")
            pg.locator('.lib-tools .seg button:has-text("By feel")').click(); pg.wait_for_timeout(100)
            check("Old-world" in pg.locator(".lib-group h3").first.inner_text(), f"{name}: or by feel")
            pg.locator(".lib-pal").first.click(); pg.wait_for_timeout(300)
            check("How the colours work" in pg.inner_text("#ls-body") and "Type saved in colours like these" in pg.inner_text("#ls-body"), f"{name}: a palette's sheet leads with colour")
            shot("palette")
            pg.click("#ls-close"); pg.wait_for_timeout(300)
            check(pg.is_hidden("#library-sheet") and pressed() == "Colour", f"{name}: ✕ closes the sheet")

            # A reload keeps the place; leaving
            pg.reload(); pg.wait_for_timeout(700)
            check(pg.is_visible("#library") and pressed() == "Colour", f"{name}: a reload stays on the shelf")
            tab("Feel").click(); pg.wait_for_timeout(200)
            pg.locator(".lib-loose .linkish").click(); pg.wait_for_timeout(200)
            check(pg.inner_text(".lib-lead h2") == "No feel yet" and pg.locator(".lib-grid .lib-tile").count() == 1, f"{name}: saves with no feel have a page")
            pg.locator(".lib-back").click(); pg.wait_for_timeout(200)
            pg.locator("#library .home-switch button:has-text('Notes')").click(); pg.wait_for_timeout(500)
            check(pg.is_hidden("#library") and pg.is_visible("#feed .card"), f"{name}: Notes leaves the Library")
            pg.locator("#feed .card").first.click(); pg.wait_for_timeout(500); pg.go_back(); pg.wait_for_timeout(500)
            check(pg.is_hidden("#library") and pg.is_hidden("#detail"), f"{name}: a note opened from Notes returns to Notes")
            pg.go_back(); pg.wait_for_timeout(500)
            check(pg.is_visible("#library"), f"{name}: Back once more returns to the Library")
            pg.locator("#library .home-switch button:has-text('Projects')").click(); pg.wait_for_timeout(400)
            check(pg.is_visible("#boards") and pg.is_hidden("#library"), f"{name}: Projects leaves it too")
            pg.locator("#boards .home-switch button:has-text('Library')").click(); pg.wait_for_timeout(400)
            if phone:
                pg.click("#lb-open"); pg.wait_for_timeout(300)
                check(pg.locator("#nav-sheet .ns-row:has-text('Library')").count() == 1, f"{name}: the navigation sheet lists it")
                pg.fill("#ns-q", "kiln"); pg.keyboard.press("Enter")
            else:
                pg.fill("#q", "kiln")
            pg.wait_for_timeout(1000)
            check(pg.is_hidden("#library") and pg.is_visible("#feed .card"), f"{name}: a search shows its notes")

            # Nothing to show yet, and a failed load
            pg.goto(url); pg.wait_for_timeout(500); pg.evaluate("() => { window.__fail = 'library'; }")
            pg.locator("#notes-head .home-switch button:has-text('Library')").click(); pg.wait_for_timeout(300)
            check("Couldn't load the Library" in pg.inner_text("#lib-body"), f"{name}: a failed load says so")
            pg.evaluate("() => { window.__fail = null; }"); pg.locator("#lib-body .lib-more").click(); pg.wait_for_timeout(300)
            check(pg.locator(".lib-feels").count() == 1, f"{name}: Try again loads it")
            check(not errors, f"{name}: no script errors ({errors[:2]})")
            ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
