"""Filter notes (HOP-65): by site, how they arrived and what they hold.

Checks that the sheet opens from the header on a computer and from the bar's sheet on a phone, offers each choice with
its count, keeps one pick a group, recounts on each pick, finds a site by name, and that Show turns the picks into
chips on a search that carries the project it was opened from, loads in pages, and gives way when a chip is tapped off.
Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/filter_check.py      (FILTER_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

SHOTS = os.environ.get("FILTER_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PROJECTS = [{ id: "l", name: "Lurûn", notes: 712, topics: 0, description: "", last_activity: "2026-12-07", pinned: false, cover: [] }];
const fakeCard = (i) => ({ id: String(i).padStart(8, "0") + "-0000-0000-0000-000000000000", locked: false, title: "Note " + i, excerpt: "Some words for note " + i, format: "note", created_at: new Date(Date.UTC(2026, 11, 7) - i * 36e5).toISOString(), projects: [], image: null });
const SITES = [["pinterest", "Pinterest", 668], ["wp.com", "wp.com", 147], ["substack", "Substack", 41], ["artstation", "ArtStation", 32], ["x", "X", 32], ["amazon", "Amazon", 31],
  ["newadvent.org", "newadvent.org", 24], ["youtube", "YouTube", 19], ["bible.com", "bible.com", 7], ["figma", "Figma", 7]];
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  const chips = (b.chips || []).map((c) => c.raw === undefined ? c : { t: "word", v: c.raw, label: c.raw }), has = (t) => chips.some((c) => c.t === t);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 1804, cover: [] }, boards: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : [1, 2, 3, 4, 5, 6].map((i) => fakeCard(i)) };
  else if (b.action === "filters") { const k = has("site") ? 0.5 : 1;
    r = { chips, total: has("site") ? 130 : 1804, site: SITES.map(([v, label, count]) => ({ t: "site", v, label, count })),
      route: [["share", "Shared from my phone", 112], ["mcp", "Saved by Claude", 691], ["keep-import", "From Google Keep", 1509]].map(([v, label, n]) => ({ t: "route", v, label, count: n * k })),
      holds: [["video", "Video", 28], ["set", "Several pictures", 42], ["link", "Link", 1586], ["note", "Words only", 922]].map(([v, label, n]) => ({ t: "holds", v, label, count: n * k })) }; }
  else if (b.action === "search") { const at = b.offset || 0, all = 130, n = b.limit || all;
    r = { notes: Array.from({ length: Math.min(n, all - at) }, (_, i) => fakeCard(at + i + 1)), next: at + n < all ? at + n : null, chips, total: all, narrow: at ? undefined : [] }; }
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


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

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for w, h in ((390, 844), (1440, 900)):
            phone = w < 700
            for scheme in ("light", "dark"):
                pg = b.new_page(viewport={"width": w, "height": h}, color_scheme=scheme, device_scale_factor=2 if SHOTS else 1)
                errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(url); pg.wait_for_selector("#feed .card"); pg.wait_for_timeout(400)
                last = lambda a: pg.evaluate(f"CALLS.filter((c) => c.action === '{a}').at(-1)")
                def open_sheet():
                    if phone: pg.click("#lb-open"); pg.wait_for_timeout(300); pg.click(".ns-row:has-text('Filter notes')")
                    else: pg.click("#filter-btn")
                    pg.wait_for_timeout(500)
                # from inside a project, so the filter carries it
                if phone: pg.click("#lb-open"); pg.wait_for_timeout(300); pg.click(".ns-row:has-text('Lurûn')")
                else: pg.click("#notes-head .home-switch button:has-text('Projects')"); pg.wait_for_timeout(400); pg.click("#boards-grid button:has-text('Lurûn'), #boards-grid .board:has-text('Lurûn')")
                pg.wait_for_timeout(500)
                open_sheet()
                check(pg.inner_text("#fl-head") == "Filter Lurûn" and [c["t"] for c in last("filters")["chips"]] == ["project"], f"{w}: the sheet filters the project it was opened from")
                check(pg.locator(".fl-group").count() == 3 and pg.locator("[data-group=site] .qchip").count() == 8, f"{w}: three groups, with the eight commonest sites")
                pg.fill("#fl-find", "fig"); pg.wait_for_timeout(100)
                check(pg.locator("[data-group=site] .qchip").all_inner_texts() == ["Figma\n7"], f"{w}: a site can be found by name")
                pg.fill("#fl-find", ""); pg.click("[data-group=site] .qchip:has-text('Substack')"); pg.wait_for_timeout(300)
                pg.click("[data-group=site] .qchip:has-text('Pinterest')"); pg.wait_for_timeout(300)
                check(pg.locator("[aria-pressed=true]", has_text="Pinterest").count() == 1 and [c.get("v") for c in last("filters")["chips"]] == ["l", "pinterest"], f"{w}: one site at a time, and each pick recounts")
                pg.click("[data-group=route] .qchip:has-text('Claude')"); pg.wait_for_timeout(300)
                check(pg.inner_text("#fl-go") == "Show 130 notes", f"{w}: the button says how many notes are left")
                if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"filter-{w}-{scheme}.png"))
                check(pg.evaluate("document.scrollingElement.scrollWidth <= document.documentElement.clientWidth"), f"{w}: nothing scrolls sideways")
                pg.click("#fl-go"); pg.wait_for_timeout(700)
                s = pg.evaluate("CALLS.find((c) => c.action === 'search')")
                check([c["t"] for c in s["chips"]] == ["project", "site", "route"] and s["limit"] == 60, f"{w}: Show searches with the picks as chips, a page at a time")
                chips = "#lb-narrow .qchip:not(.sugg):not(.filter)" if phone else "#q-chips .qchip"
                check(pg.locator(chips).count() == 3 and "130 notes" in pg.inner_text("#status"), f"{w}: the chips show, with the whole count ({pg.inner_text('#status')})")
                if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"filtered-{w}-{scheme}.png"))
                for _ in range(6):
                    pg.evaluate("window.scrollTo(0, innerWidth < 700 ? 0 : document.scrollingElement.scrollHeight)"); pg.wait_for_timeout(350)
                ids = pg.eval_on_selector_all("#feed .card", "(e) => e.map((x) => x.dataset.id)")
                check(len(ids) == 130 and len(set(ids)) == 130, f"{w}: scrolling brings every page, once ({len(ids)})")
                pg.evaluate("window.scrollTo(0, innerWidth < 700 ? document.scrollingElement.scrollHeight : 0)"); pg.wait_for_timeout(400)
                pg.locator(chips).last.click(); pg.wait_for_timeout(500)
                check([c["t"] for c in last("search")["chips"]] == ["project", "site"], f"{w}: tapping a chip takes that filter off")
                (pg.click("#lb-narrow .qchip.filter") if phone else pg.click("#filter-btn")); pg.wait_for_timeout(500)
                check(pg.locator("[data-group=site] [aria-pressed=true]").count() == 1, f"{w}: opened again, the sheet knows what's picked")
                n = pg.evaluate("CALLS.length"); pg.click("#fl-go"); pg.wait_for_timeout(300)
                check(pg.is_hidden("#filter-sheet") and pg.evaluate("CALLS.length") == n, f"{w}: showing without a change just closes it")
                check(not errors, f"{w}: no script errors ({errors})")
                pg.close()
        b.close()

    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
