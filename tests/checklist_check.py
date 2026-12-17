"""Checklists (HOP-97, 10 Dec 2026): make a checklist and tick it, as in Google Keep.

Checks that + offers Checklist (a menu on a computer, a sheet on a phone) and opens the capture sheet as a list, that
Enter adds the next item and the save sends the items; that a checklist's card shows its first items still to do and
how many are ticked; that in an open checklist a tick sinks the item into the ticked group and saves the whole list,
unticking puts it back where it was, Enter splits an item, Backspace on an empty one removes it, and the ticked group
folds away; that choosing List for a note turns its lines into items (bullets dropped), and leaving List turns the items
back into lines; and that a binned checklist can't be ticked.
Runs the real app against a fake API in headless Chrome, like pin_check.py.
Run:  python3 tests/checklist_check.py   (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, json, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pin_check import chrome

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Notes open at /n/<uuid>, so the fake notes have real-looking ids.
SHOP, TEXT, BIN = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
const base = { tags: [], images: [], links: [], created_at: "2026-12-10T10:00:00Z", locked: false };
window.NOTES = {
  "11111111-1111-4111-8111-111111111111": { ...base, id: "11111111-1111-4111-8111-111111111111", title: "Shopping", body: null, format: "list",
          list_items: [{ text: "Milk", checked: false }, { text: "Eggs", checked: true }, { text: "Bread", checked: false }] },
  "22222222-2222-4222-8222-222222222222": { ...base, id: "22222222-2222-4222-8222-222222222222", title: "Packing", body: "- Socks\\n* Charger\\n\\n[ ] Passport", format: "note", list_items: null },
  "33333333-3333-4333-8333-333333333333": { ...base, id: "33333333-3333-4333-8333-333333333333", title: "Old list", body: null, format: "list", deleted_at: "2026-12-09T10:00:00Z",
          list_items: [{ text: "Gone", checked: false }] },
};
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "feed") r = { notes: [{ id: "11111111-1111-4111-8111-111111111111", title: "Shopping", format: "list", created_at: "2026-12-10T10:00:00Z", projects: [],
      list: { items: ["Milk", "Bread", "Butter", "Jam", "Tea", "Rice", "Oats", "Salt"], more: 3, ticked: 2 } }] };
  else if (b.action === "note") r = { note: JSON.parse(JSON.stringify(window.NOTES[b.id])), related: [] };
  else if (b.action === "update") { Object.assign(window.NOTES[b.id], b); r = { note: { id: b.id, edited_at: "2026-12-10T10:05:00Z" } }; }
  else if (b.action === "capture") r = { id: "new1", created_at: "2026-12-10T10:06:00Z" };
  else if (b.action === "topics") r = { topics: [] };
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
    shots = os.environ.get("CHECKLIST_SHOTS")

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)
    calls = lambda pg, action: pg.evaluate(f"() => CALLS.filter((c) => c.action === '{action}')")
    texts = lambda pg, sel: pg.eval_on_selector_all(sel, "els => els.map((e) => e.value)")

    def open_note(pg, nid):
        pg.evaluate(f"() => {{ history.pushState({{}}, '', '/n/{nid}'); dispatchEvent(new PopStateEvent('popstate')); }}")
        pg.wait_for_timeout(900)

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)

        # + on a computer: Checklist opens the capture sheet as a list.
        pg.click("#new-btn"); pg.wait_for_timeout(300)
        check(pg.is_visible("#nm-list"), "+ offers Checklist")
        pg.click("#nm-list"); pg.wait_for_timeout(400)
        check(pg.is_visible("#c-checklist .cl-text") and pg.is_hidden("#c-note"), "the capture sheet opens as a checklist")
        check(pg.evaluate("() => document.activeElement?.classList.contains('cl-text')"), "the first item takes the cursor")
        pg.keyboard.type("Milk"); pg.keyboard.press("Enter"); pg.keyboard.type("Eggs"); pg.keyboard.press("Enter"); pg.keyboard.type("Bread")
        got = texts(pg, "#c-checklist .cl-text")
        check(got == ["Milk", "Eggs", "Bread"], f"Enter adds the next item {got}")
        pg.fill("#c-title", "Shopping")
        if shots: pg.screenshot(path=os.path.join(shots, "capture-desktop.png"))
        pg.click("#capture-save"); pg.wait_for_timeout(500)
        cap = calls(pg, "capture")
        check(len(cap) == 1 and [i["text"] for i in cap[0].get("list_items", [])] == ["Milk", "Eggs", "Bread"]
              and cap[0].get("text") == "", "the save sends the items, and no text")
        check(pg.is_hidden("#capture"), "the sheet closes after saving")
        # Checklist toggled off in the sheet: the items come back as lines.
        pg.click("#new-btn"); pg.wait_for_timeout(300); pg.click("#nm-list"); pg.wait_for_timeout(300)
        pg.keyboard.type("One"); pg.keyboard.press("Enter"); pg.keyboard.type("Two")
        pg.click("label:has(#c-list)"); pg.wait_for_timeout(200)
        check(pg.is_visible("#c-note") and pg.input_value("#c-note") == "One\nTwo", "turning Checklist off makes the items lines")
        pg.click("#capture-save"); pg.wait_for_timeout(300)  # closing saves it (HOP-103)

        # The card shows the first items still to do, then how many more and how many ticked.
        if pg.is_visible("#boards .home-switch button:has-text('Notes')"):
            pg.click("#boards .home-switch button:has-text('Notes')")
        pg.wait_for_timeout(1200)
        card = f"#feed .card[data-id='{SHOP}']"
        check(pg.locator(f"{card} .c-list li").count() == 8, "a checklist's card shows its first eight items")
        check("3 more · 2 ticked" in (pg.text_content(f"{card} .c-list-more") or ""), "and says how many more and how many ticked")
        if shots: pg.screenshot(path=os.path.join(shots, "card-desktop.png"))

        # An open checklist: tick, untick, Enter, Backspace, fold.
        open_note(pg, SHOP)
        open_rows = "#d-body .cl-list:not(.cl-ticked) .cl-text"
        check(texts(pg, open_rows) == ["Milk", "Bread"], "items to do come first, in order")
        check(texts(pg, "#d-body .cl-ticked .cl-text") == ["Eggs"], "ticked items sit in their own group")
        check("1 ticked item" in pg.text_content("#d-body .cl-done-head"), "the group says how many are ticked")
        if shots: pg.screenshot(path=os.path.join(shots, "note-desktop.png"))
        pg.click("#d-body .cl-item[data-i='0'] .cl-tick"); pg.wait_for_timeout(1000)
        check(texts(pg, open_rows) == ["Bread"] and texts(pg, "#d-body .cl-ticked .cl-text") == ["Milk", "Eggs"], "a tick sinks the item")
        up = calls(pg, "update")
        check(up and up[-1].get("list_items") == [{"text": "Milk", "checked": True}, {"text": "Eggs", "checked": True}, {"text": "Bread", "checked": False}],
              "the tick saves the whole list, in its order")
        pg.click("#d-body .cl-item[data-i='0'] .cl-tick"); pg.wait_for_timeout(200)
        check(texts(pg, open_rows) == ["Milk", "Bread"], "unticking puts the item back where it was")
        t = pg.locator("#d-body .cl-item[data-i='2'] .cl-text")
        t.click(); pg.keyboard.press("End"); pg.keyboard.press("ArrowLeft"); pg.keyboard.press("ArrowLeft"); pg.keyboard.press("Enter")
        pg.wait_for_timeout(100)
        check(texts(pg, open_rows) == ["Milk", "Bre", "ad"], "Enter in the middle of an item splits it")
        pg.keyboard.press("Backspace"); pg.wait_for_timeout(100)
        check(texts(pg, open_rows) == ["Milk", "Bread"], "Backspace at an item's start joins it to the one before")
        pg.keyboard.press("End"); pg.keyboard.press("Enter"); pg.wait_for_timeout(100); pg.keyboard.press("Backspace"); pg.wait_for_timeout(100)
        check(texts(pg, open_rows) == ["Milk", "Bread"], "Backspace on an empty item removes it")
        pg.click("#d-body .cl-add"); pg.wait_for_timeout(150); pg.keyboard.type("Jam"); pg.wait_for_timeout(1000)
        check(texts(pg, open_rows) == ["Milk", "Bread", "Jam"] and calls(pg, "update")[-1]["list_items"][-1] == {"text": "Jam", "checked": False},
              "+ List item adds one at the end, and it saves")
        pg.click("#d-body .cl-done-head"); pg.wait_for_timeout(100)
        check(pg.locator("#d-body .cl-ticked").count() == 0, "the ticked group folds away")
        pg.click("#d-body .cl-done-head"); pg.wait_for_timeout(100)
        check(pg.locator("#d-body .cl-ticked").count() == 1, "and opens again")
        pg.evaluate("() => history.back()"); pg.wait_for_timeout(600)

        # Choosing List turns a note's lines into items; leaving List turns them back.
        open_note(pg, TEXT)
        pg.select_option("#d-format", "list"); pg.wait_for_timeout(1500)
        up = calls(pg, "update")[-1]
        check(up.get("list_items") == [{"text": t, "checked": False} for t in ("Socks", "Charger", "Passport")] and up.get("body") == "",
              "choosing List makes each line an item, bullets and boxes dropped")
        check(texts(pg, open_rows) == ["Socks", "Charger", "Passport"], "and the note reopens as a checklist")
        pg.select_option("#d-format", "note"); pg.wait_for_timeout(1500)
        up = calls(pg, "update")[-1]
        check(up.get("list_items") is None and up.get("body") == "Socks\nCharger\nPassport" and "list_items" in up,
              "leaving List turns the items back into lines")
        pg.evaluate("() => history.back()"); pg.wait_for_timeout(600)

        # A binned checklist is read-only.
        open_note(pg, BIN)
        check(pg.is_disabled("#d-body .cl-tick") and pg.locator("#d-body .cl-add").count() == 0, "a binned checklist can't be ticked or added to")
        pg.evaluate("() => history.back()"); pg.wait_for_timeout(600)
        check(not errors, "no page errors" + (f": {errors}" if errors else ""))

        # Phone: + asks, and Checklist is offered between Project and Note.
        ph = b.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        ph.on("pageerror", lambda e: errors.append(str(e)))
        ph.goto(url); ph.wait_for_timeout(900)
        ph.tap("#lb-new")
        ph.wait_for_timeout(400)
        check(ph.is_visible("#nw-list"), "the phone's + sheet offers Checklist")
        ph.tap("#nw-list"); ph.wait_for_timeout(500)
        check(ph.is_visible("#c-checklist .cl-text"), "and opens the capture sheet as a checklist")
        if shots: ph.screenshot(path=os.path.join(shots, "capture-phone.png"))
        ph.click("#capture-save"); ph.wait_for_timeout(300)  # an empty checklist closes without a note
        open_note(ph, SHOP)
        box = ph.locator("#d-body .cl-item[data-i='0'] .cl-tick").bounding_box()
        row = ph.locator("#d-body .cl-item[data-i='0']").bounding_box()
        check(row and row["height"] >= 24, "an item's row is tall enough to tap")
        if shots: ph.screenshot(path=os.path.join(shots, "note-phone.png"))
        b.close()

    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nAll passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
