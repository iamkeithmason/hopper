"""The Library's Pages shelf (HOP-122): captured pages by section, opening on every kind side by side, or by site. A kind's
page narrows by light or dark ground. A section opens large, with previous and next, and leads to its place in the page.
A site plays a steady scroll with a timeline that jumps between its sections, on desktop and phone captures. Back walks
out of each step. A page whose sections aren't named, or whose capture a pop-up covers, is still under By site.
Every page in the fixture is made up.

Run:  python3 tests/library_pages_check.py   (needs Playwright and Chrome or Chromium)
      PAGES_SHOTS=dir saves screenshots at phone and desktop width, light and dark.
"""
import os, re, sys
from concurrent.futures import ProcessPoolExecutor

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from library_check import DATA, chrome, nid, serve

SHOTS = os.environ.get("PAGES_SHOTS")
BANDS = [("header", "#ffffff", 100), ("hero", "#2d62a8", 800), ("features", "#f4efe6", 1200), ("pricing", "#d8c4a4", 900), ("quotes", "#17151a", 700), ("faq", "#ffffff", 900), ("footer", "#2a2a2a", 500)]


def page(i, drop=(), **over):
    """A page of coloured bands, each a section."""
    secs, svg, y = [], "", 0
    for kind, colour, h in BANDS:
        if kind in drop: continue
        svg += f"<rect y='{y}' width='1440' height='{h}' fill='{colour}'/><text x='80' y='{y + 90}' font-size='70' fill='%23999'>{kind} {i}</text>".replace("#", "%23")
        secs.append({"kind": kind, "name": f"Made-up {kind} {i}", "top": y, "bottom": y + h, "dark": kind in ("quotes", "footer"), "leftover": False}); y += h
    src = f"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='1440' height='{y}'>{svg}</svg>"
    return {"id": f"p{i}", "note": nid(i), "url": f"https://example{i}.com/", "name": f"example{i}.com", "at": "2026-12-01", "summary": f"A made-up page, number {i}.",
            "height": y, "parts": [{"src": src, "w": 1440, "h": y}], "key": "#2d62a8", "unusable": False, "sections": secs, "phone": src,
            "read": {"palette": [{"hex": "#2d62a8", "share": 60}, {"hex": "#f4efe6", "share": 40}], "type": "One sans.", "borrow": "1. Use bands. 2. Keep a rhythm."}, **over}


PAGES = [page(1), page(2, drop=("quotes",)), page(3), page(4, drop=("header", "faq")), page(5, sections=[], phone=None), page(6, unusable=True, name="covered.example.com")]
PAGES[0]["sections"][1]["leftover"] = True
# Four pages of one site, one on a subdomain, saved in no order; their only section is running text.
one = [{"kind": "text", "name": "Made-up words", "top": 0, "bottom": 800, "dark": False, "leftover": False}]
SITE = [page(7, url="https://many.example.org/work/big-job/", name="many.example.org/work/big-job", sections=one), page(8, url="https://www.many.example.org", name="many.example.org", sections=one),
        page(9, url="https://labs.many.example.org/", name="labs.many.example.org", sections=one), page(10, url="https://many.example.org/about", name="many.example.org/about", sections=one)]
PAGES += SITE


