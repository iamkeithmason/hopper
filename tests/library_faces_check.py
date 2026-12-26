"""The Library's free typefaces (HOP-121 stage 4, 26 Dec 2026): Type switches between styles and free typefaces; the
free page tries Keith's own words on every specimen, filters by feel and style, lists free ones beside the paid ones his
saves use, and where to find more; only faces near the screen are fetched. A style's and a feel's page offer a few, and a
save's sheet says what it is set in, free to use or with free ones like it. Every save in the fixture is made up.

Run:  python3 tests/library_faces_check.py   (needs Playwright and Chrome or Chromium)
      FACES_SHOTS=dir saves screenshots at phone and desktop width, light and dark.
"""
import os, re, sys

from playwright.sync_api import sync_playwright

import library_check as lc

SHOTS = os.environ.get("FACES_SHOTS")
SAVES = [lc.save(i, fonts=[]) for i in range(1, 41)]
SAVES += [lc.save(50, id="paid", where="Websites", title="A made-up studio", styles=["grotesque"], fonts=[["Sohne", "page"], ["Newsreader", "page"], ["Madeup Nova", "page"]]),
          lc.save(51, id="free", where="Apps", title="A made-up app", styles=["geometric"], fonts=[["Poppins", "medium"]]),
          lc.save(52, id="named", where="Specimens", title="Tolkienesque specimen", styles=["uncial"], feels=["Mystical"], fonts=[]),
          lc.save(53, id="none", where="Print", title="An unnamed poster", styles=["blackletter"], fonts=[]),
          lc.save(54, id="paid2", where="Websites", title="Another made-up studio", styles=["grotesque"], fonts=[["sohne-var", "page"]])]
SAVES += [lc.save(55, id="seen", where="Print", title="A checked poster", styles=["didone"], fonts=[["Canela", "low"]], lettering=[
    {"words": "Kiln", "label": "confirmed", "face": "Fraunces", "url": "https://fonts.google.com/specimen/Fraunces"},
    {"words": "Nocturne", "label": "lookalike", "face": "Cormorant Infant", "url": "https://fonts.google.com/specimen/Cormorant+Infant", "differs": "The t is taller."},
    {"words": "by hand", "label": "drawn"}, {"words": "Tiny", "label": "unknown", "evidence": "Too small to compare."}])]
DATA = {**lc.DATA, "saves": SAVES}


