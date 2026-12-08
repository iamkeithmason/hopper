"""Stacks (HOP-85): the feed's Free / Stacked switch and book stack cards, against a fake API in headless Chrome.

Checks:
  1. Free is the default: the feed asks for no stacks and shows no stack cards.
  2. On a computer the switch ends the project row; picking Stacked asks the feed for stacks, places each stack card
     among the notes by its newest note's date, keeps the choice after a reload, and the phone bar says "· Stacked".
  3. A cover carries the title without its subtitle (Title size past 20 letters) and the author only when there is one;
     no "null" or "undefined" text anywhere.
  4. A stack of several notes opens as a board of its notes under a banner with its small cover, title and count;
     Back to notes returns to the stacked feed. A stack of one note opens that note.
  5. On a phone the switch sits in the navigation sheet, and picking it closes the sheet.

Run:  python3 tests/stack_check.py   (needs Playwright and Chrome or Chromium). STACK_SHOTS=dir saves screenshots.
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const day = (i) => new Date(Date.UTC(2026, 11, 4) - i * 86400e3).toISOString();
const NOTES = Array.from({ length: 30 }, (_, i) => ({ id: "00000000-0000-0000-0000-" + String(i).padStart(12, "0"),
  created_at: day(i * 2), format: "note", title: "Note " + i, excerpt: "body ".repeat(8), projects: [] }));
const STACKS = [
  { key: "lordoftherings", title: "The Lord of the Rings", author: null, book: false, notes: 8, pages: 0, newest: day(5), note_id: null },
  { key: "twilightofthegodlings", title: "Twilight of the Godlings: The Shadowy Beginnings of Britain's Supernatural Beings", author: "Francis Young", book: true, notes: 1, pages: 4, newest: day(1), note_id: "11111111-0000-0000-0000-000000000001" },
];
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {};
  if (b.action === "projects") r = { projects: [{ id: "22222222-0000-0000-0000-000000000001", name: "Stromata", notes: 3 }] };
  else if (b.action === "feed") {
    const n = b.pinned ? [] : NOTES.filter((x) => !b.before || x.created_at < b.before).slice(0, b.limit);
    r = { notes: n };
    if (b.stacked && !b.pinned) r.stacks = STACKS;
  } else if (b.action === "stack") r = { stack: STACKS[0], notes: NOTES.slice(0, 3).map((x) => ({ ...x, id: x.id.replace(/^0/, "9"), title: "In the stack " + x.title })) };
  else if (b.action === "note") r = { note: { id: b.id, locked: false, title: "Book pages", body: "", tags: [], links: [], images: [], created_at: day(1) }, related: [] };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


def chrome():
    for p in ("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
        if os.path.exists(p):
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
    shots = os.environ.get("STACK_SHOTS")

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    feeds = "CALLS.filter((c) => c.action === 'feed' && !c.pinned)"
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())

        # ---- computer ----
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        pg.click(".home-switch button:has-text('Notes') >> visible=true"); pg.wait_for_timeout(600)  # Hopper opens on the boards; the switch belongs to the feed
        check(not pg.evaluate(f"{feeds}.some((c) => c.stacked)") and pg.locator("#feed .card.stack").count() == 0,
              "Free is the default: no stacks asked for or shown")
        seg = pg.locator("#notes-stack .seg button")
        check(seg.count() == 2 and seg.nth(0).get_attribute("aria-pressed") == "true" and pg.is_hidden("#pills"),
              "every note: the switch sits in the head row, which replaces the pill row (8 Dec 2026), Free pressed")
        seg.nth(1).click(); pg.wait_for_timeout(800)
        check(pg.evaluate(f"{feeds}.at(-1).stacked === true"), "Stacked asks the feed for stacks")
        check(pg.locator("#feed .card.stack").count() == 2, "two stack cards on the board")
        order = pg.evaluate("[...document.querySelectorAll('#feed .card')].sort((a, b) => a.dataset.seq - b.dataset.seq).map((c) => c.dataset.stack || c.dataset.id.slice(-2))")
        check(order[:5] == ["00", "twilightofthegodlings", "01", "02", "lordoftherings"], f"stacks sit by their newest note's date ({order[:5]})")
        tw = pg.locator('#feed .card.stack[data-stack="twilightofthegodlings"]')
        check(tw.locator(".cover .t").inner_text() == "Twilight of the Godlings", "the cover drops the subtitle")
        check("long" in (tw.locator(".cover .t").get_attribute("class") or ""), "a title past 20 letters is set at Title size")
        check(tw.locator(".cover .a").inner_text().lower() == "francis young", "the author shows when known")
        check(tw.locator(".stack-meta").inner_text() == "4 pages" and "one" in (tw.get_attribute("class") or ""), "a one-note stack counts pages and shows one edge")
        lr = pg.locator('#feed .card.stack[data-stack="lordoftherings"]')
        check(lr.locator(".cover .a").count() == 0 and lr.locator(".stack-meta").inner_text() == "8 notes", "no author line when none is known; 8 notes")
        body = pg.inner_text("body")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        if shots: os.makedirs(shots, exist_ok=True); pg.screenshot(path=os.path.join(shots, "desktop-stacked.png"))

        pg.reload(); pg.wait_for_timeout(800)
        pg.click(".home-switch button:has-text('Notes') >> visible=true"); pg.wait_for_timeout(600)
        check(pg.evaluate(f"{feeds}.at(-1).stacked === true") and pg.locator("#feed .card.stack").count() == 2, "Stacked is kept after a reload")

        lr = pg.locator('#feed .card.stack[data-stack="lordoftherings"]')
        lr.click(); pg.wait_for_timeout(700)
        check(pg.evaluate("CALLS.at(-1).action === 'stack' && CALLS.at(-1).key === 'lordoftherings'") or pg.evaluate("CALLS.some((c) => c.action === 'stack')"), "a stack of several notes asks for its notes")
        check(not pg.locator("#view-banner").is_hidden() and "The Lord of the Rings" in pg.inner_text("#view-title")
              and "8 notes" in pg.inner_text("#view-title") and pg.locator("#view-title .cover.small").count() == 1, "the banner shows its small cover, title and count")
        check(pg.locator("#feed .card").count() == 3 and pg.locator("#feed .card.stack").count() == 0, "the board shows the stack's notes")
        check(pg.locator("#pinned-wrap").is_hidden(), "no Pinned row inside a stack")
        if shots: pg.screenshot(path=os.path.join(shots, "desktop-open-stack.png"))
        pg.click("#view-exit"); pg.wait_for_timeout(700)
        check(pg.locator("#view-banner").is_hidden() and pg.locator("#feed .card.stack").count() == 2, "Back to notes returns to the stacked feed")

        pg.locator('#feed .card.stack[data-stack="twilightofthegodlings"]').click(); pg.wait_for_timeout(700)
        check(pg.evaluate("CALLS.some((c) => c.action === 'note' && c.id === '11111111-0000-0000-0000-000000000001')"), "a one-note stack opens that note")
        check(not errors, f"no page errors on a computer {errors[:1]}")
        ctx.close()

        # ---- phone ----
        ctx = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)
        pg.click("#lb-open"); pg.wait_for_timeout(300)
        seg = pg.locator("#ns-list .ns-seg .seg button")
        check(seg.count() == 2, "the phone's navigation sheet has the switch")
        if shots: pg.screenshot(path=os.path.join(shots, "phone-sheet.png"))
        seg.nth(1).click(); pg.wait_for_timeout(800)
        check(pg.locator("#nav-sheet").is_hidden(), "picking it closes the sheet")
        check(pg.locator("#feed .card.stack").count() == 2 and "Stacked" in pg.inner_text("#lb-where"), "phone feed stacks, and the bar says so")
        if shots: pg.screenshot(path=os.path.join(shots, "phone-stacked.png"))
        check(not errors, f"no page errors on a phone {errors[:1]}")
        ctx.close()
        b.close()
    srv.shutdown()
    print(f"\n{'All passed' if not failures else str(len(failures)) + ' failed'}")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
