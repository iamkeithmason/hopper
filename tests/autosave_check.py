"""Autosave check (HOP-103, 16 Dec 2026): every new note saves itself, as in Google Keep.

Checks that the capture sheet has Done and no Save or Cancel; that Done, a tap outside the sheet and Escape all save
what's on it; that an empty sheet makes no note; that the toast's Undo moves the note to the Bin; that a failed save
brings the sheet back with the words and pictures on it; and that a note left on the sheet when the app closed is kept
on the phone and saved the next time Hopper opens.

Runs the real app against a fake API in headless Chrome, like capture_check.py.
Run:  python3 tests/autosave_check.py         (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, struct, sys, tempfile, threading, zlib

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
window.CALLS = [];
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "capture") {
    if (window.FAIL_CAPTURE) return new Response(JSON.stringify({ error: "offline" }), { status: 500 });
    await new Promise((res) => setTimeout(res, 100));
    r = { saved: { id: "n" + CALLS.length }, filed: [] };
  }
  else if (b.action === "delete") r = { erases_at: "2026-12-23T10:00:00Z" };
  return new Response(JSON.stringify(r), { status: 200 });
};
"""


def png(w, h):
    raw = b"".join(b"\x00" + b"\x22\x44\x88" * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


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
    js, n = re.subn(r'^import \{ createClient \} from .*$', STUB, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)
    open(os.path.join(tmp, "pic.png"), "wb").write(png(400, 300))

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    caps = lambda pg: pg.evaluate("CALLS.filter((c) => c.action === 'capture')")
    def new_note(pg):
        pg.click("#new-btn:visible, #lb-new:visible"); pg.wait_for_timeout(200)
        if pg.is_visible("#nw-note"): pg.click("#nw-note"); pg.wait_for_timeout(200)  # phone: + asks note or project
        if pg.is_visible("#nm-note"): pg.click("#nm-note"); pg.wait_for_timeout(200)  # computer: so does its +
        pg.wait_for_timeout(300)

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())
        for w, h in ((1440, 900), (390, 844)):
            ctx = b.new_context(viewport={"width": w, "height": h})
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(900)

            new_note(pg)
            check(pg.text_content("#capture-save") == "Done" and pg.locator("#capture-cancel").count() == 0,
                  f"{w}: the sheet has Done, and no Save or Cancel")
            pg.click("#capture-save"); pg.wait_for_timeout(600)
            check(len(caps(pg)) == 0 and pg.is_hidden("#capture"), f"{w}: an empty sheet closes and makes no note")

            new_note(pg)
            pg.fill("#c-note", "Ring the framer")
            pg.mouse.click(w // 2, 20); pg.wait_for_timeout(700)
            c = caps(pg)
            check(len(c) == 1 and c[0].get("text") == "Ring the framer" and c[0].get("route") == "new",
                  f"{w}: a tap outside the sheet saves the note ({len(c)})")
            check(pg.is_hidden("#capture"), f"{w}: and the sheet closes")
            check(pg.text_content("#toast .toast-act") == "Undo", f"{w}: the toast offers Undo")
            pg.click("#toast .toast-act"); pg.wait_for_timeout(400)
            d = pg.evaluate("CALLS.filter((c) => c.action === 'delete')")
            check(len(d) == 1 and d[0].get("id") == "n" + str(pg.evaluate("CALLS.indexOf(CALLS.find((c) => c.action === 'capture')) + 1")),
                  f"{w}: Undo moves that note to the Bin")
            check("Bin" in (pg.text_content("#toast") or ""), f"{w}: and says so")

            new_note(pg)
            pg.fill("#c-title", "Escape title")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(700)
            c = caps(pg)
            check(len(c) == 2 and c[-1].get("title") == "Escape title", f"{w}: Escape saves the note too")
            check(pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('hopper-drafts') || '{}')).length") == 0,
                  f"{w}: a saved note leaves no draft behind")

            # A failed save brings the sheet back with what was on it.
            pg.evaluate("window.FAIL_CAPTURE = true")
            new_note(pg)
            pg.fill("#c-note", "Offline thought")
            pg.set_input_files("#c-file", os.path.join(tmp, "pic.png")); pg.wait_for_timeout(300)
            pg.click("#capture-save"); pg.wait_for_timeout(900)
            check(pg.is_visible("#capture") and pg.input_value("#c-note") == "Offline thought"
                  and pg.evaluate("document.querySelectorAll('#c-preview .p-thumb').length") == 1,
                  f"{w}: a failed save reopens the sheet with the words and the picture")
            check("Not saved yet" in (pg.text_content("#toast") or ""), f"{w}: and says it isn't saved yet")

            # The app closes with the note still on the sheet: it's kept, and saved when Hopper next opens.
            pg.fill("#c-note", "Offline thought, longer"); pg.wait_for_timeout(700)
            kept = pg.evaluate("Object.values(JSON.parse(localStorage.getItem('hopper-drafts') || '{}'))")
            check(len(kept) == 1 and kept[0].get("note") == "Offline thought, longer" and kept[0].get("pics") == 1,
                  f"{w}: the note on the sheet is kept on the phone as a draft")
            pg.close()
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(1500)
            c = caps(pg)
            check(len(c) == 1 and c[0].get("text") == "Offline thought, longer" and len(c[0].get("images", [])) == 1,
                  f"{w}: the draft is saved, picture and all, when Hopper opens again ({len(c)})")
            check("Saved the note you were writing" in (pg.text_content("#toast") or ""), f"{w}: and the toast says so")
            check(pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('hopper-drafts') || '{}')).length") == 0,
                  f"{w}: and the draft is gone")
            pg.reload(); pg.wait_for_timeout(1200)
            check(len(caps(pg)) == 0, f"{w}: it isn't saved a second time")
            check(not errors, f"{w}: no page errors {errors[:1]}")
            ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
