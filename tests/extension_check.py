"""Browser extension: a screenshot of the visible page in one go (HOP-45).

Loads the real extension in Chromium with a local stand-in for Hopper and checks: the shortcut's command sends one
capture with the page's address, title, text and one JPEG the shape of the window; the picture holds what was scrolled
into view and not Hopper's own hover button; a page that isn't on the web says so and sends nothing.
Run:  python3 tests/extension_check.py      (needs: pip install playwright pillow, and Chromium)
"""
import base64, http.server, io, json, os, shutil, sys, tempfile, threading

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from phone_nav_check import chrome  # noqa: E402

PAGE = b"""<!doctype html><title>A signed-in page</title><body style="margin:0"><div style="height:2000px;background:rgb(200,30,30)"></div>
<main style="height:2000px;background:rgb(20,120,40)"><img width=600 height=400 style="display:block" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='600' height='400'><rect width='600' height='400' fill='rgb(20,120,40)'/></svg>">
<p>Words only a signed-in reader sees.</p></main>"""


def main():
    sent = []
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def out(self, body, kind):
            self.send_response(200); self.send_header("content-type", kind); self.end_headers(); self.wfile.write(body)
        def do_GET(self): self.out(PAGE, "text/html")
        def do_POST(self):
            sent.append(json.loads(self.rfile.read(int(self.headers["content-length"])))); self.out(b'{"saved":{"id":"x"}}', "application/json")
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    ext, profile = os.path.join(ROOT, "extension"), tempfile.mkdtemp()
    with sync_playwright() as p:
        exe = chrome()
        ctx = p.chromium.launch_persistent_context(profile, headless=False, viewport={"width": 1200, "height": 800}, **({"executable_path": exe} if exe else {}),
            args=["--headless=new", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
        sw.evaluate("(u) => chrome.storage.local.set({ token: 'test', endpoint: u })", base + "/clip")
        press = """async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); chrome.commands.onCommand.dispatch("screenshot", t); }"""
        check(sw.evaluate("chrome.commands.getAll().then((c) => c.some((x) => x.name === 'screenshot'))"), "the shortcut is registered")

        pg = ctx.new_page(); pg.goto(base + "/account"); pg.bring_to_front()
        pg.evaluate("scrollTo(0, 2000)"); pg.wait_for_timeout(300)
        pg.mouse.move(300, 200); pg.wait_for_timeout(400) # brings up the hover Save button
        shown = Image.open(io.BytesIO(pg.screenshot())).convert("RGB").getpixel((15, 22))
        check(max(shown) < 60, f"the hover button is up before the shot ({shown})")
        sw.evaluate(press)
        for _ in range(50):
            if sent: break
            pg.wait_for_timeout(100)
        pg.wait_for_timeout(300)
        check(len(sent) == 1, f"one capture is sent ({len(sent)})")
        if sent:
            c = sent[0]; im = Image.open(io.BytesIO(base64.b64decode(c["images"][0]["data"]))).convert("RGB")
            check(c["action"] == "capture" and c["url"] == base + "/account" and c["title"] == "A signed-in page", "it carries the page's address and title")
            check("only a signed-in reader" in (c.get("page_text") or ""), "and the page's words")
            check(len(c["images"]) == 1 and abs(im.width / im.height - 1.5) < 0.05, f"with one picture of the window ({im.size})")
            check(abs(im.getpixel((im.width // 2, im.height - 40))[1] - 120) < 12, "showing the part scrolled into view")
            px = im.getpixel((round(15 * im.width / 1200), round(22 * im.height / 800)))
            check(abs(px[1] - 120) < 25, f"without Hopper's own button ({px})")
        pg.goto("chrome://version"); pg.bring_to_front(); sw.evaluate(press)
        for _ in range(25): # the note about it comes and goes, so it is looked for rather than timed
            t = sw.evaluate("async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return chrome.action.getTitle({ tabId: t.id }); }")
            if "Not saved" in t: break
            pg.wait_for_timeout(200)
        check(len(sent) == 1 and "Not saved" in t, f"a browser page sends nothing and says so ({t})")
        pg.wait_for_timeout(2600) # past the point where the save before it tidies up its own tick
        t = sw.evaluate("async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return chrome.action.getTitle({ tabId: t.id }); }")
        check("Not saved" in t, "and the save before it doesn't wipe that message")
        ctx.close()
    srv.shutdown(); shutil.rmtree(profile, ignore_errors=True)
    print("\nall passed" if not failures else f"\n{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
