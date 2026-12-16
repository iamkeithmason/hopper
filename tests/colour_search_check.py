"""Search by colour (10 Dec 2026): notes found by the colours of their pictures, from the palette measured with each
design read. A search naming colours ("navy", "teal and orange posters", "#3a5f8a") brings the notes whose pictures
carry them first; the MCP's search_notes and search_references take colour.

Checks, without a database:
  1. The colour code in hopper-api reads colour words, shades, modifiers and hex codes, places measured colours in the
     right families, and scores a picture by the share it covers; hopper-mcp holds the same code.
  2. The app: a colour search shows the colour as a dot and says how many notes carry it; tapping a picture's swatch
     offers "Find this colour", which closes the note and searches that hex.
Runs the real app against a fake API in headless Chrome, like gallery_check.py.
Run:  python3 tests/colour_search_check.py      (COLOUR_SHOTS=dir saves screenshots)
"""
import functools, http.server, json, os, re, shutil, subprocess, sys, tempfile, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("COLOUR_SHOTS")
FN = os.path.join(ROOT, "supabase", "functions")

failures = []
def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: failures.append(msg)


def block(src, start, end):
    i = src.index(start); return src[i:src.index(end, i)]


def colour_code(name):
    src = open(os.path.join(FN, name, "index.ts")).read()
    hexlab = re.search(r"function hexLab\(h: string\) \{.*?\n\}\n", src, re.S).group(0)
    start = "// ---- Search by colour (10 Dec 2026) ----" if name == "hopper-api" else "// Search by colour (10 Dec 2026), as in hopper-api"
    return hexlab, block(src, start, "const COLOUR_MIN")


UNIT = r"""
const fam = (hex) => { const c = labLCh(hex); return colourFamilies(c.L, c.C, c.h); };
const out = {};
out.families = Object.fromEntries(CASES.map(([hex]) => [hex, fam(hex)]));
out.reps = Object.entries(COLOUR_FAMILIES).filter(([f, hex]) => !fam(hex).includes(f)).map(([f]) => f);
const q = (s) => { const r = colourInQuery(s); return r && { labels: r.colours.map((c) => c.label), rest: r.rest }; };
out.queries = Object.fromEntries(QUERIES.map((s) => [s, q(s)]));
const navyPic = [{ hex: "#34405d", share: 44 }, { hex: "#343744", share: 25 }, { hex: "#4e6289", share: 16 }, { hex: "#151d33", share: 13 }];
const pick = (s) => colourInQuery(s).colours;
out.cover = { blue: colourCover(navyPic, pick("blue")), navy: colourCover(navyPic, pick("navy")), red: colourCover(navyPic, pick("red")),
              both: colourCover([{ hex: "#16a085", share: 50 }, { hex: "#e67e22", share: 20 }, { hex: "#ffffff", share: 30 }], pick("teal and orange")),
              one: colourCover([{ hex: "#16a085", share: 80 }, { hex: "#ffffff", share: 20 }], pick("teal and orange")),
              min: COLOUR_MIN };
console.log(JSON.stringify(out));
"""
CASES = [("#c0392b", "red"), ("#8b0000", "red"), ("#e67e22", "orange"), ("#f1c40f", "yellow"), ("#27ae60", "green"),
         ("#9caf88", "green"), ("#008080", "teal"), ("#0000ff", "blue"), ("#1f2a44", "blue"), ("#87ceeb", "blue"),
         ("#9b59b6", "purple"), ("#ffc0cb", "pink"), ("#8b4513", "brown"), ("#d2b48c", "beige"), ("#f5f5dc", "beige"),
         ("#ffffff", "white"), ("#111111", "black"), ("#777777", "grey")]
QUERIES = ["blue", "dark blue posters", "teal and orange", "#3A5F8A", "#abc", "sky blue", "navy", "pale pink type",
           "app screenshots", "light mode screens", "Blue Note records"]


def unit():
    api_hex, api_col = colour_code("hopper-api")
    mcp_hex, mcp_col = colour_code("hopper-mcp")
    strip = lambda s: "\n".join(l for l in s.splitlines() if not l.startswith("// "))
    check(strip(api_col) == strip(mcp_col) and api_hex == mcp_hex, "hopper-mcp holds the same colour code as hopper-api")
    tmp = tempfile.mkdtemp()
    path = os.path.join(tmp, "colour.ts")
    open(path, "w").write(api_hex + api_col + "const COLOUR_MIN = 0.12;\n" + f"const CASES = {json.dumps(CASES)}; const QUERIES = {json.dumps(QUERIES)};\n" + UNIT)
    r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", path], capture_output=True, text=True)
    if r.returncode:
        check(False, f"the colour code runs ({r.stderr.strip()[:300]})"); return
    out = json.loads(r.stdout)
    wrong = [(h, f, out["families"][h]) for h, f in CASES if f not in out["families"][h]]
    check(not wrong, f"measured colours land in their families ({wrong or len(CASES)})")
    check(not out["reps"], f"each family's own swatch lands in that family ({out['reps']})")
    Q = out["queries"]
    check(Q["blue"] == {"labels": ["blue"], "rest": ""}, "a colour word on its own is a colour search")
    check(Q["dark blue posters"] == {"labels": ["dark blue"], "rest": "posters"}, f"a modifier joins its colour and other words are left ({Q['dark blue posters']})")
    check(Q["teal and orange"]["labels"] == ["teal", "orange"] and Q["teal and orange"]["rest"] == "", "two colours joined with and")
    check(Q["#3A5F8A"]["labels"] == ["#3a5f8a"] and Q["#abc"]["labels"] == ["#aabbcc"], "hex codes, short or long, any case")
    check(Q["sky blue"]["labels"] == ["sky blue"] and Q["navy"]["labels"] == ["navy"], "named shades, with a family word after them")
    check(Q["pale pink type"] == {"labels": ["pale pink"], "rest": "type"}, "pale pink type")
    check(Q["app screenshots"] is None and Q["light mode screens"] is None, "searches without a colour stay plain (light alone is no colour)")
    check(Q["Blue Note records"]["rest"] == "note records", "a colour inside a name still leaves the other words")
    c = out["cover"]
    check(c["blue"] > 0.7 and c["navy"] > 0.7 and c["red"] == 0, f"a navy picture is mostly blue and navy and not red ({c})")
    check(c["both"] >= c["min"] and c["one"] == 0, "teal and orange needs both colours in one picture")


