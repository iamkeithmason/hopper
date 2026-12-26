// Claude's edits to saved notes (HOP-119) and pictures sent from a chat (HOP-120): what an edit changes, when it is
// refused, when it can be undone, and how a file is told to be a picture. Pure, no network.
// Run: node --experimental-strip-types tests/edits_check.mjs
import { applyEdit, canUndo, excerpt, versionOf } from "../supabase/functions/hopper-api/edits.ts";
import { pictureSize, pictureType } from "../supabase/functions/hopper-api/picture.ts";

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const N = { title: "Unknown typefaces", body: "man. is unidentified.\nSo is Wonderworld. So is this.", why_saved: "Type to name" };
const edit = (ask, n = N, list = false) => applyEdit(n, ask, list);
const refused = (r, re) => "error" in r && re.test(r.error);

let r = edit({ replace: [{ find: "man. is unidentified", with: "man. is Bonhomme Richard" }] });
check(r.changes?.body.after === "man. is Bonhomme Richard.\nSo is Wonderworld. So is this." && Object.keys(r.changes).length === 1, "a replacement changes the text and nothing else", r);
check(refused(edit({ replace: [{ find: "So is", with: "x" }] }), /appear 2 times/), "words that appear twice are refused");
check(edit({ replace: [{ find: "So is", with: "Also", all: true }] }).changes?.body.after.match(/Also/g).length === 2, "unless all is asked for");
check(refused(edit({ replace: [{ find: "man.", with: "x" }, { find: "nowhere", with: "y" }] }), /Replacement 2.*Nothing was changed/), "one that misses stops them all");
check(edit({ replace: [{ find: "man.", with: "$& $1 \\n" }] }).changes?.body.after.startsWith("$& $1 \\n is"), "replacement words are taken literally");
check(edit({ append: "  Later: found.  " }).changes?.body.after.endsWith("this.\n\nLater: found."), "append adds a paragraph");
check(edit({ append: "First" }, { ...N, body: null }).changes?.body.after === "First", "and starts the text of a note without one");
check(edit({ replace: [{ find: "man.", with: "Man." }], append: "End" }).changes?.body.after === "Man. is unidentified.\nSo is Wonderworld. So is this.\n\nEnd", "replace and append together");
check(refused(edit({ text: "All new", append: "x" }), /on its own/), "text doesn't go with append");
check(refused(edit({ text: "  " }), /can't empty/) && refused(edit({ replace: [{ find: N.body, with: "" }] }), /can't empty/), "a note can't be emptied");
check(refused(edit({ text: "x" }, N, true), /checklist/) && "changes" in edit({ title: "x" }, N, true), "a checklist's items are refused, its title isn't");
check(refused(edit({}), /Say what to change/) && refused(edit({ title: 5 }), /must be text/), "nothing to change, or not text, is refused");
check(Object.keys(edit({ title: N.title, why_saved: N.why_saved }).changes).length === 0, "the same words are no change");
r = edit({ title: "", why_saved: " New reason " });
check(r.changes.title.after === null && r.changes.why_saved.after === "New reason" && !r.changes.body, "title and why-saved line are trimmed, and empty clears", r);
check(refused(edit({ title: "x".repeat(301) }), /300/), "a long title is refused");

const v = await versionOf(N);
check(/^[0-9a-f]{12}$/.test(v) && v === await versionOf({ ...N, pinned: true }), "a version ignores everything but the words", v);
check(v !== await versionOf({ ...N, why_saved: "x" }) && await versionOf({ title: "a", body: null, why_saved: null }) !== await versionOf({ title: null, body: "a", why_saved: null }), "and follows each of them");

const ch = edit({ title: "Typefaces, named" }).changes;
check(canUndo({ ...N, title: "Typefaces, named", body: "Keith wrote more" }, ch), "an edit can be undone when another field has moved on");
check(!canUndo({ ...N, title: "Keith's title" }, ch), "not when the field it changed has");

const long = "a ".repeat(2000);
const ex = excerpt({ before: `${long}old${long}`, after: `${long}new${long}` });
check(ex.before.length < 300 && ex.before.includes("old") && ex.after.includes("new") && ex.after.startsWith("…"), "a long change is shown around what changed", ex);

const png = new Uint8Array(24); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); png.set([0, 0, 1, 0x2c], 16); png.set([0, 0, 0, 0xc8], 20);
check(pictureType(png) === "image/png" && pictureSize(png).width === 300 && pictureSize(png).height === 200, "a PNG is known by its bytes, with its size");
const enc = (s) => new TextEncoder().encode(s);
check([enc("<svg xmlns='x'/>"), enc("<html>"), enc("RIFF1234WAVE"), enc("\0\0\0\x18ftypheic"), new Uint8Array(0)].every((b) => pictureType(b) === null), "SVG, HTML, sound, HEIC and an empty file are not");

console.log(failed ? `\n${failed} failed` : "\nall passed"); process.exit(failed ? 1 : 0);