def main():
    srv, url, _ = lc.serve(DATA)
    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = lc.chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for name, vp, scheme in (("phone", (390, 844), "light"), ("desktop", (1440, 900), "light"), ("phone-dark", (390, 844), "dark"), ("desktop-dark", (1440, 900), "dark")):
            phone = name.startswith("phone")
            ctx = b.new_context(viewport={"width": vp[0], "height": vp[1]}, color_scheme=scheme, reduced_motion="reduce", has_touch=phone, device_scale_factor=2 if SHOTS else 1)
            pg = ctx.new_page()
            errors, fetched = [], []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("response", lambda r: "/faces/" in r.url and fetched.append((r.url.split("/")[-1], r.status)))
            def shot(f):
                if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(SHOTS, f"faces-{f}-{name}.png"))
            def fits(where):
                wide = pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1")
                txt = pg.inner_text("#library") + pg.inner_text("#ls-body")
                check(not wide and not re.search(r"\b(null|undefined|NaN)\b", txt), f"{name}: {where} fits, with no stray words")
            def sheet(sid, title="Free to use"):
                pg.evaluate("(id) => { history.pushState({ ...history.state, save: id, mode: 'type' }, '', '/'); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); }", sid)
                pg.wait_for_timeout(400)
                return pg.locator(f"#ls-body .lib-sect:has(h3:text-is('{title}'))")
            pg.goto(url); pg.wait_for_timeout(500)
            pg.locator("#notes-head .home-switch button:has-text('Library')").click(); pg.wait_for_timeout(400)
            pg.locator('#lib-shelves button:has-text("Type")').click(); pg.wait_for_timeout(200)
            check(not fetched, f"{name}: no typeface is fetched until it is shown")
            pg.locator('.lib-tools button:has-text("Free typefaces")').click(); pg.wait_for_timeout(700)
            check(pg.locator("#tf-list .tf-face").count() == 119 and pg.locator("#tf-list .tf-group").count() == 16, f"{name}: 119 free typefaces, by style")
            check(0 < len(fetched) < 60 and all(s == 200 for _, s in fetched), f"{name}: only those near the screen are fetched ({len(fetched)})")
            check(pg.evaluate("() => document.fonts.check('27px free-fraunces') && [...document.fonts].some(f => f.family.includes('fraunces') && f.status === 'loaded')"), f"{name}: a specimen is set in its own face")
            if phone: check(pg.inner_text("#lb-where") == "Free typefaces", f"{name}: the bar names the page")
            fits("the free page"); shot("free")
            pg.fill("#tf-words", "Kiln & Co"); pg.wait_for_timeout(100)
            check(set(pg.locator("#tf-list .tf-say").all_text_contents()) == {"Kiln & Co"}, f"{name}: your own words go on every specimen")
            pg.locator('[aria-label="Feel"] .bk-pill:has-text("Mystical")').click(); pg.wait_for_timeout(200)
            chip = pg.locator('[aria-label="Feel"] .bk-pill[aria-pressed="true"]')
            check(int(chip.locator(".n").inner_text()) == pg.locator("#tf-list .tf-face").count(), f"{name}: a feel's count is what it shows")
            check(pg.input_value("#tf-words") == "Kiln & Co" and pg.locator("#tf-list .tf-say").first.inner_text() == "Kiln & Co", f"{name}: a filter keeps the words")
            pg.locator('[aria-label="Style"] .bk-pill').first.click(); pg.wait_for_timeout(200)
            check(pg.locator("#tf-list .tf-group").count() == 1, f"{name}: a style narrows it to one group"); shot("filtered")
            pg.locator('.tf-lede .linkish:has-text("free instead of paid")').click(); pg.wait_for_timeout(500)
            top = pg.locator("#tf-swaps").bounding_box()["y"]
            check(-5 <= top < vp[1] * 0.6, f"{name}: the link goes to the paid ones ({top:.0f})")
            check([x.get_attribute("data-paid") for x in pg.locator(".tf-swap").all()] == ["Söhne", "Tolkienesque"], f"{name}: only paid ones the saves use, most used first")
            first = pg.locator(".tf-swap").first
            check("In 2 saves" in first.inner_text() and first.locator(".tf-face").count() == 2 and first.locator(".tf-say").first.inner_text() == "Söhne", f"{name}: each with free ones like it, set in its name")
            fits("free instead of paid"); shot("swaps")
            pg.locator("#tf-swaps .lib-more").click(); pg.wait_for_timeout(200)
            check(pg.locator(".tf-swap").count() > 40, f"{name}: Show more lists the rest")
            links = pg.eval_on_selector_all("#lib-body a", "as => as.map(a => [a.href, a.target, a.rel])")
            check(all(h.startswith("https://") and t == "_blank" and "noopener" in r for h, t, r in links), f"{name}: every link opens apart from Hopper")
            pg.locator('.lib-tools button:has-text("By style")').click(); pg.wait_for_timeout(200)

            pg.locator('[data-style="oldstyle"]').click(); pg.wait_for_timeout(300)
            check(pg.locator(".tf-few .tf-face").count() == 6 and "Free in this style" in pg.inner_text(".tf-few"), f"{name}: a style's page offers a few")
            pg.locator(".tf-few .pg-all").click(); pg.wait_for_timeout(300)
            check(pg.locator("#tf-list .tf-face").count() == 10 and pg.locator('[aria-label="Style"] .bk-pill[aria-pressed="true"]').count() == 1, f"{name}: See all opens the free page on that style")
            pg.go_back(); pg.wait_for_timeout(300)
            check(pg.inner_text(".lib-lead h2") == "Old-style serif", f"{name}: Back returns to the style")
            pg.locator('#lib-shelves button:has-text("Feel")').evaluate("b => b.click()"); pg.wait_for_timeout(200)
            pg.evaluate("() => document.querySelector('[data-feel=\"Quiet\"] .lib-win').click()"); pg.wait_for_timeout(300)
            check("Free typefaces that feel quiet" in pg.inner_text(".tf-few"), f"{name}: so does a feel's page")
            pg.locator(".tf-few").scroll_into_view_if_needed(); fits("a feel's page"); shot("feel")

            box = sheet("paid"); txt = box.inner_text()
            check(all(t in txt for t in ("Set in Söhne.", "Paid", "Free ones like it:", "Set in Newsreader. Free to use.", "Set in Madeup Nova.", "doesn't know where")), f"{name}: a page's sheet names its typefaces, paid, free and unknown")
            check("May be" not in txt and "isn't named" not in txt, f"{name}: with no guessing")
            box.scroll_into_view_if_needed(); fits("the sheet"); shot("sheet")
            check("May be Poppins. Free to use." in sheet("free").inner_text(), f"{name}: a guess is said as one")
            box = sheet("seen", "The typeface"); txt = box.inner_text()
            check(all(t in txt for t in ("“Kiln” is set in Fraunces, checked against the picture. Free to use.", "“Nocturne” looks like Cormorant Infant, which is free, but it isn't the same face. The t is taller.", "“by hand” is drawn by hand", "“Tiny” is not identified. Too small to compare.")), f"{name}: checked lettering says confirmed, lookalike, drawn or unknown")
            check(box.locator('.tf-checked a[href^="https://fonts.google.com/specimen/"]').count() == 2 and "isn't named" not in txt, f"{name}: with a link to each face"); shot("checked")
            check("This is Tolkienesque." in sheet("named").inner_text(), f"{name}: a specimen's own name is used")
            box = sheet("none")
            check("isn't named" in box.inner_text() and box.locator(".tf-face").count() == 3, f"{name}: an unnamed face gets three in its style")
            check(all(s == 200 for _, s in fetched), f"{name}: every specimen's file is there")
            check(not errors, f"{name}: no script errors ({errors[:2]})")
            ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
