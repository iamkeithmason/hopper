// HOP-65: the feed filters' reading of notes (supabase/functions/hopper-api/filters.ts). Pure, no network.
// Run: node --experimental-strip-types tests/filters_check.mjs
import { choices, holdsOf, passes, siteOf } from "../supabase/functions/hopper-api/filters.ts";

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const f = (o = {}) => ({ route: "app", hosts: null, link_kind: null, pictures: 0, clip: false, ...o });

for (const h of ["uk.pinterest.com", "pin.it", "www.pinterest.co.uk"]) check(siteOf(h).label === "Pinterest", `${h} is Pinterest`, siteOf(h));
for (const h of ["x.com", "twitter.com", "mobile.twitter.com"]) check(siteOf(h).v === "x", `${h} is X`, siteOf(h));
for (const h of ["netflix.com", "max.com", "notpinterest.com"]) check(siteOf(h).v === h, `${h} stays itself`, siteOf(h));
check(siteOf("www.newadvent.org").v === "newadvent.org", "www. goes", siteOf("www.newadvent.org"));

check(holdsOf(f({ link_kind: "video", pictures: 3 })) === "video", "a video link is a video before its pictures");
check(holdsOf(f({ link_kind: "social", clip: true })) === "video", "a post with a clip is a video");
check(holdsOf(f({ link_kind: "article", pictures: 2 })) === "set", "two pictures are a set, as on the card's icon");
check(holdsOf(f({ link_kind: "article", pictures: 1 })) === "link" && holdsOf(f({ hosts: ["a.org"] })) === "link", "a link with or without a picture is a link");
check(holdsOf(f({ pictures: 1 })) === "picture" && holdsOf(f()) === "note", "a lone picture, and words only");

check(passes(f({ route: "new" }), { t: "route", v: "app" }) && !passes(f({ route: "share" }), { t: "route", v: "app" }), "both of the app's own routes are Added in Hopper");
check(!passes(undefined, { t: "site", v: "x" }), "a note with no facts passes no filter");

const all = [f({ route: "share", hosts: ["pin.it", "uk.pinterest.com"], link_kind: "article" }), f({ route: "mcp", hosts: ["uk.pinterest.com"], link_kind: "article" }),
  f({ route: "share", hosts: ["youtu.be"], link_kind: "video" }), f()];
let c = choices(all, []);
check(c.site[0].label === "Pinterest" && c.site[0].count === 2, "a note with two Pinterest links counts once", c.site);
check(c.route.map((x) => `${x.v}:${x.count}`).join() === "share:2,app:1,mcp:1", "routes counted, empty ones left out", c.route);
c = choices(all, [{ t: "site", v: "pinterest", label: "Pinterest" }]);
check(c.site.length === 2, "a pick leaves its own group's other choices to switch to", c.site);
check(c.route.map((x) => `${x.v}:${x.count}`).join() === "share:1,mcp:1" && c.holds.length === 1, "and narrows the other groups", c);
c = choices(all, [{ t: "site", v: "youtube", label: "YouTube" }, { t: "route", v: "mcp", label: "Saved by Claude" }]);
check(c.route.some((x) => x.v === "mcp" && x.count === 0), "a pick that leaves nothing still shows, to be taken off", c.route);
console.log(failed ? `\n${failed} failed` : "\nall passed"); process.exit(failed ? 1 : 0);