def app():
    from playwright.sync_api import sync_playwright
    sys.path.insert(0, os.path.join(ROOT, "tests"))
    from gallery_check import NOTES, REL, LOOK, FEED, STUB, G, chrome
    stub = STUB.replace('else if (b.action === "same_look")',
        'else if (b.action === "search") r = { notes: FEED, board: null, colour: /navy|#e9592c/.test(b.q) ? { name: /navy/.test(b.q) ? "navy" : "#e9592c", swatches: [/navy/.test(b.q) ? "#1c2a4a" : "#e9592c"], notes: 48, order: "share", board: null }'
        ' : /teal/.test(b.q) ? { name: "teal", swatches: ["#16a085"], notes: 0, order: "share", board: null } : null };\n  else if (b.action === "same_look")', 1)
    tmp = tempfile.mkdtemp()
    shutil.copytree(os.path.join(ROOT, "app"), tmp, dirs_exist_ok=True)
    shutil.copy(os.path.join(ROOT, "app", "icon-512.png"), os.path.join(tmp, "pic.png"))
    os.makedirs(os.path.join(tmp, "object/sign/hopper-images/app/g"))
    shutil.copy(os.path.join(ROOT, "app", "icon-512.png"), os.path.join(tmp, "object/sign/hopper-images/app/g/0.png"))
    js = open(os.path.join(tmp, "app.js")).read()
    stub = f"const NOTES = {json.dumps(NOTES)}, REL = {json.dumps(REL)}, LOOK = {json.dumps(LOOK)}, FEED = {json.dumps(FEED)};\n" + stub
    js, n = re.subn(r'^import \{ createClient \} from .*$', lambda _: stub, js, count=1, flags=re.M)
    assert n == 1, "couldn't find the Supabase import in app.js to replace"
    open(os.path.join(tmp, "app.js"), "w").write(js)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def send_head(self):  # every /n/<id> address serves the app, as Vercel does
            if self.path.startswith("/n/"): self.path = "/index.html"
            return super().send_head()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=tmp))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    shot = lambda pg, name: SHOTS and (os.makedirs(SHOTS, exist_ok=True), pg.screenshot(path=os.path.join(SHOTS, f"colour-{name}.png")))
    searches = "() => CALLS.filter((c) => c.action === 'search').map((c) => c.q)"

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2 if SHOTS else 1)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url); pg.wait_for_timeout(800)

        pg.fill("#q", "navy"); pg.wait_for_timeout(1100)  # typing searches as you go; Enter would make a chip (HOP-92)
        st = pg.inner_text("#status")
        dot = pg.locator("#status .colour-dot")
        check(dot.count() == 1 and "28, 42, 74" in pg.evaluate("getComputedStyle(document.querySelector('#status .colour-dot')).backgroundColor"),
              "a colour search shows the colour as a dot")
        check("48 notes with navy in their pictures, most navy first" in st, f"and says how many notes carry it ({st})")
        check("null" not in st and "undefined" not in st, "no null or undefined in the status line")
        shot(pg, "search")
        pg.fill("#q", "teal"); pg.wait_for_timeout(1100)  # typing searches as you go; Enter would make a chip (HOP-92)
        check("No pictures in teal" in pg.inner_text("#status"), "a colour nothing carries says so")
        pg.fill("#q", "rainy cottages"); pg.wait_for_timeout(1100)  # typing searches as you go; Enter would make a chip (HOP-92)
        check(pg.inner_text("#status").startswith("Closest matches") and pg.locator("#status .colour-dot").count() == 0, "an ordinary search reads as before")

        # A picture's swatch in the desktop gallery: copy, then find the colour.
        pg.goto(url.replace("/index.html", f"/n/{G}")); pg.wait_for_timeout(1000)
        sw = pg.locator("#s-swatches button").first
        check(sw.is_visible(), "the gallery shows a picture's swatches")
        sw.click(); pg.wait_for_timeout(300)
        toast = pg.inner_text("#toast")
        check("Copied #e9592c" in toast and pg.locator("#toast .toast-act:has-text('Find this colour')").count() == 1,
              f"a swatch copies its hex and offers Find this colour ({toast!r})")
        shot(pg, "swatch-toast")
        pg.click("#toast .toast-act"); pg.wait_for_timeout(900)
        check(pg.is_hidden("#detail") and pg.input_value("#q") == "#e9592c" and pg.evaluate(searches)[-1] == "#e9592c",
              f"Find this colour closes the note and searches the hex ({pg.evaluate(searches)})")
        check("48 notes with #e9592c" in pg.inner_text("#status"), "the status line names the hex")
        check(not errors, f"no script errors ({errors[:2]})")
        b.close()
    srv.shutdown()


if __name__ == "__main__":
    unit()
    try:
        app()
    except ImportError as e:
        check(False, f"the app check could not run: {e}")
    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    sys.exit(1 if failures else 0)
