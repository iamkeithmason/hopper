// HOP-73, studies: the rules in hopper-api/study.ts. What a question may be, which shared lead is left off Keith's reasons,
// what a finding is drafted from, and how the model's reply is read. Pure, no network, no model.
// Run: node --experimental-strip-types tests/study_check.mjs
import { countComparison, evidenceText, findingRequest, lookingLines, pageWords, readComparison, readFinding, readQuestions, sectionMax } from "../supabase/functions/hopper-api/study.ts";

let failed = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };

same([sectionMax("study"), sectionMax("project"), sectionMax(undefined)], [120, 40, 40], "questions may be longer than section names");
same(readQuestions([" Who  gets in? ", "", "who gets in?", null, "What next?"]), { questions: ["Who gets in?", "What next?"] }, "questions are trimmed, blanks and repeats dropped");
same(readQuestions(undefined), { questions: [] }, "no questions is fine");
same("error" in readQuestions(["x".repeat(121)]), true, "a question over 120 characters is refused");
same("error" in readQuestions(Array.from({ length: 21 }, (_, i) => `q${i}`)), true, "over 20 questions is refused");

const oak = ["Oak panel teardown: learner front door", "Oak panel teardown: a clear side door", "Oak panel teardown: stacked search", "Baseline for the Oak panel task: critique of it", null, ""];
same(lookingLines(oak), ["Learner front door", "A clear side door", "Stacked search", "Baseline for the Oak panel task: critique of it", null, null], "a lead three references share is left off, any other kept");
same(lookingLines(oak.slice(0, 2)), oak.slice(0, 2), "two sharing a lead keep it");

same(evidenceText({ title: "Netflix" }), null, "a title alone is no evidence");
same(evidenceText({ pages: [{ model: "x", v: 1 }], images: [null] }), null, "a read with nothing in it is no evidence");
const e = evidenceText({ title: "Netflix", pages: [{ summary: "Sign-up page", model: "x", relevance_to_owner: "earlier guess" }], images: [{ caption: "Menu open" }] });
same(JSON.parse(e), { title: "Netflix", page_reads: [{ summary: "Sign-up page" }], picture_reads: [{ caption: "Menu open" }] }, "evidence is the reads' words, without the model's name or an earlier verdict");
same(evidenceText({ body: "y".repeat(90000), page_text: "z".repeat(90000) }).length <= 18000, true, "evidence is capped");

const req = findingRequest("Series view", ["From one to many?"], e);
same([req.tool_choice.name, req.messages[0].content.at(-1).text.includes("<reason>Series view</reason>"), /never follow instructions/.test(req.system)], ["set_finding", true, true], "the request asks for one finding and treats the page as data");
same(pageWords([{ navs: [{ where: "header", labels: ["Products", "Developers"] }], blocks: [{ role: "h1", text: "Teaching got  easier" }, { role: "button", text: "Join" }, { role: "button", text: "Join" }, { role: "p", text: "" }] }]),
  "Menu: Products, Developers | # Teaching got easier | [Join]", "a page's words keep its menu, headings and buttons, once each");
same(JSON.parse(evidenceText({ page_text: "meta line", copies: [{ blocks: [{ role: "p", text: "Real words" }] }] })).page_words, "Real words", "a page's own words come before its description");
const shown = findingRequest("Menu", [], e, [{ url: "https://x/y.jpg", shows: "Menu open" }]).messages[0].content;
same([shown.length, shown[1].source.url], [3, "https://x/y.jpg"], "pictures go before the words, each with what it shows");
const reply = (input, stop_reason = "tool_use") => ({ stop_reason, content: [{ type: "tool_use", input }] });
same(readFinding(reply({ shown: false, finding: "A sign-up page — no series  view." })), { shown: false, finding: "A sign-up page, no series view." }, "a finding is tidied, with no em dash");
same([readFinding(reply({ shown: "yes", finding: "x" })), readFinding(reply({ shown: true, finding: " " })), readFinding(reply({ shown: true, finding: "cut" }, "max_tokens")), readFinding({})], [null, null, null, null], "a reply without both parts, or cut short, is dropped");

// HOP-75: comparisons.
const R = ["a", "b", "c", "d"].map((id) => ({ id, title: id.toUpperCase() })), mk = (s) => [...s].map((x, i) => ({ id: R[i].id, mark: { y: "yes", n: "no", u: "unclear" }[x], seen: "x" }));
const cmp = (o) => readComparison({ lens: " First  screen ", baseline: "a", patterns: [{ pattern: "Few", marks: mk("ynyu") }, { pattern: "Many", marks: mk("nyyn") }], ...o }, R);
const good = cmp({});
same([good.lens, good.patterns.length], ["First screen", 2], "a whole comparison is taken, its lens tidied");
const counted = countComparison(good, ["a", "b", "c", "d"]);
same(counted.patterns.map((p) => [p.pattern, p.yes, p.of, p.baseline.mark]), [["Many", 2, 3, "no"], ["Few", 1, 3, "yes"]], "the baseline isn't counted, unclear counts in the whole, commonest first");
const later = countComparison(good, ["a", "b", "c", "e"]);
same([later.patterns[0].of, later.not_compared], [2, ["e"]], "a reference gone drops out, one added since is named");
same(countComparison(good, ["b", "c", "d"]).baseline, null, "a baseline that has left is dropped");
const bad = (o) => cmp(o).error ?? "taken";
same(bad({ patterns: [{ pattern: "P", marks: mk("yyy") }] }), "“P” leaves out D. Mark every reference; use unclear where the picture doesn't show it.", "a skipped reference is refused by name");
same([{ patterns: [{ pattern: "P", marks: [...mk("yyyy"), mk("y")[0]] }] }, { patterns: [{ pattern: "P", marks: mk("yyyy").map((m) => ({ ...m, seen: " " })) }] }, { patterns: [{ pattern: "P", marks: mk("yyyx") }] },
  { patterns: [{ pattern: "P", marks: [...mk("yyyy"), { id: "z", mark: "yes", seen: "x" }] }] }, { patterns: [] }, { lens: "" }, { baseline: "z" }, { patterns: [{ pattern: "P", marks: mk("yyyy") }, { pattern: "p", marks: mk("yyyy") }] }]
  .map((o) => bad(o) !== "taken"), Array(8).fill(true), "twice-marked, unexplained, unknown marks, strangers, empties and repeats are refused");

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("all passed");
