"""Studies in the app (HOP-73): a project of kind "study" opens as its brief, questions, gaps and what was made from it.

A fake API stands in for Hopper. Checks the page on a laptop and a phone, that missing findings are asked for and stop when
nothing more settles, that the brief saves, a question can be added, a note opens and comes back to the study, a plain
project is untouched, + > Study makes one, and filing a note in a study asks which question.
Run: python3 tests/study_check_app.py     STUDY_SHOTS=dir keeps the pictures.
"""
import functools, http.server, os, re, shutil, sys, tempfile, threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pin_check import chrome

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STUB = r"""
const createClient = () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: "test" } } }),
  onAuthStateChange: (cb) => setTimeout(() => cb("SIGNED_IN"), 0),
  signInWithOtp: async () => ({}) } });
// Pictures of every shape Hopper saves: a wide band, a laptop screen, nearly square, and a whole page.
const SHAPES = [[640, 400], [640, 163], [640, 400], [460, 418], [640, 4000]];
const pic = (c, [w, h] = [640, 400]) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${c}"/></svg>`);
const nid = (n) => `0000000${n}-0000-4000-8000-000000000000`;
const ref = (n, title, q, x = {}) => ({ id: nid(n), title, url: "https://example.com/" + n, image: pic(["#8fb996", "#9fb4d8", "#d8a48f", "#c9b458", "#999"][n], SHAPES[n]), image_w: n === 3 ? null : SHAPES[n][0], image_h: n === 3 ? null : SHAPES[n][1], looking_for: "Learner front door, a path rather than single lessons",
  finding: null, shown: null, by: null, questions: q ? [q] : [], due: true, ...x });
const S = { s: { study: { id: "s", name: "Oak front door", brief: "Critique Oak's homepage, then give each audience its own way in.", ink: "green", icon: "door-open" },
  questions: [{ id: "q1", name: "How do learners get in, and what are they asked to choose before they see a lesson?" }, { id: "q2", name: "What do teachers use instead?" }],
  references: [ref(1, "Khan Academy homepage", "q1", { finding: "Role cards sit under the hero.", shown: true, by: "hopper", due: false }), ref(2, "Duolingo homepage", "q1"), ref(3, "Tes", "q2"), ref(4, "A page with no reason", null, { looking_for: null, due: false })],
  comparisons: [{ id: "c1", lens: "First screen on a laptop", at: "2027-01-01T17:00:00Z", baseline: nid(4), not_compared: [nid(3)], patterns: [
    { pattern: "Keep a way in for a second audience in the header", yes: 1, of: 2, marks: [{ id: nid(1), mark: "yes", seen: "A banner for teachers" }, { id: nid(2), mark: "unclear", seen: "A cookie box covers it" }], baseline: { id: nid(4), mark: "yes", seen: "The pupils tab" } }] }],
  made: [{ title: "Four ways in", kind: "deck", url: "https://example.com/deck", about: null, at: "2026-12-01T10:00:00Z", notes: 2 }] } };
const PROJECTS = [{ id: "s", kind: "study", name: "Oak front door", notes: 4, open: 0, sections: 2, topics: 2, suggested: 3, ink: "green", icon: "door-open", last_activity: "2026-12-25", pinned: false, cover: [] },
  { id: "a", kind: "project", name: "Alpha", notes: 1, last_activity: "2026-11-25", pinned: false, cover: [] }];
window.CALLS = []; window.FAIL = false;
window.fetch = async (url, o) => {
  const b = JSON.parse(o.body); let r = {}; window.CALLS.push(b);
  const s = S[b.project_id];
  const copy = (x) => JSON.parse(JSON.stringify(x));
  if (b.action === "projects") r = { projects: copy(PROJECTS) };
  else if (b.action === "topics") r = s ? { sections: s.questions.length > 0, topics: s.questions.map((q) => ({ section_id: q.id, name: q.name, notes: 1, cover: [] })) } : { topics: [] };
  else if (b.action === "study") r = copy(s);
  else if (b.action === "study_findings") { if (window.FAIL) r = { ...copy(s), failed: 1 }; else {
      await new Promise((d) => setTimeout(d, 300));
      const d = s.references.find((x) => x.due); Object.assign(d, { due: false, by: "hopper", shown: d.id !== nid(2), finding: d.id === nid(2) ? "The signed-out homepage: one button, no path." : "Search first, then four hubs." }); r = { ...copy(s), failed: 0 }; } }
  else if (b.action === "set_finding") { if (window.FAIL) return new Response(JSON.stringify({ error: "offline" }), { status: 500 });
    const d = s.references.find((x) => x.id === b.id); Object.assign(d, b.finding ? { finding: b.finding, shown: b.shown, by: "keith", due: false } : { finding: null, shown: null, by: null, due: true }); r = { finding: d.finding, shown: d.shown, by: d.by }; }
  else if (b.action === "delete_comparison") { s.comparisons = s.comparisons.filter((c) => c.id !== b.id); r = { ok: true }; }
  else if (b.action === "update_study") { s.study.brief = b.brief; r = copy(s); }
  else if (b.action === "create_section") { const q = { id: "q" + (s.questions.length + 1), name: b.name }; s.questions.push(q); r = { section: { ...q, project_id: "s" } }; }
  else if (b.action === "create_study") { S.n = { study: { id: "n", name: b.name, brief: b.brief, ink: "teal", icon: "stack" }, questions: b.questions.map((name, i) => ({ id: "n" + i, name })), references: [], made: [] };
    PROJECTS.push({ id: "n", kind: "study", name: b.name, notes: 0, open: 0, sections: 2, topics: 2, pinned: false, cover: [] }); r = { project: { id: "n", name: b.name } }; }
  else if (b.action === "feed") r = { notes: b.pinned ? [] : [{ id: nid(1), title: "Khan Academy homepage", excerpt: "x", format: "note", created_at: "2026-11-25T10:00:00Z", projects: [] }] };
  else if (b.action === "note") r = { note: { id: b.id, title: "Khan Academy homepage", body: "", format: "bookmark", why_saved: "x", created_at: "2026-11-25T10:00:00Z", tags: [], sections: [], images: [], links: [] }, related: [] };
  else if (b.action === "tag") r = { ok: true };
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
    failures, shots = [], os.environ.get("STUDY_SHOTS")

    def check(ok, msg):
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok: failures.append(msg)

    with sync_playwright() as p:
        exe = chrome()
        b = p.chromium.launch(**({"executable_path": exe} if exe else {}))
        for name, w, h in (("laptop", 1440, 900), ("phone", 412, 892)):
            phone = name == "phone"
            c = b.new_context(viewport={"width": w, "height": h}, has_touch=phone, is_mobile=phone, color_scheme="dark" if phone else "light")
            pg = c.new_page(); pg.set_default_timeout(6000); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
            calls = lambda action: pg.evaluate("(a) => CALLS.filter((c) => c.action === a)", action)
            shot = lambda what: shots and pg.screenshot(path=os.path.join(shots, f"{name}-{what}.png"))
            def boards():
                if phone: pg.click("#lb-open"); pg.click("#ns-list .ns-row:has-text('Projects')")
                elif pg.locator("#pills button:visible:has-text('Projects')").count(): pg.click("#pills button:visible:has-text('Projects')")
                else: pg.click(".home-switch:visible button:has-text('Projects')")
                pg.wait_for_timeout(300)
            pg.goto(url); pg.wait_for_timeout(700)
            boards()
            check("Study · 4 references" in pg.text_content(".board[data-project=s]") and "suggested" not in pg.text_content(".board[data-project=s]"), f"{name}: its board says Study, and never suggests notes")
            pg.click(".board[data-project=s]"); pg.wait_for_selector("#study .ref")
            check("Reading the saved page" in pg.inner_text("#study"), f"{name}: says it is reading pages with no finding yet")
            pg.wait_for_timeout(1100)
            t = pg.inner_text("#study")
            check(len(calls("study_findings")) == 2 and "Reading the saved page" not in t, f"{name}: asks for findings until none is missing, then stops")
            check("1 still open" in t and "Not shown yet" in t and "Role cards sit under the hero." in t, f"{name}: shows findings and the gap")
            check("Not under a question yet" in t and "Four ways in" in t, f"{name}: lists unplaced references and what was made")
            check(pg.is_hidden("#feed .card") and pg.is_hidden("#project-head") and not calls("feed")[-1].get("project_id") == "s", f"{name}: the study stands in for the feed")
            check(pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0 and pg.evaluate("scrollY") == 0, f"{name}: opens at its top, nothing sideways")
            check(not re.search(r"null|undefined", t), f"{name}: no stray null or undefined")
            shapes = pg.evaluate("""async () => { const out = []; for (const i of document.querySelectorAll(".ref-pic img")) { i.scrollIntoView({ block: "center" }); await i.decode();
                const b = i.getBoundingClientRect(); out.push([b.width / b.height, i.naturalWidth / i.naturalHeight, b.height / innerHeight]); } scrollTo(0, 0); return out; }""")
            check(len(shapes) == 4 and all(abs(got / real - 1) < 0.02 for got, real, tall in shapes if tall < 0.69), f"{name}: every picture keeps its own shape")
            check(sum(tall >= 0.69 for _, _, tall in shapes) == 1 and all(tall < 0.71 for _, _, tall in shapes), f"{name}: only a picture taller than the screen is cut")
            cmp = pg.inner_text("#cmp-c1")
            check("1 of 2" in cmp and "Yes: Khan Academy" in cmp and "Can't tell: Duolingo" in cmp and "yes. The pupils tab" in cmp and "Not compared yet: Tes" in cmp, f"{name}: the comparison gives its count, the pages behind it, the baseline and what's missing")
            check(pg.is_hidden("text=A banner for teachers"), f"{name}: what each page shows is folded away")
            pg.click("#cmp-c1 summary"); check(pg.is_visible("text=A banner for teachers"), f"{name}: and opens")
            pg.evaluate("document.querySelector('#cmp-c1').scrollIntoView()"); shot("compare"); pg.evaluate("scrollTo(0, 0)")
            pg.click("#cmp-c1 .cmp-ref >> nth=0"); pg.wait_for_timeout(700)
            check(pg.evaluate("(() => { const r = document.querySelector('#ref-00000001-0000-4000-8000-000000000000').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()"), f"{name}: a name jumps to its reference")
            pg.evaluate("scrollTo(0, 0)"); pg.wait_for_timeout(300)
            shot("study")
            if phone: check(pg.locator("#lb-topics button").count() == 4, "phone: the bar's row jumps to each question")
            pg.click(".st-open button"); pg.wait_for_timeout(700)
            check(pg.evaluate("(() => { const r = document.querySelector('.ref.open').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()"), f"{name}: a gap jumps to its reference")
            pg.fill("#st-brief", "A new brief."); pg.evaluate("document.activeElement.blur()"); pg.wait_for_timeout(200)
            check([x["brief"] for x in calls("update_study")] == ["A new brief."], f"{name}: the brief saves once when left")
            pg.once("dialog", lambda d: d.dismiss()); pg.click("#cmp-c1 .cmp-off")
            check(pg.locator("#cmp-c1").count() == 1 and not calls("delete_comparison"), f"{name}: Remove asks first")
            pg.once("dialog", lambda d: d.accept()); pg.click("#cmp-c1 .cmp-off"); pg.wait_for_timeout(200)
            check(pg.locator("#cmp-c1").count() == 0 and calls("delete_comparison")[0]["id"] == "c1", f"{name}: and takes the comparison away")
            # Keith's own finding, edited in place (HOP-123).
            one = "#ref-00000001-0000-4000-8000-000000000000"
            box = pg.locator(f"{one} .ref-edit").bounding_box()
            check(box["width"] >= 40 and box["height"] >= 40, f"{name}: the pencil is big enough to tap")
            pg.click(f"{one} .ref-edit")
            check(pg.is_hidden("#detail") and pg.input_value(f"{one} textarea") == "Role cards sit under the hero." and pg.evaluate("document.activeElement.tagName") == "TEXTAREA", f"{name}: the pencil edits in place, and doesn't open the note")
            pg.fill(f"{one} textarea", "Dropped words."); pg.click(f"{one} .second")
            check("Role cards sit under the hero." in pg.inner_text(one) and not calls("set_finding") and pg.evaluate("document.activeElement.className").endswith("ref-edit"), f"{name}: Cancel leaves it as it was")
            pg.click(f"{one} .ref-edit"); pg.fill(f"{one} textarea", "The donation band hides the role cards."); pg.click(f"{one} .seg button >> nth=1"); shot("edit")
            check(pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, f"{name}: the form fits")
            pg.evaluate("window.FAIL = true"); pg.click(f"{one} .primary"); pg.wait_for_timeout(200)
            check(pg.input_value(f"{one} textarea") == "The donation band hides the role cards.", f"{name}: a save that fails keeps the words")
            pg.evaluate("window.FAIL = false"); pg.click(f"{one} .primary"); pg.wait_for_timeout(400)
            t = pg.inner_text("#study"); sent = calls("set_finding")[-1]
            check(sent["finding"] == "The donation band hides the role cards." and sent["shown"] is False and "Not shown yet · your words" in t and "2 still open" in t, f"{name}: Save keeps it as his, and counts the gap")
            shot("edited")
            pg.click(f"{one} .ref-edit"); pg.click(f"{one} .ref-back"); pg.wait_for_timeout(800)
            check(calls("set_finding")[-1]["finding"] is None and "your words" not in pg.inner_text("#study") and "Search first" in pg.inner_text(one), f"{name}: handed back, Hopper drafts it again")
            four = "#ref-00000004-0000-4000-8000-000000000000"
            pg.click(f"{four} .ref-edit"); pg.fill(f"{four} textarea", "Words"); pg.click(f"{four} .primary"); pg.wait_for_timeout(100)
            check(len(calls("set_finding")) == 3, f"{name}: with no finding yet, it asks shown or not first")
            pg.press(f"{four} textarea", "Escape")
            check(pg.locator(".ref-form").count() == 0 and pg.is_visible("#study"), f"{name}: Escape cancels")
            before = len(calls("study"))
            pg.click(".ref >> nth=0"); pg.wait_for_timeout(700)
            check(pg.is_visible("#detail"), f"{name}: a reference opens its note")
            pg.evaluate("history.back()"); pg.wait_for_timeout(700)
            check(pg.is_hidden("#detail") and pg.is_visible("#study") and len(calls("study")) == before + 1, f"{name}: Back returns to the study, brought up to date ({len(calls('study')) - before} loads)")
            pg.click("#st-add-q"); pg.fill("#sec-name", "Who else gets their own door, and is it as easy to find as the main one?"); pg.click("#sec-go"); pg.wait_for_timeout(500)
            check("Who else gets their own door" in pg.inner_text("#study") and "No references yet" in pg.inner_text("#study").replace("NO REFERENCES YET", "No references yet"), f"{name}: a question over 40 characters can be added")
            pg.click(".st-name >> nth=0"); pg.wait_for_timeout(200)
            check("question" in pg.inner_text("#sec-head").lower() and pg.is_visible("#sec-delete"), f"{name}: a question opens to reword or delete")
            pg.click("#sec-cancel"); pg.wait_for_timeout(200)
            # A plain project is as it was.
            boards(); pg.click(".board[data-project=a]"); pg.wait_for_timeout(500)
            check(pg.is_hidden("#study") and pg.is_visible("#feed .card"), f"{name}: a plain project still opens on its notes")
            # New study.
            pg.click("#lb-new" if phone else "#new-btn"); pg.wait_for_timeout(250); pg.click("#nw-study" if phone else "#nm-study")
            pg.fill("#nst-name", "Checkout"); pg.click("#nst-go"); pg.wait_for_timeout(150)
            check(not calls("create_study"), f"{name}: no brief, no study")
            pg.fill("#nst-brief", "Find the shortest honest checkout."); pg.fill("#nst-qs", "Guest or account?\n\n Where does delivery cost appear? "); shot("new"); pg.click("#nst-go"); pg.wait_for_timeout(600)
            check(calls("create_study")[0]["questions"] == ["Guest or account?", "Where does delivery cost appear?"], f"{name}: questions go one a line")
            check("Checkout" in pg.inner_text("#study") and "Guest or account?" in pg.inner_text("#study") and not pg.is_visible("#new-study"), f"{name}: the new study opens, empty")
            check(pg.evaluate("document.querySelector('#st-add-q').offsetHeight") < 60, f"{name}: + Question is an ordinary button")
            shot("empty")
            check(not errors, f"{name}: no script errors {errors[:2]}")
            # A finding that can't be had doesn't loop.
            pg.reload(); pg.wait_for_timeout(600); pg.evaluate("window.FAIL = true"); boards(); pg.click(".board[data-project=s]"); pg.wait_for_timeout(900)
            check(len(calls("study_findings")) == 1 and "Couldn't read the saved page" in pg.inner_text("#study"), f"{name}: a failed reading says so and stops")
            c.close()
        b.close()
    print("all passed" if not failures else f"{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