def run(view):
    name, w, h, scheme = view
    out, phone = [], name.startswith("phone")
    check = lambda ok, msg: out.append((bool(ok), f"{name}: {msg}"))
    srv, url, _ = serve({**DATA, "pages": PAGES})
    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        ctx = b.new_context(viewport={"width": w, "height": h}, color_scheme=scheme, reduced_motion="reduce", has_touch=phone, device_scale_factor=2 if SHOTS else 1)
        ctx.set_default_timeout(4000)
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        sent = lambda a: [x for x in pg.evaluate("() => window.__sent") if x["action"] == a]
        def shot(f):
            if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(SHOTS, f"pages-{f}-{name}.png"))
        def fits(where):
            wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
            check(not wide and not re.search(r"\b(null|undefined|NaN)\b", pg.inner_text("#library") + pg.inner_text("#section-sheet")), f"{where} fits, with no stray words")
        top = lambda: pg.evaluate("() => document.querySelector('#pg-view').scrollTop")
        pg.goto(url); pg.wait_for_timeout(500)
        pg.locator("#notes-head .home-switch button:has-text('Library')").click(); pg.wait_for_timeout(300)
        check(not sent("library_pages"), "saved pages are not fetched until asked for")
        pg.locator('#lib-shelves button:has-text("Pages")').click(); pg.wait_for_timeout(400)

        # By section
        groups = pg.eval_on_selector_all(".lib-group", "gs => gs.map(g => g.dataset.kind)")
        check(groups == ["hero", "header", "features", "pricing", "quotes", "faq", "footer", "text"], f"it opens on sections, a row for each kind ({groups})")
        check("example1.com" not in pg.inner_text('[data-kind="hero"]') and pg.locator('[data-kind="hero"] .pg-sec').count() == 3, "a section with a notice over it comes last, and three show")
        check("covered" not in pg.inner_text("#lib-body"), "a covered page lends no sections")
        ok = pg.evaluate("""() => { const c = document.querySelector('[data-kind="quotes"] .pg-cut'), r = c.getBoundingClientRect(), i = c.querySelector('img').getBoundingClientRect();
          return Math.abs((r.top - i.top) / i.width * 1440 - 3000) < 6 && Math.abs(r.height / r.width - 700 / 1440) < .01; }""")
        check(ok, "a tile shows exactly its own part of the page")
        fits("the shelf"); shot("sections")
        pg.locator('[data-kind="hero"] .pg-all').click(); pg.wait_for_timeout(250)
        check(pg.inner_text(".lib-lead h2") == "Heroes" and pg.locator(".pg-cols .pg-sec").count() == 4, "See all opens the kind")
        check("4 sections from 4 pages" in pg.inner_text(".lib-lead"), "and says how many")
        fits("a kind"); shot("kind")

        # One section
        pg.locator(".pg-cols .pg-sec").first.click(); pg.wait_for_timeout(300)
        first = pg.inner_text("#ss-title")
        check(pg.is_visible("#section-sheet") and pg.inner_text("#ss-count") == "1 of 4", "a section opens large, with its place in the row")
        pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(150)
        check(pg.inner_text("#ss-title") != first and pg.inner_text("#ss-count") == "2 of 4", "the arrow keys turn to the next")
        pg.click("#ss-prev"); pg.wait_for_timeout(150)
        check(pg.inner_text("#ss-title") == first, "and the buttons go back")
        fits("the section"); shot("section")
        sid = pg.evaluate("() => history.state.section")
        pg.locator("#ss-acts button:has-text('Open note')").click(); pg.wait_for_timeout(500)
        check(pg.is_visible("#detail") and pg.is_hidden("#section-sheet"), "Open note opens the note")
        pg.go_back(); pg.wait_for_timeout(500)
        check(pg.is_visible("#section-sheet") and pg.evaluate("() => history.state.section") == sid, "Back returns to the section")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        check(pg.is_hidden("#section-sheet") and pg.evaluate("() => document.activeElement?.dataset.section") == sid, "Escape closes it, and focus returns to its tile")
        pg.go_back(); pg.wait_for_timeout(300)
        pg.locator('[data-kind="quotes"] .pg-sec').first.click(); pg.wait_for_timeout(250)
        pg.locator("#ss-acts button:has-text('See it in the page')").click(); pg.wait_for_timeout(500)
        k = pg.evaluate("() => document.querySelector('#pg-view').clientWidth / 1440")
        check(pg.is_hidden("#section-sheet") and pg.inner_text(".pg-now").startswith("Made-up quotes") and abs(top() - 3000 * k) < 3, f"See it in the page lands on it ({top()})")

        # One page
        box = pg.evaluate("() => ['.pg-frame', '.pg-view', '.pg-ctl', '.pg-long img'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.width, r.bottom]; })")
        check(abs(box[0][0] - box[1][0]) < 1 and abs(box[3][0] - box[1][0]) < 1, f"the page fills its frame ({box[0][0]:.0f}, {box[1][0]:.0f}, {box[3][0]:.0f})")
        check(box[2][1] <= h - (100 if phone else 0), f"the timeline and controls are on the first screen ({box[2][1]:.0f} of {h})")
        check("How to borrow it" in pg.inner_text(".pg-facts") and pg.locator(".pg-line button").count() == 7, "the page shows what to borrow, and a timeline of its sections")
        pair = pg.evaluate("() => [...document.querySelectorAll('.pg-lead .lib-acts > *')].map((b) => { const c = getComputedStyle(b); return [Math.round(b.getBoundingClientRect().height), c.borderTopLeftRadius, c.fontSize, c.fontWeight]; })")
        check(len(pair) == 2 and pair[0] == pair[1], f"Open note and Visit the site are one shape and size ({pair})")
        pg.locator(".pg-line button").nth(3).click(); pg.wait_for_timeout(150)
        check(pg.inner_text(".pg-now").startswith("Made-up pricing") and abs(top() - 2100 * k) < 3, "the timeline jumps")
        pg.locator(".pg-line button").last.click(); pg.wait_for_timeout(150)
        check(pg.inner_text(".pg-now").startswith("Made-up footer"), "to the last section too")
        pg.evaluate("() => scrollTo(0, 0)"); fits("a page"); shot("site")
        pg.click("#pg-play"); pg.wait_for_timeout(1300); a = top(); pg.wait_for_timeout(400); c = top()
        check(a > 0 and c > a and pg.get_attribute("#pg-play", "aria-label") == "Pause", f"play scrolls from the top, steadily ({a:.0f}, {c:.0f})")
        pg.click("#pg-play"); a = top(); pg.wait_for_timeout(250)
        check(top() == a, "and pauses")
        pg.locator(".pg-dev button:has-text('Phone')").click(); pg.wait_for_timeout(200)
        check(pg.is_visible(".pg-phone") and pg.is_hidden(".pg-line") and pg.is_hidden("#pg-play"), "Phone shows the phone capture")
        pg.locator(".pg-dev button:has-text('Desktop')").click(); pg.wait_for_timeout(200)
        check(pg.is_visible(".pg-line") and pg.locator(".pg-long img").count() == 1, "and Desktop brings the page back")
        pg.locator(".pg-under .pg-sec").nth(2).click(); pg.wait_for_timeout(250)
        pg.locator("#ss-acts button:has-text('See it in the page')").click(); pg.wait_for_timeout(250)
        check(pg.inner_text(".pg-now").startswith("Made-up features"), "a section listed below jumps the page above")
        pg.go_back(); pg.wait_for_timeout(400)
        check(pg.locator('[data-kind="hero"]').count() == 1, "Back returns to the shelf")

        # By site
        pg.locator(".lib-tools .seg button:has-text('By site')").click(); pg.wait_for_timeout(250)
        names = pg.locator(".pg-site .lib-t").all_inner_texts()
        check(len(names) == 7 and names[-1] == "covered.example.com" and "Needs capturing again" in pg.locator(".pg-site").last.inner_text(), "By site lists every site, a covered one last")
        check("Sections not named yet" in pg.inner_text(".pg-sites"), "and says which wait for their sections")
        many = pg.locator('.pg-site:has-text("many.example.org")')
        check(many.count() == 1 and "4 pages · 4 sections" in many.inner_text() and many.locator(".pg-win").count() == 3, "pages of one site share one tile, a subdomain's too")
        fits("By site"); shot("sites")
        many.click(); pg.wait_for_timeout(400); tabs = pg.locator('[aria-label="Pages of this site"] button')
        check(tabs.all_inner_texts() == ["Home", "About", "Big job", "Labs"] and tabs.first.get_attribute("aria-pressed") == "true", f"it opens on the home page, the others beside it ({tabs.all_inner_texts()})")
        tabs.nth(2).click(); pg.wait_for_timeout(300)
        check(pg.inner_text(".lib-lead h2") == "many.example.org/work/big-job" and pg.evaluate("() => document.activeElement?.textContent") == "Big job", "another page takes its place, and keeps the focus")
        low = pg.evaluate("() => document.querySelector('.pg-ctl').getBoundingClientRect().bottom")
        check(low <= h - (100 if phone else 0), f"its controls stay on the first screen too ({low:.0f} of {h})")
        fits("a site of several pages"); shot("many")
        pg.go_back(); pg.wait_for_timeout(300)
        check(pg.locator(".pg-sites").count() == 1, "one Back returns to all sites")
        pg.locator('[data-site="p5"]').click(); pg.wait_for_timeout(400)
        check(pg.locator(".pg-line").count() == 0 and pg.inner_text(".pg-now") == "Whole page" and pg.locator(".pg-dev button").count() == 0, "a page with no sections still plays, with no empty controls")
        pg.locator(".lib-back").click(); pg.wait_for_timeout(250); pg.locator('[data-site="p6"]').click(); pg.wait_for_timeout(300)
        check(pg.is_visible(".pg-warn"), "a covered page says to capture it again")
        pg.reload(); pg.wait_for_timeout(700)
        check(pg.is_visible(".pg-warn"), "a reload stays on the page")
        pg.locator('#lib-shelves button:has-text("Feel")').click(); pg.wait_for_timeout(300)
        check(pg.locator(".lib-feels").count() == 1, "the other shelves still open from here")
        pg.reload(); pg.wait_for_timeout(500); pg.evaluate("() => { window.__fail = 'library_pages'; }")
        pg.locator('#lib-shelves button:has-text("Pages")').click(); pg.wait_for_timeout(300)
        check("Couldn't load your saved pages" in pg.inner_text("#lib-body"), "a failed load says so")
        pg.evaluate("() => { window.__fail = null; }"); pg.locator("#lib-body .lib-more").click(); pg.wait_for_timeout(300)
        check(pg.locator(".pg-sec").count() > 0, "Try again loads it")
        check(not errors, f"no script errors ({errors[:2]})")
        ctx.close()
        # With motion on, a page starts playing by itself; a touch of it takes over.
        pg = b.new_page(viewport={"width": w, "height": h}); pg.goto(url); pg.wait_for_timeout(400)
        pg.locator("#notes-head .home-switch button:has-text('Library')").click(); pg.locator('#lib-shelves button:has-text("Pages")').click(); pg.wait_for_timeout(300)
        pg.locator(".lib-tools .seg button:has-text('By site')").click(); pg.locator('[data-site="p1"]').click(); pg.wait_for_timeout(1300)
        check(pg.evaluate("() => document.querySelector('#pg-view').scrollTop") > 0, "a page starts its scroll by itself")
        pg.locator("#pg-view").dispatch_event("wheel"); pg.wait_for_timeout(100)
        check(pg.get_attribute("#pg-play", "aria-label") == "Play the scroll", "and stops when Keith scrolls it")
        b.close()
    srv.shutdown()
    return out


if __name__ == "__main__":
    views = [("phone", 390, 844, "light"), ("desktop", 1440, 900, "light"), ("phone-dark", 390, 844, "dark"), ("desktop-dark", 1440, 900, "dark")]
    with ProcessPoolExecutor(2) as pool: results = [r for out in pool.map(run, views) for r in out]
    for ok, msg in results: print(("PASS " if ok else "FAIL ") + msg)
    bad = sum(not ok for ok, _ in results)
    print(f"\n{bad} failed" if bad else "\nall passed")
    sys.exit(1 if bad else 0)
