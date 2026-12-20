"""Offline reading check (HOP-116, 20 Dec 2026): Hopper opens with no signal and shows the notes kept on the phone.

With signal, Hopper loads and opens a note; the service worker keeps the app and the answers are kept. Then with
no signal it reloads: the app still opens, the feed shows the kept notes (never the locked one), a note opened
before opens again, an edit to it is kept and shows when the note is opened again offline, and a new note written
offline shows on the board marked as waiting. When the signal's back the edit and the note are sent.

Run:  python3 tests/offline_read_check.py         (needs: pip install playwright, and Chrome or Chromium)
"""
import functools, http.server, os, re, shutil, struct, sys, tempfile, threading, zlib

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUB = """
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}), signOut: async () => ({}) } });
window.CALLS = [];
window.T = () => ({ openNote, closeDetail });
const NOTES = [
  { id: "n1", title: "Shopping", excerpt: "Eggs", format: "text", created_at: "2026-12-20T10:00:00Z", projects: [] },
  { id: "n2", title: "Framer", excerpt: "Ring the framer", format: "text", created_at: "2026-12-19T10:00:00Z", projects: [] },
  { id: "n3", locked: true, title: "Private", created_at: "2026-12-18T10:00:00Z" },
];
window.fetch = async (url, o) => {
  if (!navigator.onLine) throw new TypeError("Failed to fetch");
  const b = JSON.parse(o.body); CALLS.push(b); let r = {};
  if (b.action === "projects") r = { projects: [] };
  else if (b.action === "topics") r = { topics: [] };
  else if (b.action === "feed") r = { notes: b.pinned || b.before ? [] : NOTES };
  else if (b.action === "note") r = { note: { id: b.id, title: "Shopping", body: "Eggs", format: "text", created_at: "2026-12-20T10:00:00Z", tags: [], images: [], links: [] }, related: [] };
  else if (b.action === "update") r = { note: { edited_at: "2026-12-20T16:00:00Z" } };
  else if (b.action === "capture") r = { saved: { id: "new" + CALLS.length }, filed: [] };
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
    url = f"http://127.0.0.1:{srv.server_address[1]}/"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)
    ids = lambda pg: pg.evaluate("[...document.querySelectorAll('#feed .card[data-id]')].map((c) => c.dataset.id).sort()")

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())
        for w, h in ((390, 844), (1440, 900)):
            ctx = b.new_context(viewport={"width": w, "height": h})
            pg = ctx.new_page()
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url); pg.wait_for_timeout(900)
            pg.evaluate("navigator.serviceWorker.ready"); pg.reload(); pg.wait_for_timeout(1200)  # now the worker keeps the app
            check(pg.evaluate("!!navigator.serviceWorker.controller"), f"{w}: the service worker runs the page")
            pg.evaluate("T().openNote('n1')"); pg.wait_for_timeout(1000)
            pg.evaluate("T().closeDetail()"); pg.wait_for_timeout(600)

            ctx.set_offline(True)
            pg.reload(); pg.wait_for_timeout(1800)
            check(pg.is_visible("#home"), f"{w}: with no signal Hopper still opens")
            check(ids(pg) == ["n1", "n2"], f"{w}: the feed shows the kept notes, not the locked one ({ids(pg)})")
            check("kept on your phone" in (pg.text_content("#toast") or ""), f"{w}: and says it's showing kept notes")

            pg.evaluate("T().openNote('n1')"); pg.wait_for_timeout(1200)
            body = pg.locator("#d-body textarea").last
            check(body.input_value() == "Eggs", f"{w}: a note opened before opens again offline")
            body.fill("Eggs, milk"); pg.wait_for_timeout(1200)
            pg.evaluate("T().closeDetail()"); pg.wait_for_timeout(600)
            pg.evaluate("T().openNote('n1')"); pg.wait_for_timeout(1200)
            check(pg.locator("#d-body textarea").last.input_value() == "Eggs, milk", f"{w}: and opens again with the offline edit")
            pg.evaluate("T().closeDetail()"); pg.wait_for_timeout(600)
            pg.evaluate("T().openNote('n2')"); pg.wait_for_timeout(1200)
            check("No signal" in (pg.text_content("#d-body") or ""), f"{w}: a note never opened says there's no signal")
            pg.evaluate("T().closeDetail()"); pg.wait_for_timeout(600)

            pg.click("#new-btn:visible, #lb-new:visible"); pg.wait_for_timeout(200)
            if pg.is_visible("#nw-note"): pg.click("#nw-note"); pg.wait_for_timeout(200)
            if pg.is_visible("#nm-note"): pg.click("#nm-note"); pg.wait_for_timeout(200)
            pg.fill("#c-note", "Written offline"); pg.click("#capture-save"); pg.wait_for_timeout(1200)
            wait = pg.locator("#feed [data-draft]")
            check(wait.count() == 1 and "Waiting for signal" in wait.text_content() and "Written offline" in wait.text_content(),
                  f"{w}: the new note shows on the board, marked as waiting")
            wait.click(); pg.wait_for_timeout(500)
            check(pg.is_visible("#capture") and pg.input_value("#c-note") == "Written offline", f"{w}: a tap puts it back on the sheet to change")
            pg.fill("#c-note", "Written offline, changed"); pg.click("#capture-save"); pg.wait_for_timeout(1200)

            ctx.set_offline(False); pg.wait_for_timeout(2500)
            calls = pg.evaluate("CALLS")
            check(any(c.get("action") == "update" and c.get("id") == "n1" and "Eggs, milk" in str(c) for c in calls), f"{w}: signal back: the edit is sent")
            caps = [c for c in calls if c.get("action") == "capture"]
            check(len(caps) == 1 and caps[0].get("text") == "Written offline, changed", f"{w}: and the changed note is saved once ({len(caps)})")
            check(pg.locator("#feed [data-draft]").count() == 0, f"{w}: and the board no longer shows it waiting")
            check(not errors, f"{w}: no page errors {errors[:1]}")
            ctx.close()
        b.close()

    srv.shutdown(); shutil.rmtree(tmp)
    print("\nAll checks passed." if not failures else f"\n{len(failures)} check(s) failed.")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
