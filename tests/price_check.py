"""Prices on product notes (HOP-47): a card for a product page shows its price, bottom left on the picture (the
media mark keeps bottom right), or as a line under a text card's excerpt, formatted for its currency.

Runs the real app against the fake API from feed_check.py, with prices on some notes, at 390 wide and on desktop:
  1. every priced card shows its price, and unpriced cards show none,
  2. GBP, EUR, a range ("from") and a price with no currency read as Keith would expect,
  3. the price sits inside the picture's bottom-left corner and clear of the media mark.

Run:  python3 tests/price_check.py   (needs: pip install playwright, and Chrome or Chromium)
      SHOTS=dir python3 tests/price_check.py   also saves screenshots
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from feed_check import STUB, TOTAL, chrome  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRICES = """FAKE.forEach((n, i) => {
  if (i % 3 === 0 && i % 2 === 0) n.price = [{ amount: 24, currency: "GBP" }, { amount: 1299.5, currency: "EUR", from: true }, { amount: 18 }][(i / 6) % 3 | 0];
  if (i === 6) n.media = { kind: "set", count: 3 };
  if (i === 4) n.price = { amount: 42.99, currency: "GBP", read_at: "2026-12-21T09:00:00Z" };
});
window.CALLS = [];"""
WANT = {0: "£24", 6: "from €1,299.50", 12: "18", 4: "£42.99"}


def main():
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    js = open(os.path.join(tmp, "app.js")).read()
    stub = (STUB % TOTAL if "%d" in STUB else STUB).replace("window.CALLS = [];", PRICES, 1)
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: stub, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            m = re.match(r"^/img/(\d+)\.svg", self.path)
            if not m:
                return super().do_GET()
            body = f"<svg xmlns='http://www.w3.org/2000/svg' width='300' height='{m.group(1)}'><rect width='100%' height='100%' fill='#456'/></svg>".encode()
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Content-Length", str(len(body))); self.end_headers()
            try: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError): pass
    class Server(http.server.ThreadingHTTPServer):
        daemon_threads = True
        def handle_error(self, *a): pass
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"

    failures = []
    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    shots = os.environ.get("SHOTS")
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome())
        for name, vp in (("phone", {"width": 390, "height": 844}), ("desktop", {"width": 1280, "height": 900})):
            pg = b.new_page(viewport=vp, device_scale_factor=2 if shots else 1)
            pg.goto(url)
            pg.wait_for_selector("#feed .card")
            pg.wait_for_timeout(600)
            got = pg.evaluate("""(() => { const m = {}; document.querySelectorAll('#feed .card').forEach((c) => {
              const i = Number(c.dataset.id.slice(-12)); const p = c.querySelector('.c-price'); if (!p) return;
              const r = p.getBoundingClientRect(), media = c.querySelector('.c-media')?.getBoundingClientRect(),
                k = c.querySelector('.c-kind')?.getBoundingClientRect();
              m[i] = { t: p.textContent, inMedia: !!media && r.left >= media.left && r.bottom <= media.bottom && r.left - media.left < 12 && media.bottom - r.bottom < 12,
                clear: !k || r.right <= k.left, onPic: !!p.closest('.c-media') }; }); return m; })()""")
            priced = {i for i in range(60) if (i % 3 == 0 and i % 2 == 0) or i == 4}
            shown = {int(i) for i in got}
            check(shown and shown <= priced and {0, 4, 6, 12} <= shown, f"{name}: priced cards show a price, others none ({sorted(shown)[:8]})")
            for i, t in WANT.items():
                check(got.get(str(i), {}).get("t") == t, f"{name}: note {i} reads {t!r} (got {got.get(str(i), {}).get('t')!r})")
            pics = [v for v in got.values() if v["onPic"]]
            check(pics and all(v["inMedia"] and v["clear"] for v in pics), f"{name}: prices on pictures sit bottom left, clear of the media mark")
            check(got.get("4", {}).get("onPic") is False, f"{name}: a text card's price is a line under its text")
            if shots:
                os.makedirs(shots, exist_ok=True)
                pg.screenshot(path=os.path.join(shots, f"price-{name}.png"))
            pg.close()
        b.close()
    print("all passed" if not failures else f"{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
