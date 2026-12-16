"""Look back (HOP-19, 10 Dec 2026; Keith chose the tile before Books): a daily round of old notes, one at a time.

Checks that the Look back tile leads Hopper's own boards with a line from the first note waiting and how many wait;
that it opens a sheet showing one note at a time with how far through the round Keith is; that a passage is set as a
page with the book it is from and his why-saved line; that Keep (bottom left on a phone, by the left thumb) sends the
note away and says when it comes back, with Undo putting it back in front; that Forget moves it to the Bin; that the
arrow keys answer (left keeps, right forgets) and a swipe on a phone moves the card towards the button it means; that
the round ends with "Done for today" under a riso tick (overcut: Hopper blue with the tick knocked out, over a pink plate out of register) and the tile then shows it; and that the phone's navigation sheet lists Look back.
Runs the real app against a fake API in headless Chrome.
Run:  python3 tests/look_back_check.py      (LOOK_SHOTS=dir to save screenshots)
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("LOOK_SHOTS")

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const PIC = (n) => ({ image: "/icon-" + (n % 2 ? 192 : 512) + ".png" });
const PROJECTS = [
  { id: "l", name: "Lurûn", notes: 692, topics: 25, sections: 25, description: "Worldbuilding.", cover: [PIC(1), PIC(2), PIC(3)] },
  { id: "e", name: "Essays", notes: 274, topics: 22, description: "Essays.", cover: [PIC(2)] },
].map((p) => ({ ...p, last_activity: "2026-12-08", pinned: false }));
const ROUND = [
  { id: "r1", locked: false, title: null, display_title: "The old road ran", format: "quote", passage: true, created_at: "2017-03-30T10:00:00Z",
    text: "The old road ran along the ridge, and from it you could see the whole of the valley laid out like a map.\\n\\nNo one used it now but the drovers, and they only in autumn.",
    work: { title: "A Book of Roads", author: "Ann Example" }, why_saved: "for the opening of chapter two", kept_before: 0, more: false },
  { id: "r2", locked: false, title: "Traditional longhouse plans", format: "bookmark", passage: false, created_at: "2019-05-02T10:00:00Z",
    image: "/icon-512.png", host: "example.org", text: "Floor plans and sections of a timber longhouse.", kept_before: 1 },
  { id: "r3", locked: false, title: null, display_title: "Notes for the talk", format: "list", passage: false, created_at: "2016-01-12T10:00:00Z",
    list_items: [{ text: "Open with the map", checked: true }, { text: "Three examples", checked: false }], kept_before: 0 },
  { id: "r4", locked: false, title: "Pages 41 to 43", format: "image", passage: true, created_at: "2024-11-02T10:00:00Z",
    text: "It was the custom of the house to keep the fire lit through the winter, whatever the cost.", work: { title: "Winter Houses", author: null }, kept_before: 0 },
];
window.LB = { answers: {} };
const counts = () => { const a = Object.values(window.LB.answers); const left = ROUND.filter((n) => !window.LB.answers[n.id]).length;
  return { day: "2026-12-10", total: ROUND.length, left, kept: a.filter((x) => x === "keep").length, forgot: a.filter((x) => x === "forget").length }; };
const tile = () => { const c = counts(); const first = ROUND.find((n) => !window.LB.answers[n.id]); return { ...c, line: first ? (first.text || first.title).slice(0, 120) : null }; };
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: PROJECTS, all: { notes: 2591 }, boards: [{ key: "app", name: "App screens", notes: 40, cover: [PIC(1)] }],
    books: { count: 12, cover: [] }, look_back: tile() };
  else if (b.action === "status") r = { steps: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "look_back") r = { ...counts(), notes: ROUND.filter((n) => !window.LB.answers[n.id]) };
  else if (b.action === "look_back_answer") {
    if (b.answer === "undo") delete window.LB.answers[b.id]; else window.LB.answers[b.id] = b.answer;
    r = { ok: true, ...counts() };
  }
  else if (b.action === "note") r = { note: { id: b.id, locked: false, title: "A note", body: "Words", format: "note", created_at: "2017-03-30T10:00:00Z", tags: [], images: [], links: [] }, related: [] };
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


SWIPE = """([dx]) => {
  const c = document.querySelector('.rv-card'); const r = c.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + 80;
  const ev = (type, cx) => c.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', clientX: cx, clientY: y, bubbles: true }));
  ev('pointerdown', x); for (let i = 1; i <= 6; i++) ev('pointermove', x + (dx * i) / 6); ev('pointerup', x + dx);
}"""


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
        if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, f"look-{name}.png"))
    answers = lambda pg: pg.evaluate("window.CALLS.filter((c) => c.action === 'look_back_answer').map((c) => c.id + ':' + c.answer)")
    current = lambda pg: pg.get_attribute(".rv-card", "data-id")

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))

        # ---- computer ----
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(900); to_boards(pg)
        kinds = pg.eval_on_selector_all("#kinds-grid > .board", "(s) => s.map((x) => x.dataset.kind)")
        check(kinds[:2] == ["look-back", "books"], f"Look back leads Hopper's own boards, before Books ({kinds})")
        tile = pg.inner_text('.board[data-kind="look-back"]')
        check("The old road ran" in tile and "4 notes from before" in tile.lower(), f"the tile shows a line from the first note and how many wait ({tile!r})")
        shot(pg, "desktop-home")

        pg.click('.board[data-kind="look-back"]'); pg.wait_for_timeout(500)
        check(pg.is_visible("#review-sheet") and current(pg) == "r1", "the tile opens today's round at its first note")
        check(pg.inner_text("#rv-count").lower() == "1 of 4", f"the sheet says how far through ({pg.inner_text('#rv-count')!r})")
        card = pg.inner_text(".rv-card")
        check(pg.locator(".rv-card.passage").count() == 1 and "A Book of Roads" in card and "Ann Example" in card,
              "a passage is set as a page with the book it's from")
        check("for the opening of chapter two" in card and "saved march 2017" in card.lower(),
              f"it carries the why-saved line and when it was saved ({card[:80]!r})")
        fam = pg.evaluate("getComputedStyle(document.querySelector('.rv-card.passage .rv-text')).fontFamily")
        check("Fraunces" in fam, f"a passage reads in Fraunces ({fam})")
        body = pg.inner_text("#review-sheet")
        check("null" not in body and "undefined" not in body, "no null or undefined text")
        shot(pg, "desktop-passage")

        pg.click("#rv-keep"); pg.wait_for_timeout(700)
        check(answers(pg) == ["r1:keep"] and current(pg) == "r2", "Keep answers and moves to the next note")
        check("Kept · back in 4 weeks" in pg.inner_text("#toast"), f"Keep says when it comes back ({pg.inner_text('#toast')!r})")
        check(pg.locator(".rv-card .rv-img").count() == 1 and "example.org" in pg.inner_text(".rv-card"), "a link shows its picture and site")
        shot(pg, "desktop-link")
        pg.click("#toast .toast-act"); pg.wait_for_timeout(500)
        check(answers(pg)[-1] == "r1:undo" and current(pg) == "r1", "Undo puts the kept note back in front")

        pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(600)
        check(answers(pg)[-1] == "r1:keep" and current(pg) == "r2", "the left arrow keeps")
        pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(600)
        check(answers(pg)[-1] == "r2:forget" and "Moved to the Bin" in pg.inner_text("#toast"), "the right arrow forgets, into the Bin")
        check(current(pg) == "r3" and pg.locator(".rv-card .rv-list li").count() == 2, "a list shows its items")
        pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(600)
        pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(700)
        end = pg.inner_text("#rv-stage")
        check("Done for today" in end and "3 kept" in end and "1 in the Bin" in end, f"the round ends with what was done ({end!r})")
        check(pg.is_hidden("#rv-actions"), "no answer buttons once the round is done")
        check(pg.locator(".rv-end .riso-tick svg").count() == 1, "the done screen shows the riso tick (overcut)")
        shot(pg, "desktop-done")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
        tile = pg.inner_text('.board[data-kind="look-back"]')
        check(pg.locator('.board[data-kind="look-back"] .riso-tick').count() == 1, "the finished tile carries the riso tick")
        check(pg.is_hidden("#review-sheet") and "done today" in tile.lower(), f"closing returns to the boards, the tile says done ({tile!r})")
        check(not errors, f"no script errors on a computer ({errors[:2]})")
        pg.close()

        # ---- phone ----
        ph = b.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        perr = []; ph.on("pageerror", lambda e: perr.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(900); to_boards(ph)
        ph.evaluate("window.LB.answers = {}")
        ph.reload(); ph.wait_for_timeout(900)
        ph.evaluate("window.LB.answers = {}")
        first = ph.eval_on_selector_all("#kinds-grid > .board", "(s) => s.map((x) => x.dataset.kind)")
        check(first[:1] == ["look-back"], f"phone: Look back leads the shelf by the bar ({first})")
        shot(ph, "phone-home")
        ph.click("#lb-open"); ph.wait_for_timeout(500)
        check("Look back" in ph.inner_text("#nav-sheet") if ph.locator("#nav-sheet").count() else "Look back" in ph.inner_text("body"),
              "phone: the navigation sheet lists Look back")
        ph.keyboard.press("Escape"); ph.wait_for_timeout(300)
        ph.goto(url); ph.wait_for_timeout(900); to_boards(ph)
        ph.click('.board[data-kind="look-back"]'); ph.wait_for_timeout(600)
        keep, forget = ph.locator("#rv-keep").bounding_box(), ph.locator("#rv-forget").bounding_box()
        check(keep["x"] < 60 and keep["y"] > 700 and forget["x"] > keep["x"] + keep["width"], f"phone: Keep is bottom left, Forget away to the right ({keep}, {forget})")
        check(ph.evaluate("document.documentElement.scrollWidth <= innerWidth"), "phone: nothing widens the page")
        shot(ph, "phone-passage")
        ph.evaluate(SWIPE, [-160]); ph.wait_for_timeout(700)
        check(answers(ph)[-1:] == ["r1:keep"] and current(ph) == "r2", f"phone: a swipe left keeps ({answers(ph)})")
        ph.evaluate(SWIPE, [30]); ph.wait_for_timeout(400)
        check(current(ph) == "r2" and answers(ph)[-1] == "r1:keep", "phone: a short drag answers nothing")
        ph.evaluate(SWIPE, [160]); ph.wait_for_timeout(700)
        check(answers(ph)[-1] == "r2:forget", "phone: a swipe right forgets")
        shot(ph, "phone-list")
        ph.click("#rv-open"); ph.wait_for_timeout(700)
        check(ph.is_hidden("#review-sheet") and "/n/r3" in ph.url, f"phone: Open note closes the round and opens the note ({ph.url})")
        check(not perr, f"no script errors on a phone ({perr[:2]})")
        b.close()

    srv.shutdown()
    if failures:
        print(f"\n{len(failures)} check(s) failed"); sys.exit(1)
    print("\nAll look back checks passed")


if __name__ == "__main__":
    main()
