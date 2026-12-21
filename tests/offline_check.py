"""Offline check (20 Dec 2026): a note written with no signal waits on the phone and saves itself later.

Keith wrote a note in a moving car; the save failed and the sheet came back, holding the app until the signal
returned. Now: with no signal the sheet closes, the note is kept on the phone, Hopper stays usable, and the note
saves itself when the signal comes back (once only). Edits to an open note made with no signal are kept the same way.

Run:  python3 tests/offline_check.py         (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, struct, sys, tempfile, threading, zlib

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
window.CALLS = []; window.SAVED = {};
window.T = () => ({ openNote, closeDetail }); // module functions, for the check
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); CALLS.push(b); let r = {};
  if (!navigator.onLine) throw new TypeError("Failed to fetch");
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: [] };
  else if (b.action === "capture") {
    if (window.FAIL_CAPTURE) return new Response(JSON.stringify({ error: "offline" }), { status: 500 });
    await new Promise((res) => setTimeout(res, 100));
    // HOP-117: like hopper-api, a draft key already saved returns that note instead of a new one.
    if (b.draft_key && SAVED[b.draft_key]) r = { saved: SAVED[b.draft_key], filed: [], repeat: true };
    else { r = { saved: { id: "n" + CALLS.length }, filed: [] }; if (b.draft_key) SAVED[b.draft_key] = r.saved; }
    // The save went through but the reply never reached the phone.
    if (window.LOSE_REPLY) { window.LOSE_REPLY = false; throw new TypeError("Failed to fetch"); }
  }
  else if (b.action === "update") r = { note: { edited_at: "2026-12-20T16:00:00Z" } };
  else if (b.action === "note") r = { note: { id: b.id, title: "Shopping", body: "Eggs", format: "text", created_at: "2026-12-20T10:00:00Z", tags: [], images: [], links: [] }, related: [] };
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
    assert n == 1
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

    caps = lambda pg: pg.evaluate("CALLS.filter((c) => c.action === 'capture')")
    drafts = lambda pg: pg.evaluate("Object.values(JSON.parse(localStorage.getItem('hopper-drafts') || '{}'))")
    def new_note(pg):
        pg.click("#new-btn:visible, #lb-new:visible"); pg.wait_for_timeout(200)
        if pg.is_visible("#nw-note"): pg.click("#nw-note"); pg.wait_for_timeout(200)
        if pg.is_visible("#nm-note"): pg.click("#nm-note"); pg.wait_for_timeout(200)
        pg.wait_for_timeout(300)

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())
        for w, h in ((390, 844), (1440, 900)):
            ctx = b.new_context(viewport={"width": w, "height": h})
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(900)

            ctx.set_offline(True)
            new_note(pg)
            pg.fill("#c-note", "Written in the car")
            pg.click("#capture-save"); pg.wait_for_timeout(800)
            check(pg.is_hidden("#capture"), f"{w}: with no signal the sheet closes all the same")
            check("No signal" in (pg.text_content("#toast") or "") and "kept on your phone" in (pg.text_content("#toast") or ""),
                  f"{w}: the toast says the note is kept on the phone")
            d = drafts(pg)
            check(len(d) == 1 and d[0].get("note") == "Written in the car" and d[0].get("waiting"), f"{w}: the note waits on the phone")

            new_note(pg)
            check(pg.is_visible("#capture") and pg.input_value("#c-note") == "", f"{w}: Hopper stays usable: a new blank note opens")
            pg.fill("#c-note", "Second thought"); pg.click("#capture-save"); pg.wait_for_timeout(800)
            check(len(drafts(pg)) == 2, f"{w}: a second note waits too")
            check(len(caps(pg)) == 0, f"{w}: nothing reached Hopper while offline")

            ctx.set_offline(False); pg.wait_for_timeout(1500)
            c = caps(pg)
            check(sorted(x.get("text") for x in c) == ["Second thought", "Written in the car"], f"{w}: signal back: both notes save themselves ({len(c)})")
            check("Signal's back" in (pg.text_content("#toast") or ""), f"{w}: and the toast says so")
            check(len(drafts(pg)) == 0, f"{w}: and nothing is left waiting")
            pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); pg.evaluate("dispatchEvent(new Event('online'))"); pg.wait_for_timeout(800)
            check(len(caps(pg)) == 2, f"{w}: nothing is saved twice")

            # HOP-117: the save reaches Hopper but the reply is lost, so the note waits and is sent again: one note.
            pg.evaluate("window.LOSE_REPLY = true")
            before = len(caps(pg))
            new_note(pg); pg.fill("#c-note", "Silmarillion word counts"); pg.click("#capture-save"); pg.wait_for_timeout(800)
            check(len(drafts(pg)) == 1, f"{w}: a lost reply leaves the note waiting on the phone")
            pg.evaluate("dispatchEvent(new Event('online'))"); pg.wait_for_timeout(1500)
            sent = [c for c in caps(pg)[before:] if c.get("text") == "Silmarillion word counts"]
            keys = {c.get("draft_key") for c in sent}
            check(len(sent) == 2 and len(keys) == 1 and None not in keys, f"{w}: it is sent again with the same draft key ({len(sent)} sends, keys {keys})")
            check(pg.evaluate("Object.keys(SAVED).filter((k) => k === %r).length" % next(iter(keys))) == 1 and len(drafts(pg)) == 0,
                  f"{w}: Hopper keeps one note, and nothing is left waiting")

            # A server error (not lost signal) still brings the sheet back, as before.
            pg.evaluate("window.FAIL_CAPTURE = true")
            new_note(pg); pg.fill("#c-note", "Server trouble"); pg.click("#capture-save"); pg.wait_for_timeout(800)
            check(pg.is_visible("#capture") and pg.input_value("#c-note") == "Server trouble", f"{w}: a server error still reopens the sheet")
            pg.evaluate("window.FAIL_CAPTURE = false"); pg.click("#capture-save"); pg.wait_for_timeout(800)

            # Edits to an open note with no signal are kept, survive closing the note, and send later.
            pg.evaluate("T().openNote('n42')"); pg.wait_for_timeout(1200)
            ctx.set_offline(True)
            body = pg.locator("#d-body textarea").last
            body.fill("Eggs, milk"); pg.wait_for_timeout(1200)
            check("No signal" in (pg.text_content("#d-meta") or ""), f"{w}: an edit with no signal says it's kept on the phone")
            pg.evaluate("T().closeDetail()"); pg.wait_for_timeout(600)
            kept = pg.evaluate("JSON.parse(localStorage.getItem('hopper-edits') || '{}')")
            check("n42" in kept, f"{w}: the edit is kept after the note closes")
            ctx.set_offline(False); pg.wait_for_timeout(1500)
            u = pg.evaluate("CALLS.filter((c) => c.action === 'update' && c.id === 'n42')")
            check(len(u) == 1 and "Eggs, milk" in str(u[0]), f"{w}: signal back: the edit is saved ({len(u)})")
            check(pg.evaluate("localStorage.getItem('hopper-edits')") is None, f"{w}: and nothing is left waiting")
            check(not errors, f"{w}: no page errors {errors[:1]}")
            ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
