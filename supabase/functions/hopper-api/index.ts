import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";
import { readPrice, type Price } from "./price.ts";
import { choices, type Facts, FILTER_KINDS, passes, siteOf, validFilter } from "./filters.ts";
import { decode, INLINE_MAX, INLINE_MIN_PX, outlineOf, PAGE_TEXT_MAX, readableParts, type Heading, type InlinePic } from "./readable.ts";
import { clipOf, partsShown, PICTURE_KINDS, type SaveRow, shelve, shelvePage } from "./library.ts";
import { applyEdit, canUndo, type Changes, excerpt, versionOf } from "./edits.ts";
import { IMAGE_TYPES, MAX_IMAGE, pictureSize } from "./picture.ts";
import { fromFx, shareBlurb, xErrorPage } from "./xpost.ts";
import { BRIEF_MAX, type Comparison, countComparison, evidenceText, FINDING_MAX, findingRequest, LOOKING_MAX, lookingLines, readComparison, readFinding, readQuestions, sectionMax } from "./study.ts";
import { AUTO_FULL_PER_DAY, BORROWS, decide, MEDIA } from "./routing.ts";
// Most pictures Keith can put on one note from the app: a gallery of dropped screenshots (raised from 4, 9 Dec 2026).
const NOTE_IMAGES = 12;

// Hopper's private API for the web app.
// Every request must carry a Supabase Auth access token for the owner's email (hopper.settings 'owner_email').
// Locked notes never return their body, summary or tags: only id, title, date and the lock.
// "pin_project" { project_id, pinned } pins a project pill to the front of the row (HOP-13).
// "style_project" { project_id, ink?, icon? | auto } sets a project's ink and icon, or lets Hopper choose (8 Dec 2026).
// POST body: { action: "projects" | "create_project" | "topics" | "feed" | "search" | "note" | "capture" | "bin" | "restore" | "empty_bin" | "event", ... }
// "capture" also takes, from the invoke token only, projects: exact project names to file the note in (hopper-mcp);
// from Keith's app, project_id: the project page images were dropped on.
// "capture" of a bare link already in Hopper returns that note with already: true instead of saving it again (X posts
// match by status id, whatever share tags the link carries); again: true saves a second copy.
// "capture" records its route (HOP-43): route "share" or "new" from the app, "extension" (with the browser's user_agent)
// from hopper-clip, "mcp" for source "assistant"; capture_device comes from the user agent.
// "capture" also takes image_urls (fetched and kept by Hopper), screenshot (first screen and whole page of the url,
// from the screenshot function on the Vercel app) and, from the invoke token only, source: "assistant".
// "screenshot" { id, url?, views? } adds page screenshots to an existing note (its link, or another page as a new link), or retakes them.
// HOP-69: "capture" decides by itself whether a saved page gets the full capture (routing.ts), after the reply, and again
// when the reason for saving changes ("update"); notes.capture_log says which ran and why. screenshot true or false
// settles it. "upgrade" { id, borrow? } runs the full capture on any saved page later, and waits for the screenshots.
// "states" { id, url?, steps, view?, replace? } opens menus and walks a flow on a saved page and keeps each captured state
// (HOP-70): ok: true with what was kept, or stuck { step, why } and look (the screen and the names on it) with nothing kept.
// steps: [] only looks. replace: true takes the page's earlier states off once the new ones are in.
// "prune_shots" (invoke token only) removes screenshot files no attachment points at.
// "hash_images" (invoke token only) fills content_sha256 for images stored before byte dedupe, 25 a call.
// "capture" also takes transcript (and transcript_language) for a video url, read off the page by the extension (HOP-61);
// hopper-transcript summarises it in the background. "note" returns each link's transcript_summary.
// "capture" from the extension also takes page_text (HOP-66): the page's text as Keith's browser shows it, signed in,
// kept on the link when it is longer than what Hopper's own signed-out fetch got.
// "note" also returns the note's aesthetic tags and, for images judged design references, their design read.
// Bin: "delete" moves a note to the Bin (deleted_at); the nightly hopper-bin job erases it after BIN_DAYS.
// Binned notes are hidden from the feed, search, related notes, projects and the AI, and can't be edited until restored.
// HOP-112: a phone share ("capture" with route "share") joins the share just before it when a site blocks Hopper:
// pictures shared within five minutes of a picture-site or unread link go on that link's note, and a picture-site link
// shared within five minutes of a picture-only share goes on that picture's note. The reply then has joined
// { id, title, images | url }; "unjoin" { id, images | url } takes them off again (the app then saves the share on
// its own with join: false).
// "refetch" { id } reads a note's page again, plainly and then in a real browser (HOP-50); "add_images" { id, images }
// adds pictures to a saved note. Captures whose page refuses the fetch get the same browser rescue in the background.
// "remove_image" / "replace_image" { id, image_id, image? } change Keith's own pictures on a note (HOP-54).
// Cards and "note" carry display_title where the title is missing or a file or site name (HOP-36).
// HOP-119: "claude_edit" { id, version, title?, text?, replace?, append?, why_saved? } (invoke token only, from hopper-mcp)
// changes a saved note's words when Keith asks Claude to, keeping what they were in hopper.note_edits; "undo_edit" { id }
// puts the last one back, unless the words have changed again since. "note" returns claude_edit { at, can_undo }.
// HOP-120: "capture" and "add_images" also take upload_ids (invoke token only): pictures Claude sent to hopper-mcp's
// one-time upload addresses, waiting in hopper.image_uploads.
// HOP-73, studies: a study is a project of kind "study". "create_study" { name, brief, questions } makes one (its questions are
// its sections); "study" { project_id } returns its brief, questions, references and what was made from it; "study_findings"
// { project_id } drafts the findings still missing (Claude Haiku, from the page's stored words, reads and screens, through notes_for_ai);
// "update_study" { project_id, kind?, brief?, questions?, references? } changes it, turns a project into a study or back, and
// files references under questions; "set_finding" { project_id, id, finding, shown } keeps Keith's own finding (HOP-123), and
// finding: null hands the reference back to Hopper.
// HOP-75: "save_comparison" { project_id, lens, baseline?, patterns: [{ pattern, marks: [{ id, mark, seen }] }] } keeps Claude's
// comparison of a study's references, in place of any earlier one with the same lens; "study" returns them, counted here;
// "delete_comparison" { project_id, id } removes one.
// "measure" { id, url? } measures a captured page's motion and type (HOP-55, 56, 57); desktop captures do it in the background.
// Book pages (3 Dec 2026): "capture" takes book_page (Keith's Book page switch: medium 'book-page', stated); "note"
// returns book (what hopper-book found, and the other notes from the same book) and each image's transcribed text;
// "book" { id, answer: "yes" | "no" | "set" | "not_pages", candidate?, title?, author? } is Keith's answer to it.
// Desktop gallery (4 Dec 2026): "note" gives each image its swatches (the measured palette, largest share first), and
// "same_look" { id, image_id? } returns the notes whose pictures look most like it: palette closeness, then shared
// aesthetic tags and visual moves. Measured numbers only, no model call.
// Search by colour (10 Dec 2026): "search" reads colour words and hex codes in the query ("navy", "teal and orange",
// "pale pink type", "#3a5f8a") and brings first the notes whose pictures carry them, from each picture's measured
// palette; it returns colour { name, swatches, notes, order, board }. Measured numbers only, no model call.
// Library (HOP-121): "library" gives the saved designs that aren't illustrations or photos, each with its feels, type
// styles, palette and grid picture, and the list of feels; { pictures: true } gives the illustrations and photos, colours
// only. "library_save" { id } gives one save's words and full picture. "set_feels" { id, feels } is Keith's own choice of
// up to three (the sort never changes it), and { id, feels, undo: true } puts Hopper's back. Unlocked notes only.
// "library_pages" gives every captured page with its named sections and small pictures (HOP-122), and "library_page" { id }
// one page's full pictures, phone screen and page read. Unlocked notes only.
// Sections (7 Dec 2026, hybrid topics): a project can have its own sections (hopper.sections), which replace the shared
// tagger topics as its topic cards. "topics" returns a sectioned project's sections; "feed" and "stacked" read topic as
// a section name there. "create_section" { project_id, name }, "rename_section" { section_id, name },
// "delete_section" { section_id } (notes stay in the project); "feed" { unsorted: true } is a sectioned project's inbox
// (notes in none of its sections, each with a guessed section as suggest) and returns the count as unsorted; "delete_project" { project_id, preview?, bin_notes? }, and "tag" { kind: "section", section_id } files a note.

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const storage = createClient(URL_, SERVICE).storage.from("hopper-images");
// @ts-ignore Supabase global is provided by the edge runtime
const session = new Supabase.ai.Session("gte-small");
const BIN_DAYS = 7;
const TRANSCRIPT_MAX = 400_000; // characters of a video transcript kept (HOP-61); about five hours of speech

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "content-type": "application/json" } });
const IN_BIN = () => json({ error: "This note is in the Bin. Restore it first.", in_bin: true }, 409);
const erasesAt = (d: any) => (d ? new Date(new Date(d).getTime() + BIN_DAYS * 864e5).toISOString() : null);

// The sha256 of an image's bytes (attachments.content_sha256): the same picture is kept once per note, whatever address
// it came from. Screenshots are hashed too but never skipped: each is its own capture.
async function bytesHash(b: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", b as BufferSource);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function sameOnNote(noteId: string, hash: string) {
  const [row] = await sql`select id, image_role from hopper.attachments where note_id = ${noteId} and content_sha256 = ${hash} limit 1`;
  return row ?? null;
}

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function owner(req: Request) {
  // Server-side callers (database jobs, tests) can use the Vault invoke token instead of a sign-in.
  const tok = req.headers.get("x-hopper-token");
  if (tok) {
    const [{ value: want }] = await sql`select value from hopper.settings where key = 'invoke_token_sha256'`;
    return (await sha256(tok)) === want ? { email: "service" } : null;
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { authorization: auth, apikey: ANON } });
  if (!r.ok) return null;
  const u = await r.json();
  const [row] = await sql`select value from hopper.settings where key = 'owner_email'`;
  if (!row || !u?.email || u.email.toLowerCase() !== row.value.toLowerCase()) return null;
  return u;
}

// Signed addresses are reused (11 Dec 2026, Storage egress): each is made for 7 days and handed out again until it has
// under 2 days left, so a picture keeps one address and the browser and the CDN can cache it. Signing afresh on every
// call (as before) gave each picture a new address each time, so every board loaded every original again.
const SIGN_FOR_S = 7 * 24 * 3600;
async function signed(paths: string[]) {
  const clean = [...new Set(paths.filter(Boolean))];
  const out: Record<string, string> = {};
  if (!clean.length) return out;
  const have = await sql`select path, url from hopper.signed_urls
                         where path = any(${sql.array(clean)}::text[]) and expires_at > now() + interval '2 days'`;
  for (const h of have as any[]) out[h.path] = h.url;
  const need = clean.filter((p) => !out[p]);
  if (!need.length) return out;
  const { data } = await storage.createSignedUrls(need, SIGN_FOR_S);
  const fresh = (data ?? []).filter((d: any) => d.signedUrl && d.path);
  for (const d of fresh) out[d.path!] = d.signedUrl;
  if (fresh.length) {
    await sql`insert into hopper.signed_urls (path, url, expires_at)
              select p, u, now() + make_interval(secs => ${SIGN_FOR_S - 60}) from unnest(${sql.array(fresh.map((d: any) => d.path))}::text[], ${sql.array(fresh.map((d: any) => d.signedUrl))}::text[]) as x(p, u)
              on conflict (path) do update set url = excluded.url, expires_at = excluded.expires_at`.catch(() => null);
  }
  return out;
}

// Pictures in a grid (cards, project and board covers, topic cards) use their small WebP copy (hopper-thumb) where it
// has been made, keyed by the original's path so callers don't change; the note view keeps the original.
async function gridSigned(paths: string[]) {
  const clean = [...new Set(paths.filter(Boolean))];
  if (!clean.length) return {} as Record<string, string>;
  const th = new Map((await sql`select distinct on (storage_path) storage_path, thumbnail_path from hopper.attachments
                                where storage_path = any(${sql.array(clean)}::text[]) and thumbnail_path is not null` as any[])
                     .map((r) => [r.storage_path, r.thumbnail_path]));
  const urls = await signed(clean.map((p) => th.get(p) ?? p));
  const out: Record<string, string> = {};
  for (const p of clean) { const u = urls[th.get(p) ?? p]; if (u) out[p] = u; }
  return out;
}

// A clip's motion sheets (hopper-motion) are files of their own beside it.
const sheetPaths = (a: any): string[] => (a.video_motion?.sheets ?? []).map((x: any) => x.path).filter(Boolean);

// Erase binned notes for good, with their image files. Only touches notes already in the Bin.
async function erase(ids: string[]) {
  if (!ids.length) return 0;
  const atts = await sql`select a.storage_path, a.video_path, a.video_motion from hopper.attachments a join hopper.notes n on n.id = a.note_id
                         where a.note_id = any(${sql.array(ids)}::uuid[]) and n.deleted_at is not null`;
  const gone = await sql`delete from hopper.notes where id = any(${sql.array(ids)}::uuid[]) and deleted_at is not null returning id`;
  const paths = atts.flatMap((a: any) => [a.storage_path, a.video_path, ...sheetPaths(a)]).filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) await storage.remove(paths.slice(i, i + 100));
  return gone.length;
}

// A note that is only a link (pasted into a new note, or shared without its own text) becomes a bookmark:
// the link is stored as a link, and its page's title, description and image are fetched so the note
// can be shown, searched and filed. Best-effort: a page that won't load just leaves the bare link.
const URL_RE = /https?:\/\/[^\s<>"']+/i;
const onlyUrl = (t: string | null) => (t && URL_RE.test(t) && t.replace(URL_RE, "").trim() === "" ? t.match(URL_RE)![0] : null);

// Video sites block plain page fetches from servers, so use their oEmbed endpoints instead.
const YT = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;
const OEMBED: [RegExp, string, string][] = [
  [YT, "youtube", "https://www.youtube.com/oembed?format=json&url="],
  [/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/i, "vimeo", "https://vimeo.com/api/oembed.json?url="],
];

// HOP: images behind links. Hopper keeps its own copy of the picture when a shared link is one: an image
// address (opened on its own in a browser tab, say), or a page on a picture site, where the page's preview
// image is the thing being saved. Picture-site links carry tokens or move, so a stored address can stop working.
// Article and video previews stay as links: their pictures are decoration, not what was saved.
const PICTURE_SITES = /(^|\.)(pinterest\.[a-z.]+|pin\.it|pinimg\.com|behance\.net|dribbble\.com|deviantart\.com|wixmp\.com|artstation\.com|are\.na|flickr\.com|unsplash\.com|instagram\.com|tumblr\.com|cosmos\.so|savee\.it)$/i;
const UA = "Mozilla/5.0 (compatible; Hopper/1.0; personal notes app)";
type Picture = { bytes: Uint8Array; mime: string; source: string };

const hostOf = (u: string) => { try { return new URL(u).hostname; } catch { return ""; } };
const pictureSite = (...urls: string[]) => urls.some((u) => PICTURE_SITES.test(hostOf(u)));

// The body of a response, if it is an image Claude can read and not too big. Otherwise null (and the body is let go).
async function readPicture(r: Response, source: string): Promise<Picture | null> {
  const mime = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!r.ok || !IMAGE_TYPES[mime] || Number(r.headers.get("content-length") ?? 0) > MAX_IMAGE) { await r.body?.cancel(); return null; }
  const bytes = new Uint8Array(await r.arrayBuffer());
  return bytes.length && bytes.length <= MAX_IMAGE ? { bytes, mime, source } : null;
}

// Never ask for AVIF: image CDNs (Next.js, Cloudinary) serve it when asked, and Hopper can't store or read it.
async function fetchPicture(url: string, referer?: string): Promise<Picture | null> {
  try {
    const headers: Record<string, string> = { "user-agent": UA, accept: "image/webp,image/png,image/jpeg,image/gif;q=0.9,image/*;q=0.5" };
    if (referer) headers.referer = referer;
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(8000), headers });
    return await readPicture(r, url);
  } catch (_) { return null; }
}

// Store the picture as the note's image, unless the note already has images (shared files win).
// Safe to run again: the source address is the attachment's original_file, unique per note.
// HOP-113: a page's preview picture kept from an article (not a picture site) is stored as link/<note>/preview.<ext>.
// The design sweep (hopper-design) and the design step's counts skip these unless the picture is named.
const MAX_PREVIEW = 2_000_000;
const PREVIEW_SQL = `a.storage_path like 'link/%/preview.%'`;
async function keepPicture(noteId: string, p: Picture, preview = false) {
  const [{ c }] = await sql`select count(*)::int as c from hopper.attachments where note_id = ${noteId} and coalesce(image_role, '') not in ('inline', 'state')`;
  if (c > 0) return false;
  const path = `link/${noteId}/${preview ? "preview" : "0"}.${IMAGE_TYPES[p.mime]}`;
  const { error } = await storage.upload(path, p.bytes, { contentType: p.mime, upsert: true });
  if (error) return false;
  const size = pictureSize(p.bytes);
  const rows = await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, content_sha256)
            values (${noteId}, ${p.source}, ${path}, ${p.mime}, ${size?.width ?? null}, ${size?.height ?? null}, ${await bytesHash(p.bytes)})
            on conflict (note_id, original_file) do nothing returning id`;
  return rows.length > 0;
}

// X (Twitter) posts: the page's preview carries only the first picture, so a post with several images lost the rest.
// X's own embed service (the one embedded posts on other sites use; free, no sign-in) gives the post's text and every
// photo. Each photo becomes one of the note's images (four at most, in the post's order). A video or GIF becomes an
// image too, its poster frame, and the clip itself is kept beside it (attachments.video_path) so it plays in Hopper.
const X_STATUS = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^/]+\/status(?:es)?\/(\d+)/i;
type XClip = { poster: string; src: string; ms: number | null; gif: boolean };
type XPost = { text?: string; author?: string; photos: string[]; clips: XClip[] };
async function xPost(url: string): Promise<XPost | null> {
  const id = url.match(X_STATUS)?.[1];
  if (!id) return null;
  try {
    const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
    const r = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${token}`,
      { signal: AbortSignal.timeout(6000), headers: { "user-agent": UA } }).catch(() => null);
    // 18 Dec 2026: X refuses this for every post, so fxtwitter gives the post instead (text, photos and clips).
    let j: any = null;
    if (r?.ok) j = await r.json().catch(() => null); else await r?.body?.cancel();
    if (!j?.text && !j?.mediaDetails) j = fromFx(await fxPost(id));
    if (!j) return null;
    const media: any[] = Array.isArray(j.mediaDetails) ? j.mediaDetails : [];
    const photos: string[] = [], clips: XClip[] = [];
    for (const m of media) {
      if (photos.length >= 4) break;
      const pic = typeof m?.media_url_https === "string" ? xPhoto(m.media_url_https) : null;
      if (!pic) continue;
      if (m.type === "video" || m.type === "animated_gif") {
        const ms = Number(m.video_info?.duration_millis) || null;
        const src = xClip(m.video_info?.variants, ms);
        if (src) clips.push({ poster: pic, src, ms, gif: m.type === "animated_gif" });
      }
      photos.push(pic);
    }
    if (!photos.length && Array.isArray(j.photos)) {
      for (const ph of j.photos.slice(0, 4)) { const u = typeof ph?.url === "string" ? xPhoto(ph.url) : null; if (u) photos.push(u); }
    }
    let text = typeof j.text !== "string" ? undefined : j.whole ? xWords(j.text) ?? undefined : decode(j.text.replace(/\s*https:\/\/t\.co\/\w+$/, ""));
    // HOP-89: a long post (a "note tweet", over 280 characters) comes cut short here, with note_tweet holding only an id.
    if (!j.whole && (j.note_tweet || (text && text.length >= 270))) {
      const full = await xLongText(id);
      if (full && full.length > (text?.length ?? 0)) text = full;
    }
    const author = j.user?.name && j.user?.screen_name ? `${j.user.name} (@${j.user.screen_name})` : undefined;
    return { text: text || undefined, author, photos, clips };
  } catch (_) { return null; }
}
// The whole text of a long X post. X's embed service cuts it at about 280 characters, so it comes from fxtwitter
// (api.fxtwitter.com: free, no key, the service behind fxtwitter.com link previews), asked only for long posts.
// Null when it can't be had; the cut text then stands.
async function xLongText(id: string): Promise<string | null> {
  const t = await fxPost(id);
  return xWords(typeof t?.raw_text?.text === "string" ? t.raw_text.text : typeof t?.text === "string" ? t.text : null);
}
// Line breaks are kept: long posts are often lists.
const xWords = (raw: string | null) =>
  raw ? raw.replace(/\s*https:\/\/t\.co\/\w+$/, "").split("\n").map(decode).join("\n").replace(/\n{3,}/g, "\n\n").trim() || null : null;
async function fxPost(id: string): Promise<any | null> {
  try {
    const r = await fetch(`https://api.fxtwitter.com/status/${id}`, { signal: AbortSignal.timeout(6000), headers: { "user-agent": UA } });
    if (!r.ok) { await r.body?.cancel(); return null; }
    return (await r.json())?.tweet ?? null;
  } catch (_) { return null; }
}
// The note already holding a link, oldest first, or null. Binned notes don't count. An X post matches by its status id
// whatever the host (x.com, twitter.com, mobile.), handle or share tags: X's share sheet adds ?s= and a different ?a=
// each time, so the same post shared five times looked like five links (5 Dec 2026). Other links match with tracking
// parameters (cleanUrl) and a trailing slash ignored.
const xStatusPattern = (id: string) => `^https?://(www\\.|mobile\\.)?(x|twitter)\\.com/[^/?#]+/status(es)?/${id}([/?#]|$)`;
async function savedAlready(url: string) {
  const xid = url.match(X_STATUS)?.[1];
  if (xid) {
    const [row] = await sql`select n.id, n.title, n.created_at, n.is_locked from hopper.note_links l join hopper.notes n on n.id = l.note_id
                            where n.deleted_at is null and l.url ~* ${xStatusPattern(xid)} order by n.created_at limit 1`;
    return row ?? null;
  }
  const clean = cleanUrl(url).replace(/\/+$/, "");
  const forms = [...new Set([url, url.replace(/\/+$/, ""), clean, clean + "/"])];
  const [row] = await sql`select n.id, n.title, n.created_at, n.is_locked from hopper.note_links l join hopper.notes n on n.id = l.note_id
                          where n.deleted_at is null and l.url = any(${forms}::text[]) order by n.created_at limit 1`;
  return row ?? null;
}

// pbs.twimg.com/media/ABC.jpg becomes pbs.twimg.com/media/ABC?format=jpg&name=large (up to 2048 px, the size X shows).
// Video poster frames (amplify_video_thumb, ext_tw_video_thumb, tweet_video_thumb) are sized the same way.
function xPhoto(u: string): string | null {
  const m = u.match(/^https:\/\/pbs\.twimg\.com\/((?:media|(?:amplify_video|ext_tw_video|tweet_video)_thumb)\/[\w/-]+?)(?:\.(jpg|jpeg|png|webp))?(?:\?|$)/i);
  if (!m) return null;
  let fmt = m[2] ?? "jpg";
  try { fmt = m[2] ?? new URL(u).searchParams.get("format") ?? "jpg"; } catch (_) { /* keep jpg */ }
  return `https://pbs.twimg.com/${m[1]}?format=${fmt.toLowerCase().replace("jpeg", "jpg")}&name=large`;
}
// The clip Hopper keeps: the sharpest MP4 at or under 720p (about 2.2 Mbit/s, roughly 5 MB for 20 seconds), or a
// smaller one when that would pass CLIP_MAX. GIFs come as one silent MP4 with no bitrate. Null when none fits.
const CLIP_MAX = 25_000_000, CLIP_RATE = 2_500_000;
function xClip(variants: any, ms: number | null): string | null {
  const mp4 = (Array.isArray(variants) ? variants : [])
    .filter((v: any) => v?.content_type === "video/mp4" && typeof v.url === "string" && /^https:\/\/video\.twimg\.com\//.test(v.url))
    .map((v: any) => ({ url: v.url as string, rate: Number(v.bitrate) || 0 }))
    .filter((v) => v.rate <= CLIP_RATE && (!ms || (v.rate * ms) / 8000 <= CLIP_MAX))
    .sort((a, b) => b.rate - a.rate);
  return mp4[0]?.url ?? null;
}
// Store each clip beside its poster frame (already one of the note's images). Best-effort, one at a time: a clip that
// won't download, is bigger than CLIP_MAX, or whose poster isn't on the note is skipped, and the poster stands alone.
async function keepClips(noteId: string, clips: XClip[]) {
  let added = 0;
  for (const c of clips) {
    const [a] = await sql`select id, storage_path from hopper.attachments
                          where note_id = ${noteId} and original_file = ${c.poster} and video_path is null`;
    if (!a?.storage_path) continue;
    try {
      const r = await fetch(c.src, { signal: AbortSignal.timeout(30000), headers: { "user-agent": UA } });
      const len = Number(r.headers.get("content-length")) || 0;
      if (!r.ok || len > CLIP_MAX || !/^video\/mp4/.test(r.headers.get("content-type") ?? "video/mp4")) { await r.body?.cancel(); continue; }
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (!bytes.length || bytes.length > CLIP_MAX) continue;
      const path = a.storage_path.replace(/\.\w+$/, "") + ".mp4";
      const { error } = await storage.upload(path, bytes, { contentType: "video/mp4", upsert: true });
      if (error) continue;
      await sql`update hopper.attachments set video_path = ${path}, video_ms = ${c.ms}, video_loops = ${c.gif}, video_motion = null where id = ${a.id}`;
      added++;
    } catch (_) { /* the poster stands alone */ }
  }
  return added;
}

// Keep a post's pictures as the note's images, in the post's order. Skipped when the note has images that came from
// elsewhere (shared files win, as in keepPicture); safe to run again, since each address is the attachment's
// original_file and bytes already on the note are not stored twice. Returns how many were added.
async function keepPictures(noteId: string, srcs: string[], referer: string) {
  const own = await sql`select original_file from hopper.attachments where note_id = ${noteId}`;
  if (own.some((a: any) => !srcs.includes(a.original_file))) return 0;
  let added = 0;
  for (const [i, src] of srcs.entries()) {
    if (own.some((a: any) => a.original_file === src)) continue;
    const p = await fetchPicture(src, referer);
    if (!p) continue;
    const hash = await bytesHash(p.bytes);
    if (await sameOnNote(noteId, hash)) continue;
    const path = `link/${noteId}/x${i}.${IMAGE_TYPES[p.mime]}`;
    const { error } = await storage.upload(path, p.bytes, { contentType: p.mime, upsert: true });
    if (error) continue;
    const size = pictureSize(p.bytes);
    const rows = await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, content_sha256)
              values (${noteId}, ${src}, ${path}, ${p.mime}, ${size?.width ?? null}, ${size?.height ?? null}, ${hash})
              on conflict (note_id, original_file) do nothing returning id`;
    added += rows.length;
  }
  return added;
}

type PageMeta = { url: string; title?: string; text?: string; body?: string; image?: string; ok: boolean; kind?: string; provider?: string; media_id?: string; picture?: Picture; status?: number; price?: Price; inline?: InlinePic[]; outline?: Heading[] };

// HOP-50: tracking parameters say nothing about the page, and some sites refuse odd query strings, so they are
// dropped before fetching (the saved address keeps them). A page that refuses Hopper is asked once more as a browser.
const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|igsh|_hsenc|_hsmi|ref_src|si)$/i;
function cleanUrl(u: string) {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (TRACKING.test(k)) x.searchParams.delete(k);
    return x.href;
  } catch { return u; }
}
const BROWSER_HEADERS = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "accept-language": "en-GB,en;q=0.9",
};
// Sign-in walls and bot checks: a page whose title says so wasn't really read.
const WALL = /just a moment|attention required|access denied|are you a (robot|human)|verify you are human|captcha|forbidden|\b403\b|security check|^(log|sign) ?in\b/i;
async function pageMeta(url: string): Promise<PageMeta> {
  const out: PageMeta = { url, ok: false };
  try {
    for (const [re, provider, endpoint] of OEMBED) {
      const m = url.match(re);
      if (!m) continue;
      const canonical = provider === "youtube" ? `https://www.youtube.com/watch?v=${m[1]}` : url;
      const r = await fetch(endpoint + encodeURIComponent(canonical), { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = await r.json();
        return { url, title: j.title, text: j.author_name ? `Video by ${j.author_name}` : undefined, image: j.thumbnail_url,
                 ok: true, kind: "video", provider, media_id: m[1] };
      }
    }
    const wiki = url.match(/^https?:\/\/([a-z]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i);
    if (wiki) {
      const r = await fetch(`https://${wiki[1]}.wikipedia.org/api/rest_v1/page/summary/${wiki[2]}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = await r.json();
        return { url, title: j.title, text: j.extract, image: j.thumbnail?.source, ok: true };
      }
    }
    const target = cleanUrl(url);
    let r = await fetch(target, { redirect: "follow", signal: AbortSignal.timeout(7000),
      headers: { "user-agent": UA, "accept-language": "en-GB,en;q=0.8" } });
    if (!r.ok && r.status !== 404 && r.status !== 410) {
      await r.body?.cancel();
      r = await fetch(target, { redirect: "follow", signal: AbortSignal.timeout(7000), headers: BROWSER_HEADERS });
    }
    out.url = r.url || url;
    out.status = r.status;
    if (!r.ok) { await r.body?.cancel(); return out; }
    if ((r.headers.get("content-type") ?? "").toLowerCase().startsWith("image/")) {
      // The link is the picture itself: keep it, and call the link fine even though there is no page.
      out.picture = (await readPicture(r, out.url)) ?? undefined;
      out.ok = Boolean(out.picture);
      if (out.picture) out.image = out.url;
      return out;
    }
    const html = (await r.text()).slice(0, 400000);
    const meta = (k: string) => {
      const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, "i"))
        ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, "i"));
      return m ? decode(m[1]) : undefined;
    };
    const tag = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    out.title = meta("og:title") ?? meta("twitter:title") ?? (tag ? decode(tag[1]) : undefined);
    out.text = meta("og:description") ?? meta("description") ?? meta("twitter:description");
    if (!out.text) {
      const para = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => decode(m[1].replace(/<[^>]+>/g, ""))).find((t) => t.length > 80);
      if (para) out.text = para.slice(0, 600);
    }
    out.image = meta("og:image") ?? meta("twitter:image");
    out.price = readPrice(html) ?? undefined; // HOP-47
    const outline = outlineOf(html); if (outline.length) out.outline = outline; // HOP-69
    const parts = readableParts(html);
    out.body = parts.text;
    if (parts.text && parts.images.length) out.inline = parts.images;
    out.ok = Boolean(out.title || out.text);
  } catch (_) { /* leave the bare link */ }
  return out;
}

// Search weights (HOP-34, the same as hopper-mcp's): a keyword hit adds this to the semantic score, by the best field
// it lands in. Semantic-only hits under SEM_FLOOR are left out: gte-small scores noise at 0.80 to 0.82 (Keith chose 0.82).
const KW = { title: 0.2, tag: 0.15, summary: 0.1, body: 0.05 };
const SEM_FLOOR = 0.82;
// Search by looks (8 Dec 2026): the query also becomes a CLIP vector (the Vercel app's /api/embed) and is matched
// against every picture's look vector (hopper.look_vectors), so "misty ruins" finds pictures of misty ruins whether or
// not a read mentions them. CLIP scores text against pictures low (0.2 to 0.35): a note's best picture must reach
// LOOK_FLOOR, and its look score is mapped onto the semantic scale (LOOK_FLOOR lands on SEM_FLOOR) so both rank together.
// If the embedding call fails or is slow, search goes on without looks.
const LOOK_FLOOR = 0.26;
const LOOK_SCALE = 1.2;
// A new project's suggestions (9 Dec 2026): at most this many, by meaning and by look together.
const NEW_PROJECT_SUGGESTIONS = 40;
async function lookVec(q: string): Promise<string | null> {
  try {
    const [cfg] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
      (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
    if (!cfg?.shot_url || !cfg?.tok) return null;
    const r = await fetch(String(cfg.shot_url).replace(/\/api\/shot$/, "/api/embed"), {
      method: "POST", signal: AbortSignal.timeout(12000),
      headers: { "content-type": "application/json", "x-shot-token": cfg.tok }, body: JSON.stringify({ texts: [q] }) });
    const j = await r.json().catch(() => ({}));
    const v = r.ok ? j?.vectors?.[0] : null;
    return Array.isArray(v) && v.length ? JSON.stringify(v) : null;
  } catch (_) { return null; }
}
// Smart boards (7 Dec 2026): Hopper groups notes by what they are, from its own reads, so Keith files nothing. A note
// sits on a board when at least a third of its read pictures (its own, a page's figures and first screens) are of that
// board's kinds, or when its medium says so (a stated or inferred app-screen, print-page, book-page or video). A note
// can sit on several boards. Boards under MIN_BOARD notes stay hidden. `words` are what a search can call the board.
const BOARDS = [
  { key: "app", name: "App screens", kinds: ["app-ui", "dashboard"], media: ["app-screen"],
    words: ["app screenshots", "app screenshot", "app screens", "app screen", "app ui", "app uis", "app design", "app designs", "mobile apps", "mobile app", "apps", "app"] },
  { key: "web", name: "Websites", kinds: ["web-ui"], media: [],
    words: ["websites", "website", "web design", "web designs", "landing pages", "landing page", "web pages", "sites"] },
  { key: "type", name: "Type and lettering", kinds: ["typography"], media: [],
    words: ["typefaces", "typeface", "type specimens", "type specimen", "fonts", "font", "typography", "lettering", "hand lettering", "calligraphy", "type"] },
  { key: "identity", name: "Logos and identity", kinds: ["brand-identity", "logo", "packaging"], media: [],
    words: ["logos", "logo", "brand identity", "brand identities", "branding", "brand boards", "identity", "packaging"] },
  { key: "illustration", name: "Illustration", kinds: ["illustration"], media: [],
    words: ["illustrations", "illustration", "drawings", "artwork"] },
  { key: "palette", name: "Colour palettes", kinds: ["palette"], media: [],
    words: ["colour palettes", "color palettes", "colour palette", "color palette", "palettes", "palette", "colour schemes", "color schemes"] },
  { key: "print", name: "Print and editorial", kinds: ["editorial", "poster"], media: ["print-page"],
    words: ["print layouts", "editorial", "magazine layouts", "magazines", "posters", "poster", "print"] },
  { key: "game", name: "Game and rulebook pages", kinds: ["game-layout"], media: [],
    words: ["rulebook pages", "rulebook layouts", "rulebooks", "rulebook", "game layouts", "game pages"] },
  { key: "chart", name: "Charts and diagrams", kinds: ["data-viz", "diagram"], media: [],
    words: ["charts", "chart", "diagrams", "diagram", "data viz", "data visualisation", "data visualization", "flows", "sitemaps"] },
  { key: "photo", name: "Photography", kinds: ["photography", "product", "interior"], media: [],
    words: ["photography", "photographs", "photos", "photo"] },
  { key: "map", name: "Maps", kinds: ["map"], media: [], words: ["maps", "map"] },
  { key: "book", name: "Book pages", kinds: [], media: ["book-page"], words: ["book pages", "book page"] },
  { key: "video", name: "Videos", kinds: [], media: ["video"], words: ["videos", "video", "clips"] },
];
const MIN_BOARD = 3;
// A search with more words than a board's name lifts that board's notes by this much (and lowers their floor by it).
const BOARD_LIFT = 0.04;
// Words around a board's name that don't narrow it: "show me all app screenshots for inspiration" is the whole board.
const FILLER = new Set(["show", "me", "my", "all", "every", "the", "of", "for", "some", "any", "examples", "example", "inspo",
  "inspiration", "references", "reference", "ideas", "screenshots", "screenshot", "screens", "images", "pictures", "saved", "and", "with"]);
// The board a search names, and the words left once its name and filler are taken out.
function boardInQuery(q: string) {
  const text = ` ${q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()} `;
  let best: { board: (typeof BOARDS)[number]; word: string } | null = null;
  for (const board of BOARDS) for (const word of board.words)
    if (text.includes(` ${word} `) && (!best || word.length > best.word.length)) best = { board, word };
  if (!best) return null;
  const rest = text.replace(` ${best.word} `, " ").trim().split(" ").filter((w) => w && !FILLER.has(w));
  return { board: best.board, rest: rest.join(" ") };
}
// Every (note, board) pair for live, unlocked, unarchived notes; one board when `key` is given.
async function boardNotes(key: string | null = null) {
  const pick = BOARDS.filter((b) => !key || b.key === key);
  const kindMap = pick.flatMap((b) => b.kinds.map((k) => [k, b.key]));
  const mediumMap = pick.flatMap((b) => b.media.map((m) => [m, b.key]));
  const kinds = kindMap.map((x) => x[0]), kindBoards = kindMap.map((x) => x[1]);
  const media = mediumMap.map((x) => x[0]), mediumBoards = mediumMap.map((x) => x[1]);
  return await sql`
    with img as (
      select a.note_id, a.design_read->>'kind' as kind from hopper.attachments a
      where a.design_read ? 'kind' and (a.image_role is null or a.image_role in ('figure', 'first-screen-1440'))),
    tot as (select note_id, count(*) as t from img group by note_id),
    km as (select * from unnest(${sql.array(kinds)}::text[], ${sql.array(kindBoards)}::text[]) as m(kind, board)),
    mm as (select * from unnest(${sql.array(media)}::text[], ${sql.array(mediumBoards)}::text[]) as m(medium, board)),
    pairs as (
      select i.note_id, km.board from img i join km on km.kind = i.kind join tot on tot.note_id = i.note_id
      group by i.note_id, km.board, tot.t having count(*)::float8 / tot.t >= 0.34
      union
      select n.id, mm.board from hopper.notes n join mm on mm.medium = n.medium)
    select p.note_id, p.board, n.created_at, n.image_path, n.link_thumb from pairs p join hopper.note_cards n on n.id = p.note_id
    where not n.is_locked and not n.archived and n.deleted_at is null
    order by n.created_at desc`;
}

// A plain search by meaning, words and looks (HOP-34), with smart boards and colours read from the query. Lifted out
// of "search" on 16 Dec 2026 so step-by-step chips (HOP-92) can narrow what it finds.
async function plainSearch(q: string) {
  const [vec, lv] = await Promise.all([embed(q), lookVec(q)]);
  // HOP-34, as in hopper-mcp's search_notes: whole-word keyword hits weighted by field and added to the semantic
  // score; semantic-only hits under SEM_FLOOR left out.
  const word = wordPattern(q);
  // Smart boards: a search that names a board ("app screenshots", "typefaces") brings the whole board.
  const named = boardInQuery(q);
  const onBoard = named ? await boardNotes(named.board.key) : [];
  const boardIds = onBoard.map((r: any) => r.note_id);
  // A list question wants more than the closest few: up to 100 hits (40 before 7 Dec 2026).
  const rows = await sql`
    with sem as (
      select e.note_id from hopper.note_embeddings e order by e.embedding <=> ${vec}::extensions.vector limit 100),
    kw as (
      select n.id as note_id,
        case when n.title ~* ${word} then ${KW.title}::float8
             when exists (select 1 from hopper.note_works nw join hopper.works w on w.id = nw.work_id where nw.note_id = n.id and w.title ~* ${word})
               or exists (select 1 from hopper.note_people np join hopper.people p on p.id = np.person_id where np.note_id = n.id and p.name ~* ${word})
               then ${KW.tag}::float8
             when n.summary ~* ${word} then ${KW.summary}::float8
             else ${KW.body}::float8 end as bonus
      from hopper.notes n
      where not n.is_locked and n.deleted_at is null
        and (n.title ~* ${word} or n.summary ~* ${word} or n.body ~* ${word}
             or exists (select 1 from hopper.attachments a where a.note_id = n.id and a.text_in_image ~* ${word})
             -- A saved link's own words (an X post's text, an article's description) count as the note's body.
             or exists (select 1 from hopper.note_links l where l.note_id = n.id and l.page_text ~* ${word})
             or exists (select 1 from hopper.note_works nw join hopper.works w on w.id = nw.work_id where nw.note_id = n.id and w.title ~* ${word})
             or exists (select 1 from hopper.note_people np join hopper.people p on p.id = np.person_id where np.note_id = n.id and p.name ~* ${word}))
      order by bonus desc limit 100),
    look as (${lv
      ? sql`select v.note_id, max(-(v.embedding <#> ${lv}::extensions.vector)) as look
            from (select note_id, embedding from hopper.look_vectors order by embedding <#> ${lv}::extensions.vector limit 300) v
            group by v.note_id`
      : sql`select null::uuid as note_id, null::float8 as look where false`}),
    cand as (select note_id from sem union select note_id from kw union select note_id from look where look >= ${LOOK_FLOOR}
             union select unnest(${sql.array(boardIds)}::uuid[])),
    hits as (
      select c.note_id,
             greatest(coalesce(1 - (e.embedding <=> ${vec}::extensions.vector), 0) + coalesce(k.bonus, 0),
                      case when l.look >= ${LOOK_FLOOR} then ${SEM_FLOOR} + (l.look - ${LOOK_FLOOR}) * ${LOOK_SCALE} else 0 end) as score,
             coalesce(1 - (e.embedding <=> ${vec}::extensions.vector), 0) as sem, k.bonus, l.look
      from cand c left join hopper.note_embeddings e on e.note_id = c.note_id left join kw k on k.note_id = c.note_id
                  left join look l on l.note_id = c.note_id)
    select n.*, h.score, h.sem, h.bonus, h.look from hits h join hopper.note_cards n on n.id = h.note_id
    where not n.is_locked and n.deleted_at is null
      and (h.bonus is not null or h.sem >= ${SEM_FLOOR} or h.look >= ${LOOK_FLOOR} or h.note_id = any(${sql.array(boardIds)}::uuid[]))
    order by h.score desc limit ${200 + boardIds.length}`;
  let found = rows;
  if (named) {
    const on = new Set(boardIds);
    const plain = (r: any) => r.bonus !== null || r.sem >= SEM_FLOOR || r.look >= LOOK_FLOOR;
    if (!named.rest) {
      // Only the board's name: the whole board, newest first as on the board itself, then other close matches.
      const mine = rows.filter((r: any) => on.has(r.id)).sort((a: any, z: any) => +new Date(z.created_at) - +new Date(a.created_at));
      found = [...mine, ...rows.filter((r: any) => !on.has(r.id) && plain(r)).slice(0, 100)];
    } else {
      // More words ("app screenshots for onboarding", "type scale"): the board's notes get a small lift and a
      // slightly lower bar, and everything is ranked together, so a close note off the board still leads.
      found = rows.filter((r: any) => plain(r) || (on.has(r.id) && r.sem >= SEM_FLOOR - BOARD_LIFT))
        .sort((a: any, z: any) => (z.score + (on.has(z.id) ? BOARD_LIFT : 0)) - (a.score + (on.has(a.id) ? BOARD_LIFT : 0)))
        .slice(0, 100);
    }
  }
  // Search by colour (10 Dec 2026): a search naming colours ("blue", "teal and orange posters", "#3a5f8a") brings
  // the notes whose pictures carry them first: most covered first, or, with other words, closest to those words
  // first. A board named too ("blue posters") keeps them to that board. The plain hits for the whole query follow,
  // so a note called "Blue Note" is still found.
  const col = colourInQuery(q);
  let colour = null;
  if (col) {
    let hits = await colourNotes(col.colours);
    if (named) { const on = new Set(boardIds); hits = hits.filter((h) => on.has(h.id)); }
    const words = (named ? colourInQuery(named.rest)?.rest ?? named.rest : col.rest).trim();
    const cover = new Map(hits.map((h) => [h.id, h.cover]));
    const wv = words ? await embed(words) : null;
    let mine = await sql`
      select n.*, case when ${wv}::text is null then null else 1 - (e.embedding <=> ${wv}::extensions.vector) end as near
      from hopper.note_cards n left join hopper.note_embeddings e on e.note_id = n.id
      where n.id = any(${sql.array(hits.map((h) => h.id))}::uuid[]) and not n.is_locked and n.deleted_at is null`;
    mine = mine.sort((a: any, z: any) => wv ? (z.near ?? 0) - (a.near ?? 0) : cover.get(z.id)! - cover.get(a.id)!).slice(0, 150);
    const ids = new Set(mine.map((r: any) => r.id));
    found = [...mine, ...found.filter((r: any) => !ids.has(r.id))];
    colour = { name: col.colours.map((c) => c.label).join(" and "), swatches: col.colours.map((c) => c.hex), notes: hits.length,
               order: words ? "closest" : "share", board: named ? named.board.name : null };
  }
  return { found, colour, named, boardIds };
}

// ---------- Narrowing a search step by step (HOP-92, 16 Dec 2026) ----------
// A chip is one step: { t: "word", v } searched by meaning; { t: "time", from, to } when it was saved (from inclusive,
// to exclusive); { t: "kind", v: board key }; { t: "colour", v: colour words, hex }; { t: "project", v: id };
// { t: "not", v } leaves out notes with that word; { t: "site" | "route" | "holds", v } are the feed's filters (HOP-65). The app sends what Keith typed as { raw } and gets back what Hopper
// read it as, so "last month", "app screens", "navy", "-chairs" or a project's name each become their own kind of chip.
type Chip = { t: string; v?: string; label: string; from?: string; to?: string; hex?: string };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const span = (label: string, from: Date, to: Date): Chip => ({ t: "time", label, from: iso(from), to: iso(to) });
// Monday-start weeks, as in the UK.
const weekStart = (d: Date) => day(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
// When a time phrase means, from now; null when it isn't one. "a year ago today" is that one day.
function timeChip(raw: string, now = new Date()): Chip | null {
  const s = raw.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const Y = now.getUTCFullYear(), M = now.getUTCMonth(), D = now.getUTCDate();
  const today = day(Y, M, D);
  if (s === "today") return span("Today", today, day(Y, M, D + 1));
  if (s === "yesterday") return span("Yesterday", day(Y, M, D - 1), today);
  if (s === "this week") return span("This week", weekStart(now), day(Y, M, D + 1));
  if (s === "last week") { const w = weekStart(now); return span("Last week", day(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() - 7), w); }
  if (s === "this month") return span("This month", day(Y, M, 1), day(Y, M + 1, 1));
  if (s === "last month") return span("Last month", day(Y, M - 1, 1), day(Y, M, 1));
  if (s === "this year") return span("This year", day(Y, 0, 1), day(Y + 1, 0, 1));
  if (s === "last year") return span(`Last year (${Y - 1})`, day(Y - 1, 0, 1), day(Y, 0, 1));
  let m = s.match(/^(a|an|one|\d+) (day|week|month|year)s? ago( today)?$/);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? +m[1] : 1, unit = m[2];
    const label = `${n === 1 ? "A" : n} ${unit}${n === 1 ? "" : "s"} ago${m[3] ? " today" : ""}`;
    if (unit === "day") return span(label, day(Y, M, D - n), day(Y, M, D - n + 1));
    if (unit === "week") { const w = weekStart(day(Y, M, D - 7 * n)); return span(label, w, day(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + 7)); }
    if (unit === "month") return m[3] ? span(label, day(Y, M - n, D), day(Y, M - n, D + 1)) : span(label, day(Y, M - n, 1), day(Y, M - n + 1, 1));
    return m[3] ? span(label, day(Y - n, M, D), day(Y - n, M, D + 1)) : span(label, day(Y - n, 0, 1), day(Y - n + 1, 0, 1));
  }
  m = s.match(/^(?:in )?(\d{4})$/);
  if (m && +m[1] >= 2000 && +m[1] <= Y) return span(m[1], day(+m[1], 0, 1), day(+m[1] + 1, 0, 1));
  // A month, with or without its year ("november", "nov 2025", "in march"): without one, the last such month so far.
  m = s.match(/^(?:in )?([a-z]+)(?: (\d{4}))?$/);
  if (m) {
    const w = m[1];
    const i = w.length >= 3 ? MONTHS.findIndex((x) => x.startsWith(w)) : -1;
    if (i >= 0) {
      const y = m[2] ? +m[2] : (i <= M ? Y : Y - 1);
      const name = MONTHS[i][0].toUpperCase() + MONTHS[i].slice(1);
      return span(`${name} ${y}`, day(y, i, 1), day(y, i + 1, 1));
    }
  }
  return null;
}
// What one typed step means. A word that is a smart board's name, a colour or a project's name becomes that kind of
// chip; "-word" leaves the word out; anything else is searched by meaning.
async function readChip(raw: string): Promise<Chip | null> {
  const r = raw.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!r) return null;
  if (/^-\S/.test(r)) return { t: "not", v: r.slice(1).trim(), label: r.slice(1).trim() };
  const time = timeChip(r);
  if (time) return time;
  const low = r.toLowerCase();
  // A web address's site ("pinterest.com") is a site filter, when a note links there.
  const host = low.match(/^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})\/?$/)?.[1];
  if (host) {
    const site = siteOf(host);
    if ([...(await noteFacts()).values()].some((f) => passes(f, { t: "site", v: site.v }))) return { t: "site", ...site };
  }
  const board = BOARDS.find((b) => b.name.toLowerCase() === low || b.words.includes(low));
  if (board) return { t: "kind", v: board.key, label: board.name };
  const col = colourInQuery(r);
  if (col && !col.rest && col.colours.length === 1) return { t: "colour", v: col.colours[0].label, label: col.colours[0].label, hex: col.colours[0].hex };
  const [p] = await sql`select id, name from hopper.projects where lower(name) = ${low} limit 1`;
  if (p) return { t: "project", v: p.id, label: p.name };
  return { t: "word", v: r, label: r };
}
// The chips a search came with: ones Hopper has read already pass through (checked), typed ones ({ raw }) are read.
const CHIP_KINDS = new Set(["word", "time", "kind", "colour", "project", "not", ...FILTER_KINDS]);
const isFilter = (c: Chip) => (FILTER_KINDS as string[]).includes(c.t);
// What the filters read of each live, unlocked note (HOP-65): how it arrived, its links' hosts and kind, its pictures.
async function noteFacts(ids: string[] | null = null): Promise<Map<string, Facts>> {
  const rows = await sql`
    select n.id, n.capture_route as route,
      (select array_agg(distinct lower(substring(l.url from '^https?://([^/?#:]+)'))) from hopper.note_links l where l.note_id = n.id) as hosts,
      (select l.kind from hopper.note_links l where l.note_id = n.id
         order by case l.kind when 'video' then 0 when 'audio' then 1 when 'pdf' then 2 else 3 end limit 1) as link_kind,
      (select count(*)::int from hopper.attachments a where a.note_id = n.id and a.storage_path is not null
         and (a.image_role is null or a.image_role = 'figure')) as pictures,
      exists (select 1 from hopper.attachments a where a.note_id = n.id and a.video_path is not null) as clip
    from hopper.notes n where not n.is_locked and n.deleted_at is null
      ${ids ? sql`and n.id = any(${sql.array(ids)}::uuid[])` : sql``}`;
  return new Map(rows.map((r: any) => [r.id, r as Facts]));
}
async function parseChipsAsync(list: any): Promise<Chip[]> {
  const out: Chip[] = [];
  for (const c of Array.isArray(list) ? list.slice(0, 12) : []) {
    if (c && typeof c.raw === "string") { const r = await readChip(c.raw); if (r) out.push(r); continue; }
    if (!c || !CHIP_KINDS.has(c.t) || typeof c.label !== "string") continue;
    if (c.t === "time" && !(/^\d{4}-\d\d-\d\d$/.test(c.from) && /^\d{4}-\d\d-\d\d$/.test(c.to))) continue;
    if (c.t === "kind" && !BOARDS.some((b) => b.key === c.v)) continue;
    if (c.t !== "time" && typeof c.v !== "string") continue;
    if (isFilter(c) && !validFilter(c)) continue;
    out.push({ t: c.t, v: c.v, label: c.label.slice(0, 80), from: c.from, to: c.to, hex: c.hex });
  }
  return out;
}
// With no words to search by, a chip search starts from what its first kind or colour chip holds (the whole board, or
// every picture in the colour, most of it first), else from every note, newest first, in the time and projects asked for.
// whole: every note, not the newest 400, for filters (their results come in pages).
async function chipBase(chips: Chip[], whole = false): Promise<{ rows: any[]; colour?: any; board?: any }> {
  const live = (ids: string[]) => sql`select n.* from hopper.note_cards n
    where n.id = any(${sql.array(ids)}::uuid[]) and not n.is_locked and n.deleted_at is null`;
  const kind = chips.find((c) => c.t === "kind"), col = chips.find((c) => c.t === "colour");
  if (kind) {
    const on = await boardNotes(kind.v!); // newest first
    const ids = on.map((r: any) => r.note_id), at = new Map(ids.map((id: string, i: number) => [id, i]));
    const rows = (await live(ids)).sort((a: any, z: any) => at.get(a.id)! - at.get(z.id)!);
    const b = BOARDS.find((x) => x.key === kind.v)!;
    return { rows, board: { key: b.key, name: b.name, notes: ids.length, narrowed: false } };
  }
  if (col) {
    const want = colourInQuery(col.v ?? col.hex ?? "")?.colours ?? [];
    const hits = await colourNotes(want), at = new Map(hits.map((h, i) => [h.id, i]));
    const rows = (await live(hits.map((h) => h.id))).sort((a: any, z: any) => at.get(a.id)! - at.get(z.id)!);
    return { rows, colour: { name: col.label, swatches: want.map((w) => w.hex), notes: hits.length, order: "share", board: null } };
  }
  const times = chips.filter((c) => c.t === "time"), projects = chips.filter((c) => c.t === "project").map((c) => c.v!);
  const from = times.length ? times.map((c) => c.from!).sort().at(-1)! : null;
  const to = times.length ? times.map((c) => c.to!).sort()[0] : null;
  const rows = await sql`select n.* from hopper.note_cards n where not n.is_locked and n.deleted_at is null
    ${from ? sql`and n.created_at >= ${from}::date and n.created_at < ${to}::date` : sql``}
    ${projects.length ? sql`and n.id in (select note_id from hopper.note_projects where confirmed group by note_id
        having count(distinct project_id) filter (where project_id = any(${sql.array(projects)}::uuid[])) = ${projects.length})` : sql``}
    order by n.created_at desc limit ${whole ? 5000 : 400}`;
  return { rows };
}
// Keeps the notes that pass every chip other than words (which the search itself used).
async function narrowBy(found: any[], chips: Chip[]) {
  let out = found;
  const ids = () => out.map((r: any) => r.id);
  const filters = chips.filter(isFilter);
  if (filters.length && out.length) {
    const facts = await noteFacts(ids());
    out = out.filter((r: any) => filters.every((c) => passes(facts.get(r.id), c)));
  }
  for (const c of chips) {
    if (!out.length) break;
    if (c.t === "time") out = out.filter((r: any) => { const d = iso(new Date(r.created_at)); return d >= c.from! && d < c.to!; });
    else if (c.t === "kind") { const on = new Set((await boardNotes(c.v!)).map((r: any) => r.note_id)); out = out.filter((r: any) => on.has(r.id)); }
    else if (c.t === "colour") {
      const want = colourInQuery(c.v ?? c.hex ?? "")?.colours ?? [];
      const on = new Set((await colourNotes(want)).map((h) => h.id)); out = out.filter((r: any) => on.has(r.id));
    } else if (c.t === "project") {
      const rows = await sql`select note_id from hopper.note_projects where confirmed and project_id = ${c.v!} and note_id = any(${sql.array(ids())}::uuid[])`;
      const on = new Set(rows.map((r: any) => r.note_id)); out = out.filter((r: any) => on.has(r.id));
    } else if (c.t === "not") {
      const word = wordPattern(c.v!);
      const rows = await sql`select n.id from hopper.notes n where n.id = any(${sql.array(ids())}::uuid[])
        and (n.title ~* ${word} or n.summary ~* ${word} or n.body ~* ${word}
             or exists (select 1 from hopper.note_links l where l.note_id = n.id and l.page_text ~* ${word}))`;
      const off = new Set(rows.map((r: any) => r.id)); out = out.filter((r: any) => !off.has(r.id));
    }
  }
  return out;
}
// The chips offered next (Pinterest's guided search): kinds, colours, times and projects found among the results,
// each with how many results it keeps. Only ones that narrow (fewer than all, at least one) are offered, at most
// NARROW_EACH of each sort, most common first. Counted from the results alone: no model call.
const NARROW_EACH = 3;
const NARROW_FAMILIES = ["black", "white", "grey", "beige", "brown", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
async function narrowSuggestions(found: any[], chips: Chip[]) {
  const total = found.length;
  if (total < 2) return [];
  const ids = found.map((r: any) => r.id), idSet = new Set(ids);
  const has = (t: string, v: string) => chips.some((c) => c.t === t && (c.v === v || c.label === v));
  const top = (counts: Map<string, number>) => [...counts].filter(([, n]) => n > 0 && n < total).sort((a, b) => b[1] - a[1]).slice(0, NARROW_EACH);
  const out: any[] = [];
  // Kinds: the smart boards among the results.
  const kinds = new Map<string, number>();
  for (const r of await boardNotes()) if (idSet.has(r.note_id)) kinds.set(r.board, (kinds.get(r.board) ?? 0) + 1);
  for (const [k, n] of top(new Map([...kinds].filter(([k]) => !has("kind", k)))))
    out.push({ t: "kind", v: k, label: BOARDS.find((b) => b.key === k)!.name, count: n });
  // Colours: a note shows a family when COLOUR_MIN of one picture is in it.
  const pal = await sql`select a.note_id, a.design_read->'measured'->'palette' as palette from hopper.attachments a
    where a.note_id = any(${sql.array(ids)}::uuid[]) and a.design_read->'measured'->'palette' is not null
      and coalesce(a.image_role, '') <> 'first-screen-390'`;
  const fams = new Map<string, Set<string>>();
  for (const f of NARROW_FAMILIES) {
    if (has("colour", f)) continue;
    const want = colourInQuery(f)!.colours;
    for (const r of pal) if (colourCover(r.palette, want) >= COLOUR_MIN) (fams.get(f) ?? fams.set(f, new Set()).get(f)!).add(r.note_id);
  }
  for (const [f, n] of top(new Map([...fams].map(([f, s]) => [f, s.size]))))
    out.push({ t: "colour", v: f, label: f, hex: COLOUR_FAMILIES[f], count: n });
  // Times: calendar spans that split the results.
  const now = new Date();
  const spans = ["this week", "this month", "last month", "this year", "last year"].map((s) => timeChip(s, now)!);
  const Y = now.getUTCFullYear();
  spans.push(span(`Before ${Y - 1}`, day(2000, 0, 1), day(Y - 1, 0, 1)));
  const tcount = new Map<string, number>();
  for (const s of spans) {
    if (chips.some((c) => c.t === "time" && c.from === s.from && c.to === s.to)) continue;
    tcount.set(s.label, found.filter((r: any) => { const d = iso(new Date(r.created_at)); return d >= s.from! && d < s.to!; }).length);
  }
  for (const [l, n] of top(tcount)) out.push({ ...spans.find((s) => s.label === l)!, count: n });
  // Projects Keith filed the results in.
  const pr = await sql`select p.id, p.name, count(*)::int as n from hopper.note_projects np join hopper.projects p on p.id = np.project_id
    where np.confirmed and np.note_id = any(${sql.array(ids)}::uuid[]) group by p.id, p.name`;
  for (const [id, n] of top(new Map(pr.filter((r: any) => !has("project", r.id)).map((r: any) => [r.id, r.n]))))
    out.push({ t: "project", v: id, label: pr.find((r: any) => r.id === id)!.name, count: n });
  // Kinds, colours, times, projects, each sort's first before any sort's second, so the row's start shows every sort.
  const order = ["kind", "colour", "time", "project"];
  return out.map((c, i) => ({ c, rank: out.filter((x, j) => j < i && x.t === c.t).length * 10 + order.indexOf(c.t) }))
    .sort((a, b) => a.rank - b.rank).map((x) => x.c);
}

// A case-insensitive whole-word pattern for the query (Postgres \m and \M mark word starts and ends).
function wordPattern(q: string) {
  const body = q.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&").replace(/\s+/g, "\\s+");
  return `${/^\w/.test(q) ? "\\m" : ""}${body}${/\w$/.test(q) ? "\\M" : ""}`;
}

// Turn a bare-link note into a bookmark with its page details. Safe to run again on the same note.
// anySite: keep the page's preview image whatever the site (captures Claude makes for reference, where the page itself is the point).
// Returns whether the page was read, and the link it tried.
const BLOCKED = [401, 403, 429, 451, 503, 999];
async function linkify(id: string, anySite = false): Promise<{ ok: boolean; linkId: string; url: string } | undefined> {
  const [n] = await sql`select id, title, body, why_saved, summary, is_locked from hopper.notes where id = ${id}`;
  if (!n || n.is_locked) return;
  let [link] = await sql`select id, url, page_title from hopper.note_links where note_id = ${id} limit 1`;
  const fromBody = onlyUrl(n.body), fromWhy = onlyUrl(n.why_saved);
  const url = link?.url ?? fromBody ?? fromWhy ?? n.body?.match(URL_RE)?.[0] ?? n.why_saved?.match(URL_RE)?.[0];
  if (!url) return;
  if (!link) {
    [link] = await sql`insert into hopper.note_links (note_id, url) values (${id}, ${url}) on conflict (note_id, url) do update set url = excluded.url returning id, url, page_title`;
  }
  const m = await pageMeta(url);
  const x = await xPost(url);
  // x.com answers a signed-out reader with an error page: none of it is the post's.
  if (X_STATUS.test(url) && xErrorPage(m.title, m.text)) {
    m.title = m.text = m.body = m.image = m.price = m.outline = m.inline = undefined; m.ok = false;
  }
  if (x) {
    // The post's whole text (the preview's can be cut short) and its first photo as the link's picture.
    m.text = x.text ?? m.text;
    if (x.photos[0]) m.image = x.photos[0];
    m.ok = m.ok || Boolean(x.text || x.photos.length);
    if (!m.title && x.author) m.title = `${x.author} on X`;
  }
  const pageText = (m.body && m.body.length > (m.text?.length ?? 0) ? m.body : m.text) ?? null;
  await sql`update hopper.note_links set
      page_title = coalesce(${m.title ?? null}::text, page_title),
      -- HOP-66: the longer text wins, so a refetch signed out never replaces what the extension read signed in.
      -- HOP-113: the article's readable text when there is one, else the description.
      page_text = case when length(coalesce(${pageText}::text, '')) >= length(coalesce(page_text, '')) then coalesce(${pageText}::text, page_text) else page_text end,
      thumbnail_url = coalesce(${m.image ?? null}::text, thumbnail_url),
      kind = coalesce(${m.kind ?? null}::text, kind), provider = coalesce(${m.provider ?? null}::text, provider),
      media_id = coalesce(${m.media_id ?? null}::text, media_id),
      -- HOP-47: the price on a product page, with the day it was read. A refetch with no price keeps the last one.
      price = coalesce(${m.price ? sql.json({ ...m.price, read_at: new Date().toISOString() }) : null}::jsonb, price),
      outline = coalesce(${m.outline ? sql.json(m.outline) : null}::jsonb, outline),
      fetched_at = now(), fetch_status = ${m.ok ? "ok" : BLOCKED.includes(m.status ?? 0) ? "blocked" : "error"}
    where id = ${link.id}`;
  await sql`update hopper.notes set
      body = case when ${Boolean(fromBody)}::boolean then null else body end,
      why_saved = case when ${Boolean(fromWhy)}::boolean then null else why_saved end,
      title = coalesce(nullif(title, ''), ${m.title ?? null}::text),
      summary = coalesce(summary, left(${m.text ?? null}::text, 220)),
      format = case when ${Boolean(fromBody || fromWhy)}::boolean then coalesce(format, 'bookmark') else format end
    where id = ${id}`;
  // An X post's photos, all of them, become the note's images (the tagger and the design read look again).
  if (x?.photos.length) {
    const added = await keepPictures(id, x.photos, url);
    // Clips are kept even when the posters were already there (posts saved before videos were kept).
    const clips = x.clips.length ? await keepClips(id, x.clips) : 0;
    if (added > 0) await sql`update hopper.notes set tagged_at = null where id = ${id} and not is_locked`;
    if (added > 0 || clips > 0) return { ok: m.ok, linkId: link.id, url };
  }
  // A picture behind the link becomes the note's own image. Best-effort: the bookmark stands either way.
  let pic: Picture | null = m.picture ?? null;
  if (!pic && m.image && (anySite || pictureSite(url, m.url))) {
    let src = m.image; try { src = new URL(m.image, m.url).href; } catch (_) { /* use as given */ }
    pic = await fetchPicture(src, m.url);
  }
  // HOP-113: any other page's preview picture is kept too, so it doesn't vanish when the site changes. It is stored as
  // a preview (PREVIEW_PATH), which the design sweep passes over: an article's header picture is rarely a design
  // reference, and a read can still be asked for by name. Videos keep their player, so their thumbnails aren't kept.
  let preview = false;
  if (!pic && m.image && m.kind !== "video") {
    let src = m.image; try { src = new URL(m.image, m.url).href; } catch (_) { /* use as given */ }
    pic = await fetchPicture(src, m.url);
    if (pic && pic.bytes.length > MAX_PREVIEW) pic = null;
    preview = Boolean(pic);
  }
  // HOP-49: the article's own pictures, kept in Hopper after the reply (they load only with "Read the whole text").
  if (m.inline?.length && m.kind !== "video" && !x) background(keepInline(id, m.inline, m.url));
  if (pic && await keepPicture(id, pic, preview)) {
    // A link that was only ever the picture is an image note; the tagger and the design read look again with it.
    await sql`update hopper.notes set
        format = case when ${Boolean(m.picture)}::boolean and (format is null or format = 'bookmark') then 'image' else format end,
        tagged_at = null
      where id = ${id} and not is_locked`;
  }
  return { ok: m.ok, linkId: link.id, url };
}

// HOP-50: a page that refuses Hopper's fetch is opened in the screenshot service's real browser instead. Its title,
// description and preview image are read off the live page, and the first screen becomes the note's picture when the
// page has no preview image of its own (and the note no picture). The link's fetch_status becomes 'browser'. When that
// fails too the link keeps its failed status, and the open note says it couldn't read the page.
async function rescue(id: string, linkId: string, url: string) {
  if (!/^https?:\/\//i.test(url) || X_STATUS.test(url)) return false; // X shows a signed-out browser no post either
  const [n] = await sql`select is_locked, deleted_at from hopper.notes where id = ${id}`;
  if (!n || n.is_locked || n.deleted_at) return false;
  const shot = await takeShot(cleanUrl(url), ["first-screen-1440"], false);
  if ("error" in shot || (shot.status ?? 200) >= 400 || !shot.first || WALL.test(shot.title ?? "")) return false;
  const desc = shot.meta?.description?.trim() || null;
  const title = shot.title?.trim() || null;
  await sql`update hopper.note_links set page_title = coalesce(page_title, ${title}::text), page_text = coalesce(page_text, ${desc}::text),
              thumbnail_url = coalesce(thumbnail_url, ${shot.meta?.image ?? null}::text), fetch_status = 'browser', fetched_at = now()
            where id = ${linkId}`;
  await sql`update hopper.notes set title = coalesce(nullif(title, ''), ${title}::text), summary = coalesce(summary, left(${desc}::text, 220))
            where id = ${id} and not is_locked`;
  let pic: Picture | null = shot.meta?.image ? await fetchPicture(shot.meta.image, url) : null;
  if (!pic) pic = { bytes: decodeBase64(shot.first), mime: "image/jpeg", source: `rescue:${url}#first-screen-1440` };
  if (await keepPicture(id, pic)) await sql`update hopper.notes set tagged_at = null where id = ${id} and not is_locked`;
  try { await embedAndFile(id, false); } catch (_) { /* search catches up on the next edit */ }
  return true;
}

// HOP-49: an article's pictures, stored at link/<note>/inline-<n>.<ext> as attachments with image_role 'inline' and the
// paragraph each follows. Inline pictures are never the note's own pictures: cards, covers, the tagger, the design,
// words and look sweeps all pass them over, and the note view shows them only inside "Read the whole text", from their
// 640 px grid copy (hopper-thumb), so a picture costs egress only when the whole text is opened. At most INLINE_MAX a
// page, each under MAX_PREVIEW bytes and at least INLINE_MIN_PX wide. Safe to run again: original_file is unique.
async function keepInline(noteId: string, pics: InlinePic[], pageUrl: string) {
  const [n] = await sql`select is_locked, deleted_at from hopper.notes where id = ${noteId}`;
  if (!n || n.is_locked || n.deleted_at) return 0;
  const want = pics.map((p) => { try { return { ...p, src: new URL(p.src, pageUrl).href }; } catch { return null; } })
    .filter((p): p is InlinePic => Boolean(p && /^https?:/i.test(p.src)));
  let kept = 0, i = 0;
  for (let k = 0; k < want.length && kept < INLINE_MAX; k += 4) {
    const got = await Promise.all(want.slice(k, k + 4).map((p) => fetchPicture(p.src, pageUrl).then((pic) => ({ p, pic }))));
    for (const { p, pic } of got) {
      if (!pic || pic.bytes.length > MAX_PREVIEW || kept >= INLINE_MAX) continue;
      const size = pictureSize(pic.bytes);
      if (size && (size.width < INLINE_MIN_PX || size.height < 60)) continue;
      const path = `link/${noteId}/inline-${i++}.${IMAGE_TYPES[pic.mime]}`;
      const { error } = await storage.upload(path, pic.bytes, { contentType: pic.mime, upsert: true });
      if (error) continue;
      const rows = await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, image_role,
                  caption_on_page, after_paragraph, content_sha256)
                values (${noteId}, ${`inline:${p.src}`}, ${path}, ${pic.mime}, ${size?.width ?? null}, ${size?.height ?? null}, 'inline',
                  ${p.alt}, ${p.after}, ${await bytesHash(pic.bytes)})
                on conflict (note_id, original_file) do nothing returning id`;
      if (rows.length) kept++; else await storage.remove([path]);
    }
  }
  return kept;
}

// HOP-69: the full capture of a note's page: screenshots, then type, motion and tiles measured. The log says how far it
// got. A page that won't open (a wall, a sign-in) keeps its light capture and nothing of the wall. The tagger can lock a
// note while the browser works, so the note is looked at again before anything is kept.
type CaptureLog = { tier: "light" | "full"; why: string; state?: "running" | "done" | "failed"; error?: string; by?: "hopper" | "asked" };
const logCapture = (id: string, log: CaptureLog) => sql`update hopper.notes set capture_log = ${sql.json({ ...log, at: new Date().toISOString() })} where id = ${id}`;
async function fullCapture(id: string, url: string, why: string, by: "hopper" | "asked") {
  // One at a time: a second ask while one runs (or died under ten minutes ago) steps aside.
  const [mine] = await sql`update hopper.notes set capture_log = ${sql.json({ tier: "full", why, by, state: "running", at: new Date().toISOString() })}
    where id = ${id} and not is_locked and deleted_at is null
      and not (coalesce(capture_log->>'state', '') = 'running' and (capture_log->>'at')::timestamptz > now() - interval '10 minutes') returning id`;
  if (!mine) return { error: "already being captured" };
  // A retake that fails leaves the earlier screenshots, so the page still counts as captured in full.
  const had = Boolean((await pageOf(id))?.captured);
  const fail = async (error: string) => { await logCapture(id, { tier: had ? "full" : "light", why, by, state: "failed", error }); return { error }; };
  try {
    const shot = await takeShot(url);
    if ("error" in shot) return await fail(shot.error);
    if ((shot.status ?? 200) >= 400 || WALL.test(shot.title ?? "")) return await fail("the page wouldn't open without signing in");
    const [n] = await sql`select is_locked, deleted_at from hopper.notes where id = ${id}`;
    if (!n || n.is_locked || n.deleted_at) return { error: "not available" };
    const kept = await keepShots(id, shot, url);
    if (!kept) return await fail("the screenshots couldn't be kept");
    background(measurePage(id, url).finally(() => logCapture(id, { tier: "full", why, by, state: "done" })));
    return { kept, clipped: shot.clipped, full_height: shot.full_height };
  } catch (e) { return await fail(String(e).slice(0, 160)); }
}
const pageOf = async (id: string) => (await sql`select l.url,
    exists (select 1 from hopper.attachments a where a.note_id = l.note_id and a.image_role = 'first-screen-1440') as captured
  from hopper.note_links l where l.note_id = ${id} and l.url ~* '^https?://' order by l.captured_on is null, l.url limit 1`)[0];
// Decides the tier for a note and, for a full one, starts it after the reply. Returns what was decided.
async function chooseCapture(id: string, asked: boolean | null = null) {
  const [n] = await sql`select is_locked, deleted_at, medium, medium_inferred, borrow, borrow_inferred, why_saved from hopper.notes where id = ${id}`;
  if (!n || n.is_locked || n.deleted_at) return null;
  const page = await pageOf(id);
  if (!page || page.captured) return null;
  const d = decide({ ...n, url: page.url, asked });
  if (d.inferred || (n.borrow_inferred && !d.borrow.length)) {
    await sql`update hopper.notes set borrow = ${d.borrow}::text[], borrow_inferred = ${d.inferred}
              where id = ${id} and (borrow_inferred or borrow = '{}')`;
  }
  if (d.tier === "full") {
    const [{ c }] = await sql`select count(*)::int as c from hopper.notes where capture_log->>'by' = 'hopper'
                                and capture_log->>'state' is not null and (capture_log->>'at')::timestamptz > now() - interval '1 day'`;
    if (c < AUTO_FULL_PER_DAY) {
      background(fullCapture(id, page.url, d.why, "hopper"));
      return { tier: "full", why: d.why, state: "running" };
    }
    d.tier = "light"; d.why = `${AUTO_FULL_PER_DAY} full captures already ran today`;
  }
  await logCapture(id, { tier: "light", why: d.why });
  return { tier: "light", why: d.why };
}

// Work that carries on after the reply (EdgeRuntime.waitUntil), so a slow rescue never holds up a save.
function background(p: Promise<unknown>) {
  const q = p.catch((e) => console.error("background", String(e).slice(0, 200)));
  // @ts-ignore EdgeRuntime is provided by the Supabase edge runtime
  try { EdgeRuntime.waitUntil(q); } catch (_) { /* it still runs while the worker lives */ }
}

// Page screenshots (hopper-shot): the Vercel app's /api/shot renders the page in headless Chrome and returns the
// first screen (1440 x 900), the whole page (scaled to fit 8000 px) and the first screen on a phone (390 x 844 at 2x)
// as JPEGs (the whole page stitched from scroll frames), plus the page's six largest figures and its video count.
// views limits what is taken: desktop (first screen and whole page) and phone. The token is in Vault ('hopper_shot_token').
type Figure = { src: string; alt?: string; caption?: string; width: number; height: number; top: number };
type Shot = { first: string | null; full: string | null; phone: string | null; width: number; height: number; full_height: number | null; full_scale?: number; clipped: boolean; title: string | null;
  figures?: Figure[]; videos?: number | null; motion?: { where: string; top: number; image: string; changed_pct: number }[];
  status?: number | null; meta?: { image?: string | null; description?: string | null } | null;
  overlays?: Overlays | null; phone_overlays?: Overlays | null };
// #71: what the capture browser did about consent and app banners before shooting (see app/api/_overlays.js).
type Overlays = { action: "rejected" | "hidden" | "none"; clicked?: string; hidden?: string[] };
function overlayNote(o?: Overlays | null) {
  if (!o || o.action === "none") return "";
  const parts: string[] = [];
  if (o.clicked) parts.push(`chose "${o.clicked}" on the consent banner`);
  if (o.hidden?.length) parts.push(`hid ${o.hidden.length === 1 ? "an overlay" : `${o.hidden.length} overlays`} (${o.hidden.slice(0, 3).join(", ")})`);
  return parts.length ? `. Before the shot, Hopper ${parts.join(", then ")}` : "";
}
const ROLES = ["first-screen-1440", "full-page", "first-screen-390"];
async function takeShot(url: string, roles = ROLES, motion = true): Promise<Shot | { error: string }> {
  try {
    const [cfg] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
      (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
    if (!cfg?.shot_url || !cfg?.tok) return { error: "screenshots aren't set up" };
    const r = await fetch(cfg.shot_url, {
      method: "POST", signal: AbortSignal.timeout(75000),
      headers: { "content-type": "application/json", "x-shot-token": cfg.tok },
      body: JSON.stringify({ url, desktop: roles.some((x) => x !== "first-screen-390"), full: roles.includes("full-page"),
                             phone: roles.includes("first-screen-390"), motion }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !(j.first || j.phone)) return { error: j.error ? `${j.error}${j.stage ? ` (${j.stage})` : ""}` : `screenshot ${r.status}` };
    return j as Shot;
  } catch (e) { return { error: `screenshot: ${String(e).slice(0, 120)}` }; }
}

// HOP-55, 56, 57: the page measured in the capture browser, in two calls side by side (each has its own 60 seconds):
// motion (what moves, how long, which easing, how far, staggers, load or scroll, what reduced motion keeps, which
// library) and type (text treatments with their roles, and icon sizes, at 1440 and 390). Both go on the page's link
// (note_links.motion, type_scale). Strips of the entrance and the first scroll reveal join the page's motion strips.
// Alongside them, the page as section tiles (#79, keepTiles). Measurements cost no model credit. Locked and binned notes
// are left alone.
async function shotCall(body: Record<string, unknown>) {
  const [cfg] = await sql`select (select value from hopper.settings where key = 'shot_url') as shot_url,
    (select decrypted_secret from vault.decrypted_secrets where name = 'hopper_shot_token') as tok`;
  if (!cfg?.shot_url || !cfg?.tok) return { error: "screenshots aren't set up" };
  try {
    const r = await fetch(cfg.shot_url, { method: "POST", signal: AbortSignal.timeout(75000),
      headers: { "content-type": "application/json", "x-shot-token": cfg.tok }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error ?? `measure ${r.status}` };
  } catch (e) { return { error: `measure: ${String(e).slice(0, 120)}` }; }
}
async function measurePage(noteId: string, pageUrl: string) {
  const [n] = await sql`select is_locked, deleted_at from hopper.notes where id = ${noteId}`;
  if (!n || n.is_locked || n.deleted_at) return { error: "not available" };
  const [motion, type, tiles] = await Promise.all([shotCall({ url: pageUrl, measure: "motion" }), shotCall({ url: pageUrl, measure: "type" }),
    keepTiles(noteId, pageUrl)]);
  const out: Record<string, unknown> = { ...tiles };
  if (!motion.error && motion.motion) {
    await sql`update hopper.note_links set motion = ${sql.json(motion.motion)} where note_id = ${noteId} and url = ${pageUrl}`;
    out.motion = true;
    const stem = `${slugOf(pageUrl)}-${(await sha256(pageUrl)).slice(0, 6)}`;
    const names: Record<string, string> = { "first screen as it loads": "entrance", "first scroll reveal": "scroll-reveal" };
    const keep: string[] = [];
    for (const m of (motion.strips ?? []) as any[]) {
      const tag = names[m.where];
      if (!tag || typeof m.image !== "string") continue;
      const bytes = decodeBase64(m.image);
      const path = `shot/${noteId}/${stem}--motion-${tag}.jpg`;
      const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (error) continue;
      const size = pictureSize(bytes);
      const original = `capture:${pageUrl}#motion-${tag}`;
      const caption = tag === "entrance"
        ? `three frames of the first screen as it loads, 0, 0.6 and 1.5 seconds after it appears, left to right (${m.changed_pct}% of the view changes)`
        : `three frames of the first scroll reveal, 0, 0.4 and 0.9 seconds after scrolling to ${m.top} px, left to right (${m.changed_pct}% of the view changes)`;
      await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                  image_role, source_page_url, position_from_top_px_at_1440, captured_on, content_sha256)
                values (${noteId}, ${original}, ${path}, 'image/jpeg', ${size?.width ?? null}, ${size?.height ?? null}, ${caption},
                  'motion-strip', ${pageUrl}, ${m.top}, current_date, ${await bytesHash(bytes)})
                on conflict (note_id, original_file) do update set storage_path = excluded.storage_path, width = excluded.width,
                  height = excluded.height, caption = excluded.caption, position_from_top_px_at_1440 = excluded.position_from_top_px_at_1440,
                  captured_on = excluded.captured_on, content_sha256 = excluded.content_sha256, design_read = null`;
      keep.push(original);
    }
    // A page that no longer moves on entry or on scroll loses its old strip of that kind.
    const gone = await sql`delete from hopper.attachments where note_id = ${noteId} and source_page_url = ${pageUrl}
                             and original_file in (${`capture:${pageUrl}#motion-entrance`}, ${`capture:${pageUrl}#motion-scroll-reveal`})
                             and not (original_file = any(${keep}::text[])) returning storage_path`;
    const paths = gone.map((g: any) => g.storage_path).filter(Boolean);
    if (paths.length) await storage.remove(paths);
    out.strips = keep.length;
  } else out.motion_error = motion.error ?? "no motion reading";
  if (!type.error && type.type_scale) {
    await sql`update hopper.note_links set type_scale = ${sql.json(type.type_scale)} where note_id = ${noteId} and url = ${pageUrl}`;
    out.type = true;
  } else out.type_error = type.error ?? "no type reading";
  return out;
}

// #79: the page as tiles at native width, one per section (shot.js measure "tiles", in as many calls as its size needs),
// as image_role 'page-tile' with each tile's top. Tiles are for close reading (get_reference, the note view); the page
// read keeps using the scaled whole page, so new tiles never ask for a paid read. A retake replaces the page's tiles.
async function keepTiles(noteId: string, pageUrl: string) {
  const stem = `${slugOf(pageUrl)}-${(await sha256(pageUrl)).slice(0, 6)}`;
  const keep: string[] = [];
  let from = 0, total = 0, error: string | null = null;
  for (let call = 0; call < 6; call++) {
    const r: any = await shotCall({ url: pageUrl, measure: "tiles", from });
    if (r.error || !Array.isArray(r.tiles)) { error = r.error ?? "no tiles"; break; }
    total = r.total ?? total;
    const note = overlayNote(r.overlays);
    for (const t of r.tiles) {
      if (typeof t.image !== "string") continue;
      const bytes = decodeBase64(t.image);
      const path = `shot/${noteId}/${stem}--tile-${t.index}.jpg`;
      const { error: up } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (up) continue;
      const size = pictureSize(bytes);
      const original = `capture:${pageUrl}#page-tile-${t.index}`;
      const caption = `Tile ${t.index} of ${r.total}: ${t.top} to ${t.top + t.height} px down the page at ${r.width ?? 1440} wide` +
        `${t.section ? `, from the section "${t.section}"` : ""}${note}`;
      await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                  image_role, source_page_url, position_from_top_px_at_1440, captured_on, content_sha256)
                values (${noteId}, ${original}, ${path}, 'image/jpeg', ${size?.width ?? null}, ${size?.height ?? null}, ${caption},
                  'page-tile', ${pageUrl}, ${t.top}, current_date, ${await bytesHash(bytes)})
                on conflict (note_id, original_file) do update set storage_path = excluded.storage_path, width = excluded.width,
                  height = excluded.height, caption = excluded.caption, position_from_top_px_at_1440 = excluded.position_from_top_px_at_1440,
                  captured_on = excluded.captured_on, content_sha256 = excluded.content_sha256, design_read = null`;
      keep.push(original);
    }
    if (r.next_from == null || r.next_from <= from) break;
    from = r.next_from;
  }
  // Only a complete set replaces the old one: a failed call leaves what was there.
  if (!error && keep.length) {
    const gone = await sql`delete from hopper.attachments where note_id = ${noteId} and source_page_url = ${pageUrl}
                             and image_role = 'page-tile' and not (original_file = any(${keep}::text[])) returning storage_path`;
    const paths = gone.map((g: any) => g.storage_path).filter(Boolean);
    if (paths.length) await storage.remove(paths);
  }
  return error ? { tiles: keep.length, tiles_error: error } : { tiles: keep.length, tiles_total: total };
}

// HOP-70: states of a page (an open menu, step two of a flow), from the capture browser's steps (app/api/_states.js), as
// image_role 'state'. The caption is the state's name, then what was done to reach it. original_file numbers them, so they
// stay in the order they were taken; the same name on the same page and view replaces its picture. They get no design read.
const STATES_PER_PAGE = 24;
type PageState = { label: string; image: string; top: number; after: string[]; url: string; changed_pct: number | null };
async function keepStates(noteId: string, pageUrl: string, view: "desktop" | "phone", states: PageState[], replace: boolean) {
  const stem = `${slugOf(pageUrl)}-${(await sha256(pageUrl)).slice(0, 6)}`;
  const base = `capture:${pageUrl}#state-`;
  const before = (await sql`select original_file from hopper.attachments
    where note_id = ${noteId} and source_page_url = ${pageUrl} and image_role = 'state'`).map((r: any) => String(r.original_file).slice(base.length));
  const nameOf = (k: string) => k.replace(/^\d+-/, "");
  let next = before.reduce((m: number, k: string) => Math.max(m, parseInt(k) || 0), 0);
  const kept: { label: string; key: string; nothing_new?: boolean }[] = [];
  for (const s of states) {
    const slug = `${view}-${(await sha256(s.label.toLowerCase())).slice(0, 10)}`;
    const old = replace ? undefined : before.find((k: string) => nameOf(k) === slug);
    if (!old && !replace && before.length + kept.length >= STATES_PER_PAGE) break;
    const key = old ?? `${String(++next).padStart(3, "0")}-${slug}`;
    const bytes = decodeBase64(s.image);
    const path = `shot/${noteId}/${stem}--state-${key}.jpg`;
    const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
    if (error) continue;
    const size = pictureSize(bytes);
    const moved = s.url.split("#")[0] !== pageUrl.split("#")[0] ? `, now at ${s.url.slice(0, 200)}` : "";
    const caption = `${s.label}. ${view === "phone" ? "On a phone" : "At 1440 x 900"}${s.after.length ? `, after Hopper ${s.after.join(", then ")}` : ""}${moved}`;
    await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                image_role, source_page_url, position_from_top_px_at_1440, captured_on, content_sha256)
              values (${noteId}, ${base + key}, ${path}, 'image/jpeg', ${size?.width ?? null}, ${size?.height ?? null}, ${caption},
                'state', ${pageUrl}, ${view === "desktop" ? s.top : null}, current_date, ${await bytesHash(bytes)})
              on conflict (note_id, original_file) do update set storage_path = excluded.storage_path, width = excluded.width,
                height = excluded.height, caption = excluded.caption, position_from_top_px_at_1440 = excluded.position_from_top_px_at_1440,
                captured_on = excluded.captured_on, content_sha256 = excluded.content_sha256`;
    kept.push({ label: s.label, key, nothing_new: s.changed_pct != null && s.changed_pct < 0.1 ? true : undefined });
  }
  if (replace && kept.length === states.length && before.length) {
    const gone = await sql`delete from hopper.attachments where note_id = ${noteId} and image_role = 'state' and source_page_url = ${pageUrl}
                             and original_file = any(${before.map((k: string) => base + k)}::text[]) returning storage_path`;
    const paths = gone.map((g: any) => g.storage_path).filter(Boolean);
    if (paths.length) await storage.remove(paths);
  }
  if (kept.length) {
    await sql`insert into hopper.note_links (note_id, url, captured_on) values (${noteId}, ${pageUrl}, current_date)
              on conflict (note_id, url) do nothing`;
  }
  return kept;
}

// Tall pages come back scaled down (to fit the 8000 px image limit), and past 40% cut short.
function fullCaption(s: Shot) {
  const pct = s.full_scale && s.full_scale < 1 ? `, at ${Math.round(s.full_scale * 100)}% size` : "";
  return s.clipped ? `Top of the page${pct} (the page is ${s.full_height} px tall)` : `Whole page${pct}`;
}

// Store a page's screenshots on a note, keyed by page, so one note can hold several pages (a portfolio's home, a case
// study, an about page). Same scheme as hopper-import: original_file 'capture:<page>#<role>', with the image role, the
// page address and the capture date, so list_benchmarks and get_reference treat both kinds of capture alike.
// Taking a page again replaces its files and clears their design reads. The page also goes on the note as a link,
// with its height at 1440 and the capture date.
const slugOf = (u: string) => {
  try {
    const last = new URL(u).pathname.split("/").filter(Boolean).pop() ?? "home";
    return last.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "home";
  } catch { return "page"; }
};
async function keepShots(noteId: string, shot: Shot, pageUrl: string) {
  const stem = `${slugOf(pageUrl)}-${(await sha256(pageUrl)).slice(0, 6)}`;
  const parts: [string, string | null, string, number, number | null][] = [
    ["first-screen-1440", shot.first, `First screen at ${shot.width} x ${shot.height}${overlayNote(shot.overlays)}`, shot.width, shot.height],
    ["full-page", shot.full, `${fullCaption(shot)}${overlayNote(shot.overlays)}`, shot.width, shot.full_height],
    ["first-screen-390", shot.phone, `First screen on a phone, 390 x 844 at 2x${overlayNote(shot.phone_overlays)}`, 780, 1688],
  ];
  let kept = 0;
  for (const [role, b64, caption, w, h] of parts) {
    if (!b64) continue;
    const bytes = decodeBase64(b64);
    const path = `shot/${noteId}/${stem}--${role}.jpg`;
    const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
    if (error) continue;
    const size = pictureSize(bytes);
    await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                image_role, source_page_url, captured_on, content_sha256)
              values (${noteId}, ${`capture:${pageUrl}#${role}`}, ${path}, 'image/jpeg', ${size?.width ?? w}, ${size?.height ?? h}, ${caption},
                ${role}, ${pageUrl}, current_date, ${await bytesHash(bytes)})
              on conflict (note_id, original_file) do update set storage_path = excluded.storage_path, width = excluded.width,
                height = excluded.height, caption = excluded.caption, captured_on = excluded.captured_on, design_read = null,
                content_sha256 = excluded.content_sha256`;
    kept++;
  }
  // Motion strips (three frames a second apart, side by side), only for parts of the page that move. A desktop retake
  // replaces the page's strips: one that no longer moves is dropped with its file.
  if (shot.first) {
    const keep: string[] = [];
    for (const [i, m] of (shot.motion ?? []).slice(0, 2).entries()) {
      const bytes = decodeBase64(m.image);
      const path = `shot/${noteId}/${stem}--motion-${i + 1}.jpg`;
      const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (error) continue;
      const size = pictureSize(bytes);
      const original = `capture:${pageUrl}#motion-strip-${i + 1}`;
      const caption = `three frames of the ${m.where}, a second apart, left to right (${m.changed_pct}% of the view changes)`;
      await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                  image_role, source_page_url, position_from_top_px_at_1440, captured_on, content_sha256)
                values (${noteId}, ${original}, ${path}, 'image/jpeg', ${size?.width ?? null}, ${size?.height ?? null}, ${caption},
                  'motion-strip', ${pageUrl}, ${m.top}, current_date, ${await bytesHash(bytes)})
                on conflict (note_id, original_file) do update set storage_path = excluded.storage_path, width = excluded.width,
                  height = excluded.height, caption = excluded.caption, position_from_top_px_at_1440 = excluded.position_from_top_px_at_1440,
                  captured_on = excluded.captured_on, content_sha256 = excluded.content_sha256`;
      keep.push(original);
      kept++;
    }
    const gone = await sql`delete from hopper.attachments where note_id = ${noteId} and source_page_url = ${pageUrl}
                             and image_role = 'motion-strip' and not (original_file = any(${keep}::text[])) returning storage_path`;
    const paths = gone.map((g: any) => g.storage_path).filter(Boolean);
    if (paths.length) await storage.remove(paths);
  }
  const figures = await keepFigures(noteId, shot, pageUrl, stem);
  if (kept) {
    // A phone-only retake knows nothing of the page's height at 1440, so it leaves the recorded height alone.
    await sql`insert into hopper.note_links (note_id, url, page_title, page_height_px_at_1440, videos_on_page, captured_on)
              values (${noteId}, ${pageUrl}, ${shot.title ?? null}, ${shot.full ? shot.full_height ?? null : null},
                ${shot.first ? shot.videos ?? null : null}, current_date)
              on conflict (note_id, url) do update set captured_on = excluded.captured_on,
                page_height_px_at_1440 = coalesce(excluded.page_height_px_at_1440, hopper.note_links.page_height_px_at_1440),
                videos_on_page = coalesce(excluded.videos_on_page, hopper.note_links.videos_on_page),
                page_title = coalesce(hopper.note_links.page_title, excluded.page_title)`;
  }
  return kept + figures;
}

// The page's largest figures (from the shot service: up to six, in page order), each kept with where it sat on the
// page: rendered size and distance from the top at the capture width, alt text and the caption beside it.
// A figure already on the note (same address) keeps its stored copy and design read and only gains the context.
async function keepFigures(noteId: string, shot: Shot, pageUrl: string, stem: string) {
  const figs = (shot.figures ?? []).filter((f) => /^https?:\/\//i.test(f.src)).slice(0, 6);
  // Fetched side by side, stored one at a time, so two addresses for the same picture can't both slip in.
  const fetched = await Promise.all(figs.map(async (f) => {
    const [known] = await sql`select 1 from hopper.attachments where note_id = ${noteId} and original_file = ${f.src}`;
    return known ? null : await fetchPicture(f.src, pageUrl);
  }));
  const results: number[] = [];
  for (const [i, f] of figs.entries()) results.push(await (async () => {
    const ctx = { caption: `Figure ${i + 1} of the page${f.alt ? `: ${f.alt}` : ""}`.slice(0, 400), onPage: f.caption?.trim() || null };
    // The image already on the note (same address, or the same bytes saved earlier with no role) gains the figure's
    // context; a figure whose bytes match another figure is not kept again.
    const annotate = async (where: any) => (await sql`update hopper.attachments set image_role = 'figure', source_page_url = ${pageUrl},
        caption = coalesce(caption, ${ctx.caption}), caption_on_page = ${ctx.onPage}, rendered_width_at_1440 = ${f.width},
        rendered_height_at_1440 = ${f.height}, position_from_top_px_at_1440 = ${f.top}, captured_on = current_date
      where note_id = ${noteId} and ${where} returning id`).length;
    if (await annotate(sql`original_file = ${f.src}`)) return 1;
    const p = fetched[i];
    if (!p) return 0;
    const hash = await bytesHash(p.bytes);
    const same = await sameOnNote(noteId, hash);
    if (same) return same.image_role == null ? await annotate(sql`id = ${same.id}`) : 0;
    const path = `shot/${noteId}/${stem}--figure-${String(i + 1).padStart(2, "0")}.${IMAGE_TYPES[p.mime]}`;
    const { error } = await storage.upload(path, p.bytes, { contentType: p.mime, upsert: true });
    if (error) return 0;
    const size = pictureSize(p.bytes);
    const rows = await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, caption,
                image_role, source_page_url, caption_on_page, rendered_width_at_1440, rendered_height_at_1440,
                position_from_top_px_at_1440, captured_on, content_sha256)
              values (${noteId}, ${f.src}, ${path}, ${p.mime}, ${size?.width ?? null}, ${size?.height ?? null}, ${ctx.caption},
                'figure', ${pageUrl}, ${ctx.onPage}, ${f.width}, ${f.height}, ${f.top}, current_date, ${hash})
              on conflict (note_id, original_file) do nothing returning id`;
    return rows.length;
  })());
  return results.reduce((a, b) => a + b, 0);
}

// Embed an app-captured note with the same recipe as hopper-embed (title, why saved, link, body),
// then file it into projects by closeness to their anchor notes. Locked and binned notes are never embedded or filed.
async function embedAndFile(id: string, refile: boolean) {
  const [n] = await sql`
    select n.id, n.title, n.body, n.why_saved, n.is_locked, n.deleted_at,
      (select coalesce(l.page_title, l.url) from hopper.note_links l where l.note_id = n.id limit 1) as link,
      (select l.page_text from hopper.note_links l where l.note_id = n.id and l.page_text is not null limit 1) as link_text,
      (select string_agg(l.transcript_summary, ' | ') from hopper.note_links l where l.note_id = n.id and l.transcript_summary is not null) as video,
      (select string_agg(left(a.text_in_image, 400), ' | ') from hopper.attachments a where a.note_id = n.id and a.image_role is null and a.text_in_image is not null) as pages
    from hopper.notes n where n.id = ${id}`;
  if (!n || n.is_locked || n.deleted_at) return [];
  const text = [n.title, n.why_saved, n.link ? `Link: ${n.link}` : null, n.link_text ? String(n.link_text).slice(0, 800) : null,
    n.video ? `Video: ${String(n.video).slice(0, 600)}` : null, n.pages ? `Pages: ${String(n.pages).slice(0, 700)}` : null,
    n.body ? String(n.body).slice(0, 1200) : null]
    .filter(Boolean).join("\n").slice(0, 1800);
  if (!text.trim()) return [];
  const vec = await embed(text);
  await sql`insert into hopper.note_embeddings (note_id, embedding, model) values (${id}, ${vec}::extensions.vector, 'gte-small')
            on conflict (note_id) do update set embedding = excluded.embedding, created_at = now()`;
  if (!refile) return [];
  return await sql`select project, band from hopper.file_note(${id})`;
}

// HOP-119: Claude's edits. A ceiling an hour, so a runaway loop can't rewrite the Hopper.
const EDITS_PER_HOUR = 60;
async function writeWords(tx: any, n: any, c: Changes, side: "before" | "after") {
  const next = { title: n.title, body: n.body, why_saved: n.why_saved };
  for (const [f, x] of Object.entries(c)) (next as any)[f] = x![side];
  await tx`update hopper.notes set title = ${next.title}, body = ${next.body}, why_saved = ${next.why_saved}, edited_at = now() where id = ${n.id}`;
  return next;
}
// As when Keith edits a note: search catches up now, and his own captures go back to the tagger for a fresh summary and
// topics. Imported notes keep their tags, since a lock from the safety check there waits for the master password.
// Projects never move.
async function wordsChanged(n: any, why: boolean) {
  if (OWN_CAPTURES.includes(n.source)) await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked`;
  try { await embedAndFile(n.id, false); } catch (_) { /* search catches up on the next edit */ }
  if (why) background(chooseCapture(n.id));
}

// HOP-120: pictures Claude uploaded, moved from their waiting place onto a note. Each is used once.
async function attachUploads(noteId: string, ids: string[], room: number) {
  const out = { kept: 0, already: 0, missing: 0 };
  for (const id of ids) {
    if (out.kept >= room) { out.missing++; continue; }
    const [u] = await sql`update hopper.image_uploads set used_at = now()
                          where id = ${id}::uuid and uploaded_at is not null and used_at is null returning *`;
    if (!u) { out.missing++; continue; }
    if (await sameOnNote(noteId, u.content_sha256)) { await storage.remove([u.storage_path]); out.already++; continue; }
    const path = `app/${noteId}/${u.content_sha256.slice(0, 12)}.${IMAGE_TYPES[u.mime]}`;
    const { error } = await storage.move(u.storage_path, path);
    if (error) { await sql`update hopper.image_uploads set used_at = null where id = ${id}::uuid`; out.missing++; continue; }
    await sql`insert into hopper.attachments (note_id, storage_path, mime, width, height, content_sha256)
              values (${noteId}, ${path}, ${u.mime}, ${u.width}, ${u.height}, ${u.content_sha256})`;
    out.kept++;
  }
  return out;
}
const uploadIds = (b: any, service: boolean): string[] => service && Array.isArray(b.upload_ids)
  ? [...new Set<string>(b.upload_ids.map(String))].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, NOTE_IMAGES) : [];
// Uploads nobody attached within a day, and the rows of used ones.
async function sweepUploads() {
  const old = await sql`select id, storage_path from hopper.image_uploads where made_at < now() - interval '1 day' limit 200`;
  const files = old.map((r: any) => r.storage_path).filter(Boolean);
  if (files.length) { const { error } = await storage.remove(files); if (error) return 0; }
  if (old.length) await sql`delete from hopper.image_uploads where id = any(${sql.array(old.map((r: any) => r.id))}::uuid[])`;
  return old.length;
}

// HOP-43: a coarse device name from a user agent. iPads ask for desktop pages and say "Macintosh", so the app
// also says whether the screen takes touch.
function deviceFrom(ua: string, touch: boolean): string | null {
  if (!ua) return null;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return "iPad";
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "Chromebook";
  if (/Linux/.test(ua)) return "Linux";
  return "other";
}

// Who can unlock a note in the app: Keith's own locks, and safety-check locks on notes he captured
// himself (in the app, or clipped to Notion before Hopper existed), or asked Claude to save for him.
const OWN_CAPTURES = ["app", "notion-clip", "assistant"];

// Checklists (HOP-97, 10 Dec 2026): notes.list_items is Keep's own shape, [{ text, checked }], in Keith's order.
// Items without words are dropped; an empty list is stored as no list. Returns undefined for anything that isn't a list.
const LIST_MAX = 500, LIST_ITEM_MAX = 2000;
function cleanList(v: unknown): { text: string; checked: boolean }[] | null | undefined {
  if (v === null) return null;
  if (!Array.isArray(v)) return undefined;
  const items = v.slice(0, LIST_MAX).map((i: any) => ({ text: String(i?.text ?? "").replace(/\r?\n/g, " ").slice(0, LIST_ITEM_MAX), checked: i?.checked === true }))
    .filter((i) => i.text.trim());
  return items.length ? items : null;
}
const listWords = (v: any) => Array.isArray(v) ? v.map((i: any) => String(i?.text ?? "")).join("\n") : "";
const canUnlock = (n: any) => n.lock_source === "user" || (OWN_CAPTURES.includes(n.source) && ["classifier", "pattern"].includes(n.lock_source));

// HOP-36: a readable display title for notes with no title, or a file or site name for one. The stored title is never
// changed (Keith chose this over overwriting, 25 Nov): the display title is worked out on read, from the note's first
// line when it reads as a heading (on its own line above a gap, or the whole note when short), else from its summary.
const JUNK_TITLE = /^(screen ?shot\b.*|img[_ -]?\d.*|image\d*|photo\d*|untitled|pinterest|take a look!?\s*📌?|\d{5,}.*|.*\.(png|jpe?g|webp|gif|heic))$/i;
const badTitle = (t: string | null | undefined) => !t?.trim() || JUNK_TITLE.test(t.trim());
function shorten(s: string, max = 64) {
  s = s.replace(/\s+/g, " ").trim().replace(/[.,;:]+$/, "");
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 30)).replace(/[\s.,;:–(-]+$/, "") + "…";
}
function displayTitle(title: string | null, body: string | null, summary: string | null, format?: string | null): string | null {
  if (!badTitle(title)) return null;
  const text = (body ?? "").trim();
  const lines = text.split("\n").map((l) => l.trim());
  const first = lines[0] ?? "";
  const heading = first && !badTitle(first) && first.length <= 60 && !/^https?:\/\//i.test(first) && !/^[“"'«]/.test(first)
    && (lines.length === 1 || lines[1] === "");
  // Lists read better by what they are ("Short grocery list") than by their first item.
  if (heading && format !== "list") return first.replace(/[:.]+$/, "");
  const s = (summary ?? "").trim();
  if (s) {
    const clause = s.split(/(?<=[a-z0-9)”"])[.;](?:\s|$)/i)[0]
      .replace(/^(saved |a )?(pinterest (pin|link)|link|bookmark|screenshot|page)( from keith)?,? (to|of|with|showing|on) (an? |the )?/i, "");
    return shorten(clause).replace(/^./, (c) => c.toUpperCase());
  }
  return first && !badTitle(first) ? shorten(first) : null;
}

// Card fields for lists. Locked notes are reduced to title, date and the lock.
// Binned notes also carry deleted_at and erases_at (the earliest time the nightly job erases them).
// ---------- Look back (HOP-19, 10 Dec 2026) ----------
// A daily round of ten old notes, after Readwise's Daily Review: hopper.review_pick chooses them (through notes_for_ai, so
// never a locked, archived or binned note), up to half passages (quotes and book pages, one per book). The round is
// kept for the London day, so reopening it shows the same notes. Keep sends a note away for 4 weeks, then 10, then
// 6 months, then a year; Forget bins it (7 days to change his mind, and Undo in the round).
const ROUND_SIZE = 10;
const KEEP_DAYS = [28, 70, 182, 365];
async function lookBackRound() {
  const today = sql`(now() at time zone 'Europe/London')::date`;
  const [r] = await sql`select day::text as day, note_ids, answers from hopper.review_rounds where day = ${today}`;
  if (r) return r;
  const ids = (await sql`select hopper.review_pick(${ROUND_SIZE}) as id`).map((x: any) => x.id);
  const [made] = await sql`insert into hopper.review_rounds (day, note_ids) values (${today}, ${sql.array(ids)}::uuid[])
                           on conflict (day) do nothing returning day::text as day, note_ids, answers`;
  if (!made) return (await sql`select day::text as day, note_ids, answers from hopper.review_rounds where day = ${today}`)[0];
  if (ids.length) {
    await sql`insert into hopper.note_reviews (note_id, last_shown_at) select unnest(${sql.array(ids)}::uuid[]), now()
              on conflict (note_id) do update set last_shown_at = now()`;
  }
  return made;
}
// The round's notes still to answer, in order: unanswered, and still unlocked, unarchived and out of the Bin.
async function lookBackLeft(r: any): Promise<string[]> {
  const waiting = r.note_ids.filter((id: string) => !r.answers?.[id]);
  if (!waiting.length) return [];
  const live = new Set((await sql`select id from hopper.notes_for_ai where id = any(${sql.array(waiting)}::uuid[]) and not archived`)
    .map((x: any) => x.id));
  return waiting.filter((id: string) => live.has(id));
}
function lookBackCounts(r: any, left: string[]) {
  const answers = Object.values(r.answers ?? {}) as any[];
  return {
    day: r.day, total: answers.length + left.length, left: left.length,
    kept: answers.filter((a) => a.a === "keep").length, forgot: answers.filter((a) => a.a === "forget").length,
  };
}
// Each note as the round shows it: its card, plus the words to read (a passage's text, or a book page's transcribed
// words), the book it is from, its why-saved line and how often Keith has kept it before.
async function lookBackNotes(ids: string[]) {
  if (!ids.length) return [];
  const rows = await sql`select c.* from hopper.note_cards c join hopper.notes_for_ai n on n.id = c.id where c.id = any(${sql.array(ids)}::uuid[])`;
  const shown = new Map((await cards(rows)).map((c: any) => [c.id, c]));
  const more = new Map((await sql`
    select n.id, n.body, n.why_saved, n.list_items, n.medium, n.summary, coalesce(r.kept, 0) as kept,
      coalesce(n.format = 'quote' or n.medium = 'book-page', false) as passage,
      (select string_agg(a.text_in_image, E'\n\n' order by coalesce(a.original_file, a.storage_path), a.id) from hopper.attachments a
        where a.note_id = n.id and a.image_role is null and a.text_in_image is not null) as pages_text,
      (select json_build_object('title', w.title, 'author', case when nw.added_by <> 'ai' then p.name end)
        from hopper.note_works nw join hopper.works w on w.id = nw.work_id left join hopper.people p on p.id = w.person_id
        where nw.note_id = n.id order by nw.confirmed desc, (nw.added_by in ('reader', 'keith')) desc, nw.work_id limit 1) as work
    from hopper.notes_for_ai n left join hopper.note_reviews r on r.note_id = n.id
    where n.id = any(${sql.array(ids)}::uuid[])`).map((x: any) => [x.id, x]));
  const LIMIT = 1600;
  return ids.filter((id) => shown.has(id) && more.has(id)).map((id) => {
    const c: any = shown.get(id), m: any = more.get(id);
    const words = String((m.medium === "book-page" && m.pages_text) || m.body || "").trim();
    return {
      ...c, passage: m.passage, why_saved: m.why_saved || null, kept_before: m.kept, work: m.work ?? null,
      text: words.length > LIMIT ? `${words.slice(0, LIMIT).replace(/\s+\S*$/, "")}…` : words || null, more: words.length > LIMIT,
      list_items: m.list_items ?? null, summary: m.summary ?? null,
    };
  });
}
// The boards home's tile: how many are left today, and a line from the first one still waiting.
async function lookBackTile() {
  const r = await lookBackRound();
  const left = await lookBackLeft(r);
  const counts = lookBackCounts(r, left);
  if (!counts.total) return null;
  let line: string | null = null;
  if (left.length) {
    const [n] = await sql`select n.title, n.body, n.summary, n.format, (select a.text_in_image from hopper.attachments a
                            where a.note_id = n.id and a.image_role is null and a.text_in_image is not null limit 1) as page
                          from hopper.notes_for_ai n where n.id = ${left[0]}`;
    const words = String(n?.page || (n?.format === "quote" ? n?.body : null) || displayTitle(n?.title, n?.body, n?.summary, n?.format) || "").trim();
    line = words ? shorten(words.replace(/\s+/g, " "), 120) : null;
  }
  return { ...counts, line };
}

async function cards(rows: any[]) {
  const open = rows.filter((r) => !r.is_locked).map((r) => r.id);
  // A card whose cover is a post's poster frame also carries the clip, so the feed can play it while it is on screen
  // (Keith, 4 Dec).
  const covers = rows.filter((r) => !r.is_locked && r.image_path).map((r) => r.image_path);
  const clips = new Map((covers.length ? await sql`select storage_path, video_path, video_loops from hopper.attachments
                          where storage_path = any(${sql.array(covers)}::text[]) and video_path is not null` : [])
                          .map((c: any) => [c.storage_path, c]));
  const [pics, clipUrls] = await Promise.all([gridSigned(covers), signed([...clips.values()].map((c: any) => c.video_path))]);
  const urls = { ...clipUrls, ...pics };
  const media = await mediaKinds(open);
  // HOP-36: the note's first line and summary, for a display title where the title is missing or a file name.
  // A checklist's card shows its first items, as Keep's does (HOP-97): the first few still to do, and how many more.
  const heads = new Map((open.length ? await sql`select id, left(body, 300) as head, summary,
                          case when jsonb_typeof(list_items) = 'array' then list_items end as list_items from hopper.notes
                          where id = any(${sql.array(open)}::uuid[]) and not is_locked` : []).map((h: any) => [h.id, h]));
  // Projects on a card are the ones Keith filed it in (9 Dec 2026); Hopper's own guesses are suggestions, not projects.
  const filed = new Map((open.length ? await sql`select np.note_id, array_agg(p.name order by p.name) as names
                          from hopper.note_projects np join hopper.projects p on p.id = np.project_id
                          where np.note_id = any(${sql.array(open)}::uuid[]) and np.confirmed group by np.note_id` : [])
                          .map((r: any) => [r.note_id, r.names]));
  // HOP-47: a product page's price, read when the link was fetched.
  const prices = new Map((open.length ? await sql`select distinct on (note_id) note_id, price from hopper.note_links
                          where note_id = any(${sql.array(open)}::uuid[]) and price is not null order by note_id, fetched_at desc nulls last` : [])
                          .map((r: any) => [r.note_id, r.price]));
  return rows.map((r) => {
    const bin = r.deleted_at ? { deleted_at: r.deleted_at, erases_at: erasesAt(r.deleted_at) } : {};
    return r.is_locked
      ? { id: r.id, locked: true, title: r.title ?? null, created_at: r.created_at, user_locked: r.lock_source === "user", ...bin }
      : {
        id: r.id, locked: false, title: r.title, excerpt: r.excerpt, format: r.format, created_at: r.created_at,
        image: r.image_path ? urls[r.image_path] ?? null : (r.link_thumb ?? null),
        video: clips.has(r.image_path) ? { url: urls[clips.get(r.image_path).video_path] ?? null, loops: !!clips.get(r.image_path).video_loops } : null,
        host: r.link_url ? String(r.link_url).replace(/^https?:\/\/(www\.)?/, "").split("/")[0] : null,
        projects: filed.get(r.id) ?? [], score: r.score ?? undefined, pinned: !!r.pinned, color: r.keep_color ?? null,
        media: media.get(r.id) ?? null, ...bin, list: listPeek(heads.get(r.id)?.list_items),
        display_title: displayTitle(r.title, heads.get(r.id)?.head ?? null, heads.get(r.id)?.summary ?? null, r.format),
        price: prices.get(r.id) ?? undefined,
      };
  });
}

function listPeek(items: any) {
  if (!Array.isArray(items) || !items.length) return undefined;
  const todo = items.filter((i: any) => !i?.checked), ticked = items.length - todo.length;
  return { items: todo.slice(0, 8).map((i: any) => String(i?.text ?? "").slice(0, 120)), more: Math.max(0, todo.length - 8), ticked };
}

// What each card's thumbnail holds, for the small icon in its corner (HOP-44), by priority: a video, audio or PDF link,
// then a set of two or more pictures (with the count), then any other link. Page screenshots don't count as pictures.
async function mediaKinds(ids: string[]) {
  const out = new Map<string, { kind: string; count?: number }>();
  if (!ids.length) return out;
  const rows = await sql`
    select n.id,
      (select count(*)::int from hopper.attachments a where a.note_id = n.id and a.storage_path is not null
         and (a.image_role is null or a.image_role = 'figure')) as images,
      (select l.kind from hopper.note_links l where l.note_id = n.id
         order by case l.kind when 'video' then 0 when 'audio' then 1 when 'pdf' then 2 else 3 end limit 1) as link_kind
    from unnest(${sql.array(ids)}::uuid[]) as n(id)`;
  for (const r of rows) {
    const k = ["video", "audio", "pdf"].includes(r.link_kind) ? { kind: r.link_kind }
      : r.images > 1 ? { kind: "set", count: r.images }
      : r.link_kind ? { kind: "link" } : null;
    if (k) out.set(r.id, k);
  }
  return out;
}

// Each palette colour with the share of the image it covers, from the measurement stored with the read.
function withShares(d: any) {
  const share = new Map((d.measured?.palette ?? []).map((m: any) => [String(m.hex).toLowerCase(), m.share]));
  return (d.palette ?? []).map((p: any) => ({ ...p, share: p.share ?? share.get(String(p.hex).toLowerCase()) ?? null }));
}

// A picture's measured palette for the gallery's swatches: up to five colours, largest share first.
function swatchesOf(d: any) {
  const p = d?.measured?.palette;
  if (!Array.isArray(p) || !p.length) return null;
  return [...p].sort((x: any, y: any) => (y.share ?? 0) - (x.share ?? 0)).slice(0, 5)
    .map((c: any) => ({ hex: String(c.hex).toLowerCase(), share: c.share ?? null }));
}

// Same look (desktop gallery): how alike two measured palettes are, 0 to 1. Each colour of the first finds its nearest
// in the second in CIELAB, weighted by the share it covers, both ways round; overall lightness counts a little too.
function hexLab(h: string) {
  const v = parseInt(h.replace("#", ""), 16), lin = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)];
  const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function lookScore(a: any, b: any) {
  const pa = (a?.palette ?? []).map((c: any) => ({ lab: hexLab(c.hex), w: +c.share || 0 }));
  const pb = (b?.palette ?? []).map((c: any) => ({ lab: hexLab(c.hex), w: +c.share || 0 }));
  if (!pa.length || !pb.length) return 0;
  const near = (from: any[], to: any[]) => {
    const tot = from.reduce((s, c) => s + c.w, 0) || 1;
    return from.reduce((s, c) => s + c.w * Math.min(...to.map((t) => Math.hypot(c.lab[0] - t.lab[0], c.lab[1] - t.lab[1], c.lab[2] - t.lab[2]))), 0) / tot;
  };
  const d = (near(pa, pb) + near(pb, pa)) / 2;            // average ΔE; about 10 reads as close, 40 as unrelated
  const light = Math.abs((a.lightness ?? 50) - (b.lightness ?? 50)) / 100;
  return Math.max(0, 1 - d / 45) - 0.2 * light;
}
// ---- Search by colour (10 Dec 2026) ----
// Notes found by the colours of their pictures, from the palette measured with each design read (measured.palette:
// hex values with the share of the picture each covers). Measured numbers only, no model call. A colour is a family
// word (blue, warm brown, pale pink), a named shade (navy, terracotta, sage) or a hex code; light, dark, pale, bright,
// muted and deep narrow a family. Each picture scores the share it covers in the colour; a note scores its best picture.
const COLOUR_FAMILIES: Record<string, string> = {
  red: "#c0392b", orange: "#e67e22", yellow: "#f1c40f", green: "#27ae60", teal: "#16a085", blue: "#2f6fb5",
  purple: "#8e44ad", pink: "#e86a9a", brown: "#8b5a2b", beige: "#e8dcc0", black: "#111111", white: "#ffffff", grey: "#8a8a8a",
};
const COLOUR_WORDS: Record<string, string> = {
  gray: "grey", aqua: "teal", cyan: "teal", violet: "purple", cream: "beige", creamy: "beige", golden: "yellow",
  reds: "red", oranges: "orange", yellows: "yellow", greens: "green", blues: "blue", purples: "purple", pinks: "pink",
  browns: "brown", greys: "grey", grays: "grey", blacks: "black", whites: "white", neutral: "beige", neutrals: "beige",
};
// Named shades: a hex each, matched by closeness (CIELAB distance), so "navy" finds navy and not every blue.
const COLOUR_SHADES: Record<string, string> = {
  navy: "#1c2a4a", cobalt: "#0047ab", ultramarine: "#2a3fc2", indigo: "#3f2b8c", sky: "#87ceeb", turquoise: "#40e0d0",
  mint: "#98e3c1", sage: "#9caf88", olive: "#6b6b2a", forest: "#2c5e2e", emerald: "#2e9b6a", lime: "#a4d233",
  mustard: "#d4a017", ochre: "#cc7722", gold: "#d4af37", amber: "#ffb000", terracotta: "#c0603a", rust: "#b7410e",
  burgundy: "#7a1f33", maroon: "#6d1a1a", crimson: "#b0172f", scarlet: "#e0301e", coral: "#ff7f50", salmon: "#f08070",
  peach: "#ffcba4", blush: "#f1c6c2", lavender: "#b9a6e0", lilac: "#c8a2c8", plum: "#6e3a5e", magenta: "#d0208c",
  charcoal: "#36393d", ivory: "#fffff0", tan: "#d2b48c", khaki: "#c3b091", sand: "#d8c39a", chocolate: "#5a3825",
};
const COLOUR_MODS: Record<string, (L: number, C: number) => boolean> = {
  light: (L) => L >= 65, dark: (L) => L <= 40, pale: (L, C) => L >= 72 && C <= 45, pastel: (L, C) => L >= 72 && C <= 45,
  bright: (_L, C) => C >= 55, vivid: (_L, C) => C >= 55, saturated: (_L, C) => C >= 55,
  muted: (_L, C) => C <= 35, dusty: (_L, C) => C <= 35, dull: (_L, C) => C <= 35, deep: (L, C) => L <= 45 && C >= 30,
};
const COLOUR_FILLER = new Set(["and", "with", "in", "of", "colour", "colours", "color", "colors", "coloured", "colored", "tones", "tone", "toned", "ish"]);
// The families one colour belongs to, from its lightness L, chroma C and hue h (degrees) in CIELAB.
function colourFamilies(L: number, C: number, h: number): string[] {
  const out: string[] = [];
  if (L >= 70 && C < 30 && C >= 6 && h >= 40 && h < 112) out.push("beige");
  if (C < 15) { out.push(L < 22 ? "black" : L > 90 ? "white" : "grey"); return out; }
  if (L < 12) out.push("black");
  if (h >= 30 && h < 90 && L < 50 && C < 60) { out.push("brown"); return out; }
  if (h >= 340 || h < 20) out.push(L >= 50 ? "pink" : "red");
  else if (h < 50) out.push(L >= 72 ? "pink" : "red");
  else if (h < 75) out.push("orange");
  else if (h < 112) { if (!out.includes("beige")) out.push(L >= 58 ? "yellow" : "green"); }
  else if (h < 170) out.push("green");
  else if (h < 225) out.push("teal");
  else if (h < 310) out.push("blue");
  else out.push("purple");
  return out;
}
function labLCh(hex: string) {
  const [L, a, b] = hexLab(hex);
  return { lab: [L, a, b], L, C: Math.hypot(a, b), h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360 };
}
type ColourWant = { label: string; hex: string; weight: (hex: string) => number };
// How much a colour counts towards a wanted one, 0 to 1: a family (with any modifier) is all or nothing; a shade or hex
// counts fully within a CIELAB distance of 10 and fades out by 22.
function nearWeight(target: string) {
  const t = hexLab(target);
  return (hex: string) => {
    const c = hexLab(hex), d = Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2]);
    return d <= 10 ? 1 : d >= 22 ? 0 : (22 - d) / 12;
  };
}
// The colours a search names, and the words left over. "teal and orange posters" gives teal, orange and "posters".
function colourInQuery(q: string): { colours: ColourWant[]; rest: string } | null {
  const toks = q.toLowerCase().replace(/[^\p{L}\p{N}#\s]/gu, " ").split(/\s+/).filter(Boolean);
  const colours: ColourWant[] = [], rest: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    let tk = toks[i];
    const hexm = tk.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
    if (hexm) {
      const hex = `#${hexm[1].length === 3 ? [...hexm[1]].map((x) => x + x).join("") : hexm[1]}`;
      colours.push({ label: hex, hex, weight: nearWeight(hex) });
      continue;
    }
    const mod = COLOUR_MODS[tk] ? tk : null;
    if (mod && i + 1 < toks.length) tk = toks[i + 1];
    const shade = COLOUR_SHADES[tk];
    const fam = COLOUR_FAMILIES[tk] ? tk : COLOUR_WORDS[tk] ?? null;
    if (!shade && !fam) { if (!COLOUR_FILLER.has(toks[i])) rest.push(toks[i]); continue; }
    if (mod) i++;
    if (shade) {
      // "sky blue", "forest green", "olive green": the shade, with the family word after it taken too.
      const next = toks[i + 1];
      const label = next && (COLOUR_FAMILIES[next] || COLOUR_WORDS[next]) ? `${tk} ${next}` : tk;
      if (label !== tk) i++;
      colours.push({ label: mod ? `${mod} ${label}` : label, hex: COLOUR_SHADES[tk], weight: nearWeight(COLOUR_SHADES[tk]) });
    } else {
      const test = mod ? COLOUR_MODS[mod] : null;
      colours.push({ label: mod ? `${mod} ${fam}` : fam!, hex: COLOUR_FAMILIES[fam!], weight: (hex: string) => {
        const c = labLCh(hex);
        return colourFamilies(c.L, c.C, c.h).includes(fam!) && (!test || test(c.L, c.C)) ? 1 : 0;
      } });
    }
  }
  if (!colours.length) return null;
  // A colour word on its own inside a longer phrase can be a name ("Blue Note", "Black Mirror"): the plain search
  // still runs on the whole query, so those notes come after the colour matches.
  return { colours: colours.slice(0, 3), rest: rest.join(" ") };
}
// One picture's share in every wanted colour (0 to 1): the least of them, so "teal and orange" needs both.
function colourCover(palette: any[], want: ColourWant[]) {
  const cols = (palette ?? []).filter((p: any) => /^#[0-9a-f]{6}$/i.test(String(p.hex)) && +p.share > 0);
  const tot = cols.reduce((s: number, p: any) => s + +p.share, 0);
  if (!tot) return 0;
  return Math.min(...want.map((w) => cols.reduce((s: number, p: any) => s + +p.share * w.weight(String(p.hex)), 0) / tot));
}
// A note shows a colour when at least this share of one of its pictures is in it.
const COLOUR_MIN = 0.12;
// Every live, unlocked note with a picture in the wanted colours, most covered first, with its best picture's share.
async function colourNotes(want: ColourWant[]) {
  const rows = await sql`
    select a.note_id, a.design_read->'measured'->'palette' as palette from hopper.attachments a join hopper.notes n on n.id = a.note_id
    where a.design_read->'measured'->'palette' is not null and coalesce(a.image_role, '') <> 'first-screen-390'
      and not n.is_locked and n.deleted_at is null`;
  const best = new Map<string, number>();
  for (const r of rows) { const c = colourCover(r.palette, want); if (c > (best.get(r.note_id) ?? 0)) best.set(r.note_id, c); }
  return [...best].filter(([, c]) => c >= COLOUR_MIN).sort((a, b) => b[1] - a[1]).map(([id, cover]) => ({ id, cover }));
}
// Same look's CLIP term (9 Dec 2026): picture-to-picture similarity runs about 0.5 for unrelated pictures and 0.75 to
// 0.85 for close ones in Keith's library, so it counts from SAME_LOOK_FROM and reaches SAME_LOOK_W at 0.3 above it.
const SAME_LOOK_FROM = 0.55;
const SAME_LOOK_W = 1.2;
// Shared tags as a share of the smaller set, 0 to 1.
function overlap(a: string[] | null, b: string[] | null) {
  if (!a?.length || !b?.length) return 0;
  const s = new Set(a);
  return b.filter((x) => s.has(x)).length / Math.min(a.length, b.length);
}

// The page read (hopper-design, on the page's link) as the note page shows it. Older hand-written layout reads have no v.
function pageReadFor(r: any) {
  if (!r?.v) return null;
  return {
    summary: r.summary, first_screen: r.first_screen, phone: r.phone, structure: r.structure, width_use: r.width_use,
    image_treatment: r.image_treatment, type_and_colour: r.type_and_colour, palette: r.palette ?? [], moves: r.moves ?? [],
    move_notes: r.move_notes || null, motion: r.motion || null, strengths: r.strengths ?? [], gaps: r.gaps ?? [],
    borrow: r.how_to_borrow || null, read_at: r.read_at,
  };
}

// The design read (from hopper-design) as the note page shows it: only for images judged design references.
// A figure's light read has only a summary, moves and annotations.
function designFor(d: any) {
  if (!d?.is_reference) return null;
  if (d.light) return { light: true, kind: d.kind, summary: d.summary, moves: d.moves ?? [], annotations: d.annotations || null };
  return {
    kind: d.kind, summary: d.summary, palette: withShares(d), colour_notes: d.colour_notes || null,
    type: d.typography?.classification ?? [], families: (d.typography?.likely_families ?? []).map((f: any) => f.name),
    type_notes: d.typography?.hierarchy || null, layout: d.layout?.structure || null, density: d.density,
    components: d.components ?? [], techniques: d.techniques ?? [], mood: d.mood ?? [], era: d.era || null,
    good_for: d.good_reference_for ?? [], borrow: d.how_to_borrow || null,
  };
}

// Book pages (3 Dec 2026): find or make the person and the work as the tagger does, and fill the book's facts where
// empty. The same helper lives in hopper-book.
async function workFor(tx: any, b: { title: string; author?: string; year?: string; publisher?: string; edition?: string; openlibrary_key?: string }) {
  let person: any = null;
  if (b.author) {
    [person] = await tx`select id from hopper.people where lower(name) = lower(${b.author})
                        or lower(${b.author}) = any(select lower(x) from unnest(aliases) x)`;
    if (!person) [person] = await tx`insert into hopper.people (name) values (${b.author}) returning id`;
  }
  let [work] = await tx`select id from hopper.works where lower(title) = lower(${b.title})
                        and (person_id is not distinct from ${person?.id ?? null} or ${person?.id ?? null}::uuid is null) limit 1`;
  if (!work) [work] = await tx`insert into hopper.works (title, person_id) values (${b.title}, ${person?.id ?? null}) returning id`;
  const year = Number.parseInt(String(b.year ?? ""), 10);
  await tx`update hopper.works set kind = 'book', year = coalesce(year, ${Number.isFinite(year) ? year : null}),
             publisher = coalesce(publisher, ${b.publisher || null}), edition = coalesce(edition, ${b.edition || null}),
             openlibrary_key = coalesce(openlibrary_key, ${b.openlibrary_key || null})
           where id = ${work.id}`;
  return { work_id: work.id, person_id: person?.id ?? null };
}

// ---------- Through the hopper (8 Dec 2026, Keith) ----------
// What Hopper's background sweeps have done, overall (a progress bar on the boards home while anything waits) and for
// one note (checkpoints at its foot while one of its steps waits). Every step already leaves its mark on a row, so the
// counts come from those marks; nothing new is stored. Locked and binned notes are never counted: they never reach a
// model. RATES are items an hour, from each sweep's cron schedule and batch size (hopper-*-sweep jobs):
// tag 3 runs x 15 notes, words 6 x 6 pictures, design 3 x 2 pictures, book 6 x 1 note, motion 6 x 2 clips. The
// sweeps take the newest first, so a note's wait counts only the waiting items saved after it.
const RATES: Record<string, number> = { filed: 45, searchable: 45, words: 36, design: 6, book: 6, motion: 12 };
const STEP_LABELS: Record<string, string> = { filed: "Filed", searchable: "Searchable", words: "Words", design: "Design read",
  book: "Book pages", motion: "Motion" };
// Which pictures each step reads (the sweeps' own conditions, see hopper.words_waiting() and hopper-design).
const DESIGN_PIC = `(a.image_role is null or a.image_role = 'figure') and n.medium is distinct from 'book-page' and not (${PREVIEW_SQL})`;
const WORDS_PIC = `a.image_role is null and n.medium is distinct from 'book-page'`;
const DESIGN_DONE = `a.design_read is not null`;
const WORDS_DONE = `(a.text_read is not null or a.book_read is not null)`;
const MOTION_DONE = `(coalesce(a.video_motion, '{}'::jsonb) ? 'read' or coalesce((a.video_motion->>'failed')::int, 0) >= 3)`;

async function hopperStatus() {
  const [n] = await sql`select count(*)::int as total, count(n.tagged_at)::int as filed, count(e.note_id)::int as searchable
    from hopper.notes_for_ai n left join hopper.note_embeddings e on e.note_id = n.id`;
  const [p] = await sql.unsafe(`select
      count(*) filter (where ${DESIGN_PIC})::int as design_total, count(*) filter (where ${DESIGN_PIC} and ${DESIGN_DONE})::int as design,
      count(*) filter (where ${WORDS_PIC})::int as words_total, count(*) filter (where ${WORDS_PIC} and ${WORDS_DONE})::int as words,
      count(*) filter (where a.video_path is not null)::int as motion_total,
      count(*) filter (where a.video_path is not null and ${MOTION_DONE})::int as motion
    from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id where a.storage_path is not null`);
  const [bk] = await sql`select count(*)::int as total,
      count(*) filter (where n.tagged_at is not null and n.id not in (select hopper.books_waiting()))::int as done
    from hopper.notes_for_ai n where n.medium = 'book-page'`;
  const step = (key: string, done: number, total: number, unit: string) => {
    const waiting = Math.max(0, total - done);
    return { key, label: STEP_LABELS[key], unit, done, total, waiting, hours: waiting ? waiting / RATES[key] : 0 };
  };
  const steps = [
    step("filed", n.filed, n.total, "note"), step("searchable", n.searchable, n.total, "note"),
    step("words", p.words, p.words_total, "picture"), step("design", p.design, p.design_total, "picture"),
    step("book", bk.done, bk.total, "note"), step("motion", p.motion, p.motion_total, "clip"),
  ];
  return { steps, waiting: steps.some((s) => s.waiting > 0) };
}

// One note's checkpoints: Saved, then each step that applies to it, done or waiting (with its wait in hours).
async function throughFor(n: any) {
  const [m] = await sql.unsafe(`select
      exists (select 1 from hopper.note_embeddings e where e.note_id = $1) as searchable,
      (select count(*)::int from hopper.attachments a join hopper.notes n on n.id = a.note_id where a.note_id = $1 and a.storage_path is not null and ${DESIGN_PIC}) as design_total,
      (select count(*)::int from hopper.attachments a join hopper.notes n on n.id = a.note_id where a.note_id = $1 and a.storage_path is not null and ${DESIGN_PIC} and ${DESIGN_DONE}) as design,
      (select count(*)::int from hopper.attachments a join hopper.notes n on n.id = a.note_id where a.note_id = $1 and a.storage_path is not null and ${WORDS_PIC}) as words_total,
      (select count(*)::int from hopper.attachments a join hopper.notes n on n.id = a.note_id where a.note_id = $1 and a.storage_path is not null and ${WORDS_PIC} and ${WORDS_DONE}) as words,
      (select count(*)::int from hopper.attachments a where a.note_id = $1 and a.video_path is not null) as motion_total,
      (select count(*)::int from hopper.attachments a where a.note_id = $1 and a.video_path is not null and ${MOTION_DONE}) as motion,
      $1::uuid in (select hopper.books_waiting()) as book_waiting,
      (select count(*)::int from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
        where a.storage_path is not null and ${DESIGN_PIC} and not ${DESIGN_DONE} and n.created_at > $2) as design_ahead,
      (select count(*)::int from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
        where a.storage_path is not null and ${WORDS_PIC} and not ${WORDS_DONE} and n.created_at > $2) as words_ahead,
      (select count(*)::int from hopper.notes_for_ai n where n.tagged_at is null and n.created_at > $2) as filed_ahead`, [n.id, n.created_at]);
  const wait = (key: string, ahead: number, mine: number) => (ahead + mine) / RATES[key];
  const steps: any[] = [{ key: "saved", label: "Saved", done: true, at: n.created_at }];
  steps.push({ key: "filed", label: STEP_LABELS.filed, done: !!n.tagged_at, hours: n.tagged_at ? 0 : wait("filed", m.filed_ahead, 1) });
  // Embedding follows filing, so a note waiting to be filed waits as long to be searchable.
  steps.push({ key: "searchable", label: STEP_LABELS.searchable, done: m.searchable,
    hours: m.searchable ? 0 : n.tagged_at ? 1 / RATES.searchable : wait("filed", m.filed_ahead, 1) });
  if (n.medium === "book-page") {
    const done = !!n.tagged_at && !m.book_waiting;
    steps.push({ key: "book", label: STEP_LABELS.book, done, hours: done ? 0 : 1 / RATES.book });
  } else {
    if (m.words_total) steps.push({ key: "words", label: STEP_LABELS.words, done: m.words === m.words_total,
      hours: m.words === m.words_total ? 0 : wait("words", m.words_ahead, m.words_total - m.words) });
    if (m.design_total) steps.push({ key: "design", label: STEP_LABELS.design, done: m.design === m.design_total,
      hours: m.design === m.design_total ? 0 : wait("design", m.design_ahead, m.design_total - m.design) });
  }
  if (m.motion_total) steps.push({ key: "motion", label: STEP_LABELS.motion, done: m.motion === m.motion_total,
    hours: m.motion === m.motion_total ? 0 : (m.motion_total - m.motion) / RATES.motion });
  return steps;
}

// What the note view shows about a note's book: null unless the note is (or was) book pages. status is "reading"
// while hopper-book hasn't finished, then identified, ask, unknown, confirmed or not-pages. others: the other notes
// from the same book (linked by hopper-book or Keith), oldest first, so pages saved apart read as one book.
async function bookFor(n: any) {
  const br = n.book_read;
  if (n.medium !== "book-page" && !br) return null;
  const pick = (c: any) => c && { title: c.title, author: c.author || null, year: c.year || null, edition: c.edition || null,
                                  publisher: c.publisher || null, confidence: c.confidence || null, basis: c.basis || null,
                                  openlibrary_key: c.openlibrary_key || null };
  const workId = br?.book?.work_id ?? null;
  // HOP-86: the book's reading status, so the note view can mark it Read without a trip to the Books board.
  const [work] = workId ? await sql`select id, title, reading_status, status_by from hopper.works where id = ${workId} and kind = 'book' and not not_book` : [];
  const others = workId ? await sql`
      select o.id, o.title, o.summary, o.body, o.format, o.book_read->>'page' as page from hopper.note_works nw join hopper.notes o on o.id = nw.note_id
      where nw.work_id = ${workId} and nw.note_id <> ${n.id} and nw.added_by in ('reader', 'keith')
        and not o.is_locked and o.deleted_at is null
      order by o.created_at limit 20` : [];
  return {
    status: br?.status ?? (n.medium === "book-page" ? "reading" : null),
    book: pick(br?.book), candidates: (br?.candidates ?? []).map(pick), page: br?.page || null,
    others: others.map((o: any) => ({ id: o.id, title: displayTitle(o.title, o.body, o.summary, o.format) ?? o.title, page: o.page || null })),
    work: work ? { id: work.id, title: work.title, status: work.reading_status ?? null, by: work.status_by ?? null } : null,
  };
}

// Book lists (9 Dec 2026): what the note view's shelf shows. Only a note hopper-book found a list of books in.
function bookListFor(n: any) {
  const bl = n.book_list;
  if (!bl || bl.status !== "listed" || !Array.isArray(bl.books) || !bl.books.length) return null;
  return bl.books.map((b: any) => ({
    title: b.title || null, author: b.author || null, year: b.year || null, as_written: b.as_written || null,
    confidence: b.confidence || null, note: b.note || null, openlibrary_key: b.openlibrary_key || null, isbn: b.isbn || null,
    cover: b.cover_id ? `https://covers.openlibrary.org/b/id/${Number(b.cover_id)}-M.jpg` : null,
  }));
}

// ---------- Books board (9 Dec 2026, Keith chose "A, with B as a toggle") ----------
// Every book Hopper found across the notes, on one board with a reading tracker. A book is a work of kind 'book' that a
// live note mentions (any link: a list, book pages, the tagger, Keith), or one Keith has given a reading status. "Not a
// book" hides a work for good. Locked notes show as "Locked note", never with their title. Reading status is Keith's.
const OL_COVER = (id: any) => (id ? `https://covers.openlibrary.org/b/id/${Number(id)}-M.jpg` : null);
async function booksBoard() {
  const rows = await sql`
    select w.id, w.title, p.name as author, w.year, w.openlibrary_key, w.cover_id, w.isbn, w.reading_status, w.status_at, w.status_by, w.blurb,
           coalesce(json_agg(json_build_object('id', n.id, 'title', n.title, 'body', left(n.body, 400), 'summary', n.summary,
                    'format', n.format, 'locked', n.is_locked, 'pages', nw.added_by in ('reader', 'keith') and n.medium = 'book-page',
                    'at', n.created_at) order by n.created_at desc) filter (where n.id is not null), '[]') as notes
    from hopper.works w left join hopper.people p on p.id = w.person_id
    left join hopper.note_works nw on nw.work_id = w.id
    left join hopper.notes n on n.id = nw.note_id and n.deleted_at is null
    where w.kind = 'book' and not w.not_book
    group by w.id, p.name
    having count(n.id) > 0 or w.reading_status is not null`;
  return rows.map((r: any) => ({
    id: r.id, title: r.title, author: r.author ?? null, year: r.year ?? null, openlibrary_key: r.openlibrary_key ?? null,
    isbn: r.isbn ?? null, cover: OL_COVER(r.cover_id), status: r.reading_status ?? null, status_at: r.status_at ?? null, status_by: r.status_by ?? null,
    pages: r.notes.some((n: any) => n.pages),
    // hopper-book's two lines (what the book is, why it is in the notes), written from unlocked notes only.
    blurb: r.blurb?.about || r.blurb?.why ? { about: r.blurb.about ?? null, why: r.blurb.why ?? null, sure: r.blurb.sure !== false,
                                             doubt: r.blurb.doubt ?? null } : null,
    last: r.notes[0]?.at ?? r.status_at ?? null,
    notes: r.notes.map((n: any) => ({ id: n.id, locked: !!n.locked, pages: !!n.pages,
      title: n.locked ? "Locked note" : (displayTitle(n.title, n.body, n.summary, n.format) ?? n.title ?? "Untitled note") })),
  }));
}

// ---------- Library (HOP-121) ----------
// Every picture read as a design reference, and every captured page by its desktop first screen (a page read describes
// it where the screen has no read of its own). library.ts puts each under its styles, hue and tones.
const LIBRARY_FROM = `hopper.attachments a join hopper.notes n on n.id = a.note_id
  left join hopper.note_links l on l.note_id = a.note_id and l.url = a.source_page_url and a.image_role = 'first-screen-1440'`;
const LIBRARY_WHERE = `not n.is_locked and not n.archived and n.deleted_at is null and a.storage_path is not null
  and (a.image_role is null or a.image_role = 'first-screen-1440')
  and ((a.design_read->>'is_reference')::boolean or (a.design_read is null and l.layout_read is not null))`;
const libraryTitle = (t: string | null, summary: string | null) =>
  (badTitle(t) || / on X$/.test(t!.trim()) ? (summary ? shorten(summary.split(/[:;]\s|,\s|\.\s/)[0]) : null) : t!.trim()) || "Untitled";
async function libraryBoard(pictures: boolean) {
  const rows = await sql`
    select a.id, a.note_id, n.title, n.created_at as at, a.storage_path, a.feels, a.feels_by,
           case when a.design_read is null then 'web-ui' else a.design_read->>'kind' end as kind,
           case when a.design_read is null then n.summary else a.design_read->>'summary' end as summary,
           case when a.design_read is null then l.layout_read->'palette' else a.design_read->'palette' end as palette,
           a.design_read->'typography'->'classification' as classes,
           case when a.design_read is null then l.layout_read->>'type_and_colour' end as type_words,
           a.design_read->'typography'->'likely_families' as guesses, l.type_scale->'at_1440'->'families' as measured,
           a.type_read->'lettering' as lettering
    from ${sql.unsafe(LIBRARY_FROM)}
    where ${sql.unsafe(LIBRARY_WHERE)}
      and (coalesce(a.design_read->>'kind', '') = any(${sql.array(PICTURE_KINDS)}::text[])) = ${pictures}::boolean
    order by n.created_at desc, a.id` as any[];
  const urls = pictures ? {} : await gridSigned(rows.map((r) => r.storage_path));
  return rows.map((r) => ({ ...shelve({ ...r, title: libraryTitle(r.title, r.summary) } as SaveRow), image: (urls as any)[r.storage_path] ?? null }));
}
async function librarySave(id: string) {
  const [r] = await sql`select a.id, a.note_id, a.storage_path, a.width, a.height, a.design_read as d, l.layout_read as p
                        from ${sql.unsafe(LIBRARY_FROM)} where a.id = ${id} and ${sql.unsafe(LIBRARY_WHERE)}` as any[];
  if (!r) return null;
  const urls = await signed([r.storage_path]), d = r.d, t = d?.typography;
  return {
    id: r.id, note: r.note_id, picture: urls[r.storage_path] ? { url: urls[r.storage_path], width: r.width, height: r.height } : null,
    summary: (d ? d.summary : r.p.summary) || null, palette: withShares(d ?? r.p), colour_notes: d?.colour_notes || null,
    type: d ? { classes: t?.classification ?? [], order: t?.hierarchy || null, notes: t?.notes || null,
                families: (t?.likely_families ?? []).filter((f: any) => f?.name).map((f: any) => ({ name: f.name, confidence: f.confidence ?? null })) }
            : { classes: [], order: r.p.type_and_colour || null, notes: null, families: [] },
    borrow: (d ? d.how_to_borrow : r.p.how_to_borrow) || null,
  };
}

// The Pages shelf (HOP-122): every captured page with its sections (hopper-sections), shown as windows onto the page's own
// small picture, so a hundred sections cost no more to load than the pages they come from.
const PAGES_FROM = `hopper.note_links l join hopper.notes n on n.id = l.note_id
  join hopper.attachments a on a.note_id = l.note_id and a.source_page_url = l.url and a.image_role = 'full-page' and a.storage_path is not null`;
const PAGES_WHERE = "not n.is_locked and not n.archived and n.deleted_at is null";
const PARTS = `jsonb_agg(jsonb_build_object('path', a.storage_path, 'w', a.width, 'h', a.height) order by a.position_from_top_px_at_1440 nulls first, a.id)`;
async function libraryPages() {
  const rows = await sql`select l.id, l.note_id, l.url, n.created_at as at, l.page_sections as s, l.page_scroll->>'path' is not null as clip, l.layout_read->'palette' as palette, l.layout_read->>'summary' as summary, ${sql.unsafe(PARTS)} as parts
    from ${sql.unsafe(PAGES_FROM)} where ${sql.unsafe(PAGES_WHERE)} group by l.id, n.id order by n.created_at desc, l.url` as any[];
  const urls = await gridSigned(rows.flatMap((r) => r.parts.map((p: any) => p.path)));
  return rows.map((r) => shelvePage(r, urls)).filter(Boolean);
}
async function libraryPage(id: string) {
  const [r] = await sql`select l.id, l.layout_read as p, l.page_sections as s, l.page_scroll as clip, ${sql.unsafe(PARTS)} as parts,
      (select f.storage_path from hopper.attachments f where f.note_id = l.note_id and f.source_page_url = l.url and f.image_role = 'first-screen-390' and f.storage_path is not null limit 1) as phone
    from ${sql.unsafe(PAGES_FROM)} where l.id = ${id} and ${sql.unsafe(PAGES_WHERE)} group by l.id` as any[];
  if (!r) return null;
  const urls = await signed([...r.parts.map((p: any) => p.path), r.phone, r.clip?.path]);
  return { id: r.id, clip: clipOf(r.clip, urls), parts: partsShown(r).map((p: any) => urls[p.path] ?? null), phone: urls[r.phone] ?? null, summary: r.p?.summary || null,
    palette: withShares(r.p ?? {}), type: r.p?.type_and_colour || null, borrow: r.p?.how_to_borrow || null };
}

// "Not this book": Keith gives the right title and author; Open Library fills the year, cover and ISBN where it knows it.
const OL_UA = "Hopper/1.0 (personal notebook; book lookup)";
const olNorm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[:;(]/)[0]
  .replace(/^(the|a|an)\s+/, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
async function olLookup(title: string, author: string) {
  try {
    const main = title.split(/[:;(]/)[0].trim() || title;
    const first = author.split(/\s+and\s+|\s*[&,;(]\s*/)[0].trim();
    const fields = "key,title,author_name,first_publish_year,cover_i,isbn";
    const q = new URLSearchParams({ title: main, limit: "5", fields });
    if (first) q.set("author", first);
    const r = await fetch(`https://openlibrary.org/search.json?${q}`, { headers: { "user-agent": OL_UA }, signal: AbortSignal.timeout(8000) });
    const docs = r.ok ? ((await r.json()).docs ?? []) : [];
    const t = olNorm(title), surname = olNorm(first).split(" ").pop() ?? "";
    for (const d of docs) {
      const dt = olNorm(String(d.title ?? ""));
      if (!dt || !(dt.startsWith(t) || t.startsWith(dt))) continue;
      const authors = (d.author_name ?? []).map((x: string) => olNorm(x));
      if (surname && authors.length && !authors.some((x: string) => x.includes(surname))) continue;
      return { openlibrary_key: d.key ?? null, year: d.first_publish_year ?? null, cover_id: d.cover_i ?? null,
               isbn: (d.isbn ?? []).find((x: string) => /^97[89]\d{10}$/.test(x)) ?? null };
    }
  } catch (_) { /* Open Library can wait */ }
  return null;
}

// Stacks (HOP-85, 4 Dec 2026): in the feed's Stacked view, notes that share a book gather into one stack card. A stack
// is a book Hopper read pages of (a book-page note linked by hopper-book or Keith) or a work the tagger found in 3 or
// more notes. Works group by their title folded without subtitle, leading article, case or punctuation, so "The Year of
// Our Lord 1943" and "The Year of Our Lord 1943: Christian Humanism in an Age of Crisis" are one stack. A book-page
// note joins only its own book's stack, never the works it mentions. Locked, archived and binned notes never stack.
// Titles come from works and authors from the book read, never from a note's own words.
const STACK_MIN_NOTES = 3;
// A topic in a project with sections is one of its sections; elsewhere it is a shared tagger topic.
const topicMatch = (project: string | null, topic: string | null) => sql`(${topic}::text is null or case
  when ${project}::uuid is not null and exists (select 1 from hopper.sections s where s.project_id = ${project}::uuid)
  then exists (select 1 from hopper.note_sections ns join hopper.sections s on s.id = ns.section_id
               where ns.note_id = n.id and s.project_id = ${project}::uuid and lower(s.name) = lower(${topic}::text))
  else exists (select 1 from hopper.note_topics nt join hopper.topics t on t.id = nt.topic_id where nt.note_id = n.id and t.name = ${topic}::text) end)`;
// Hopper's guess at a section for unsorted notes: the section whose filed notes are, on average, closest in meaning
// (their embeddings' centroid), offered only when it beats the runner-up by GUESS_MARGIN. On Lurûn's 148 filed notes
// (7 Dec 2026, leaving each note out) that guessed right 85% of the time for about half the notes; below the margin it
// was nearer a coin toss, so those notes get no chip and are dragged instead. Sections need two notes. No model call.
const GUESS_MARGIN = 0.01;
async function sectionGuesses(project: string, ids: string[]) {
  if (!ids.length) return new Map();
  const rows = await sql`
    with c as (
      select ns.section_id, extensions.avg(e.embedding) as v
      from hopper.note_sections ns join hopper.sections s on s.id = ns.section_id join hopper.note_embeddings e on e.note_id = ns.note_id
      where s.project_id = ${project}::uuid group by ns.section_id having count(*) >= 2),
    r as (
      select e.note_id, c.section_id, e.embedding <=> c.v as d, row_number() over (partition by e.note_id order by e.embedding <=> c.v) as rn
      from hopper.note_embeddings e cross join c where e.note_id = any(${sql.array(ids)}::uuid[]))
    select r1.note_id, s.id as section_id, s.name, coalesce(r2.d - r1.d, 1) as margin
    from r r1 join hopper.sections s on s.id = r1.section_id left join r r2 on r2.note_id = r1.note_id and r2.rn = 2
    where r1.rn = 1`;
  return new Map(rows.filter((r: any) => r.margin >= GUESS_MARGIN).map((r: any) => [r.note_id, { section_id: r.section_id, name: r.name }]));
}
async function stackGroups(project: string | null, topic: string | null) {
  const rows = await sql`
    with w as (
      select nw.note_id, nw.added_by, wk.title, wk.kind, pe.name as person, n.created_at, n.medium,
             n.book_read->'book'->>'author' as read_author,
             lower(regexp_replace(regexp_replace(split_part(wk.title, ':', 1), '^\s*(the|a|an)\s+', '', 'i'), '[^[:alnum:]]+', '', 'g')) as key
      from hopper.note_works nw join hopper.works wk on wk.id = nw.work_id join hopper.notes n on n.id = nw.note_id
      left join hopper.people pe on pe.id = wk.person_id
      where n.deleted_at is null and not n.archived and not n.is_locked
        and (n.medium is distinct from 'book-page' or nw.added_by in ('reader', 'keith'))
        and (${project}::uuid is null or exists (select 1 from hopper.note_projects np where np.note_id = n.id and np.project_id = ${project}::uuid and np.confirmed))
        and ${topicMatch(project, topic)}
    ), g as (
      select key from w where key <> '' group by key
      having bool_or(kind = 'book' and added_by in ('reader', 'keith')) or count(distinct note_id) >= ${STACK_MIN_NOTES}
    )
    select w.*, (select count(*)::int from hopper.attachments a where a.note_id = w.note_id) as images
    from w join g using (key)`;
  const by = new Map<string, any>();
  for (const r of rows) {
    const s = by.get(r.key) ?? { key: r.key, titles: [], authors: [], notes: new Map(), book: false };
    const isBook = r.kind === "book" && (r.added_by === "reader" || r.added_by === "keith");
    s.book ||= isBook;
    s.titles.push({ t: r.title, book: isBook });
    // Only a book Hopper read has a trustworthy author: the tagger's person on a work is often someone the note is
    // about (Orwell on the Book of Common Prayer), so a stack found by the tagger shows no author.
    const a = isBook ? r.read_author || r.person : null;
    if (a) s.authors.push({ a, book: true });
    s.notes.set(r.note_id, { at: r.created_at, pages: r.medium === "book-page" ? r.images : 0 });
    by.set(r.key, s);
  }
  return [...by.values()].map((s) => {
    // The book Hopper read wins; otherwise the shortest title (the one without a subtitle).
    const title = (s.titles.find((x: any) => x.book) ?? s.titles.slice().sort((x: any, y: any) => x.t.length - y.t.length)[0]).t;
    const author = s.authors[0]?.a ?? null;
    const notes = [...s.notes.entries()].sort((x: any, y: any) => +new Date(y[1].at) - +new Date(x[1].at));
    return { key: s.key, title, author, book: s.book, note_ids: notes.map(([id]) => id), notes: notes.length,
      pages: notes.reduce((n: number, [, v]: any) => n + v.pages, 0), newest: notes[0][1].at };
  }).sort((x, y) => +new Date(y.newest) - +new Date(x.newest));
}

// Folds a name for duplicate checks: case, accents, spaces, hyphens and underscores don't count.
// Project inks and icons (8 Dec 2026, "A · Overprint"): 16 Risograph inks and a Phosphor duotone icon per project.
// Hopper picks both when a project is made, with Claude Haiku from the project's name and description only (never its
// notes); Keith can change them with "style_project". The app holds the icons (app/icons/ph) and the ink colours.
const INKS = ["blue", "orange", "green", "teal", "federal-blue", "burgundy", "purple", "bright-red", "sunflower", "flat-gold",
  "hunter-green", "brick", "aqua", "fluorescent-pink", "medium-blue", "marine-red"];
// The model chooses from these: wide enough for most projects, short enough to keep a pick well under a penny.
const PICK_ICONS = ("acorn airplane anchor archive atom baby backpack barbell basketball bed beer-stein bell bicycle binoculars bird boat "
  + "bone book book-open bookmark books bowl-food brain bridge briefcase broadcast bug buildings cake calculator calendar camera "
  + "campfire car castle-turret cat chalkboard-teacher chat-circle chef-hat church city clipboard-text cloud code coffee coins "
  + "compass cookie cpu crown cube detective diamond dice-five dna dog door drop ear egg envelope eye factory feather film-strip "
  + "fire fish flag flask flower flower-lotus football game-controller gear ghost gift globe-hemisphere-west graduation-cap "
  + "guitar hammer hand-heart handshake headphones heart hourglass house identification-card island key lamp leaf lightbulb "
  + "lighthouse lightning magic-wand magnifying-glass map-pin map-trifold martini mask-happy medal megaphone microphone "
  + "moon-stars mountains music-notes newspaper notebook package paint-brush palette paw-print pen-nib pencil-simple-line "
  + "person-simple-hike piano-keys pizza plant planet potted-plant printer puzzle-piece question rocket ruler sailboat scales "
  + "scissors scroll shield shopping-bag skull snowflake sparkle spiral stack stamp star storefront student sun sunglasses "
  + "sword target tent test-tube tooth tray tree tree-evergreen trophy truck umbrella users-three van wall waves wine wrench yarn").split(" ");
const ICON_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const hashOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
// A fallback when the model can't be reached: steady for a given name, so a project never changes look on its own.
const styleFromName = (name: string) => ({ ink: INKS[hashOf(name) % INKS.length], icon: "stack" });
async function pickStyle(name: string, description: string | null, taken: string[] = []): Promise<{ ink: string; icon: string; by: string }> {
  const key = Deno.env.get("HOPPER_API");
  const fallback = { ...styleFromName(name), by: "name" };
  if (!key) return fallback;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-haiku-5-5", max_tokens: 200,
        system: "You choose a Risograph ink and an icon for a project in a personal notebook app with a print-shop look. "
          + "Pick the icon that best stands for what the project is about, and an ink whose feeling suits it. "
          + "Prefer inks other projects don't already use.",
        tools: [{ name: "set_style", description: "Set the project's ink and icon.", input_schema: { type: "object", required: ["ink", "icon"],
          properties: { ink: { type: "string", enum: INKS }, icon: { type: "string", enum: PICK_ICONS } } } }],
        tool_choice: { type: "tool", name: "set_style" },
        messages: [{ role: "user", content: `<project>\nName: ${name}\nDescription: ${description ?? ""}\n</project>\n`
          + `<inks_in_use>${taken.join(", ") || "none"}</inks_in_use>` }],
      }),
    });
    if (!res.ok) return fallback;
    const out = (await res.json()).content?.find((c: any) => c.type === "tool_use")?.input ?? {};
    const ink = INKS.includes(out.ink) ? out.ink : fallback.ink;
    const icon = PICK_ICONS.includes(out.icon) ? out.icon : fallback.icon;
    return { ink, icon, by: "hopper" };
  } catch { return fallback; }
}
// ---------- Studies (HOP-73, 1 Jan 2027; Keith chose a kind of project) ----------
const IS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINDINGS_PER_CALL = 12;
// What each of a study's references holds, from the reads already made. Through notes_for_ai: a locked or binned note
// never comes back, so it never reaches the model and its finding never shows.
async function studyRefs(projectId: string) {
  const rows = await sql`
    select n.id, n.title, n.body, n.summary, n.format, n.why_saved, np.looking_for, np.finding, np.shown, np.finding_by, np.finding_key,
      (select json_agg(ns.section_id) from hopper.note_sections ns join hopper.sections s on s.id = ns.section_id
        where ns.note_id = n.id and s.project_id = np.project_id) as sections,
      (select l.url from hopper.note_links l where l.note_id = n.id order by (l.layout_read is null), l.url limit 1) as url,
      (select json_agg(l.layout_read order by l.url) from hopper.note_links l where l.note_id = n.id and l.layout_read is not null) as pages,
      (select l.page_text from hopper.note_links l where l.note_id = n.id and l.page_text is not null order by l.url limit 1) as page_text,
      (select json_agg(l.type_scale->'at_1440'->'copy' order by l.url) from hopper.note_links l where l.note_id = n.id and jsonb_typeof(l.type_scale->'at_1440'->'copy') = 'object') as copies,
      (select json_agg(json_build_object('path', y.storage_path, 'shows', y.caption) order by y.state, y.storage_path) from (select a.storage_path, a.caption, a.image_role = 'state' as state from hopper.attachments a
        where a.note_id = n.id and a.image_role in ('first-screen-1440', 'state') and a.storage_path is not null order by 3, 1 limit 5) y) as shots,
      (select json_agg(x.r order by x.id) from (select a.id, case when jsonb_typeof(a.design_read) = 'object' then a.design_read else '{}'::jsonb end || jsonb_build_object('caption', a.caption) as r from hopper.attachments a
        where a.note_id = n.id and (jsonb_typeof(a.design_read) = 'object' or a.image_role = 'state') and a.image_role is distinct from 'inline' order by (a.image_role = 'state') desc nulls last, a.id limit 8) x) as images
    from hopper.note_projects np join hopper.notes_for_ai n on n.id = np.note_id
    where np.project_id = ${projectId}::uuid and np.confirmed and not n.archived order by n.created_at, n.id`;
  const looks = lookingLines(rows.map((r: any) => r.looking_for ?? r.why_saved));
  return await Promise.all(rows.map(async (r: any, i: number) => {
    const evidence = looks[i] ? evidenceText({ title: r.title, pages: r.pages, images: r.images, body: r.body, page_text: r.page_text, copies: r.copies }) : null;
    // 3: the instruction's version, so a better one redrafts what the last one wrote.
    const key = evidence ? (await sha256(`3|${r.looking_for ?? r.why_saved}|${(r.shots ?? []).map((x: any) => x.path).join()}|${evidence}`)).slice(0, 24) : null;
    // A finding Keith wrote, or had Claude write, stands. Hopper's own draft is made again when what it was read from changes.
    return { ...r, look: looks[i], evidence, key, due: !!key && !["claude", "keith"].includes(r.finding_by) && r.finding_key !== key };
  }));
}
async function studyOf(projectId: string) {
  if (!IS_UUID.test(projectId)) return null;
  const [p] = await sql`select id, name, brief, description, ink, icon from hopper.projects where id = ${projectId}::uuid and kind = 'study'`;
  return p ?? null;
}
// HOP-75: a study's saved comparisons, oldest first, as Claude marked them.
async function comparisonsOf(projectId: string): Promise<(Comparison & { id: string; at: string })[]> {
  const rows = await sql`select c.id, c.lens, c.baseline_note, c.updated_at,
      (select coalesce(json_agg(json_build_object('pattern', p.pattern, 'marks',
          (select coalesce(json_agg(json_build_object('id', m.note_id, 'mark', m.mark, 'seen', m.seen) order by n.created_at, n.id), '[]'::json)
             from hopper.study_marks m join hopper.notes_for_ai n on n.id = m.note_id where m.pattern_id = p.id)) order by p.position), '[]'::json)
         from hopper.study_patterns p where p.comparison_id = c.id) as patterns
    from hopper.study_comparisons c where c.project_id = ${projectId}::uuid order by c.created_at, c.id`;
  return rows.map((r: any) => ({ id: r.id, lens: r.lens, baseline: r.baseline_note, patterns: r.patterns, at: r.updated_at }));
}
async function saveComparison(b: any): Promise<{ error: string; status: number } | Record<string, unknown>> {
  const p = await studyOf(String(b.project_id ?? ""));
  if (!p) return { error: "No such study.", status: 404 };
  const refs = await studyRefs(p.id);
  const c = readComparison(b, refs.map((r: any) => ({ id: r.id, title: r.title ?? "Untitled" })));
  if ("error" in c) return { error: `${c.error} Nothing was saved.`, status: 400 };
  await sql.begin(async (tx: any) => {
    await tx`select id from hopper.projects where id = ${p.id} for update`; // two saves of one lens take turns
    const [was] = await tx`select id from hopper.study_comparisons where project_id = ${p.id} and lower(lens) = lower(${c.lens})`;
    const [{ id }] = was
      ? await tx`update hopper.study_comparisons set lens = ${c.lens}, baseline_note = ${c.baseline}::uuid, updated_at = now() where id = ${was.id} returning id`
      : await tx`insert into hopper.study_comparisons (project_id, lens, baseline_note) values (${p.id}, ${c.lens}, ${c.baseline}::uuid) returning id`;
    await tx`delete from hopper.study_patterns where comparison_id = ${id}`;
    for (const [i, x] of c.patterns.entries()) {
      const [row] = await tx`insert into hopper.study_patterns (comparison_id, position, pattern) values (${id}, ${i + 1}, ${x.pattern}) returning id`;
      // Through notes_for_ai again: a note locked since it was read keeps no mark.
      for (const m of x.marks) await tx`insert into hopper.study_marks (pattern_id, note_id, mark, seen)
        select ${row.id}::uuid, n.id, ${m.mark}, ${m.seen} from hopper.notes_for_ai n where n.id = ${m.id}::uuid`;
    }
  });
  return (await studyView(p.id))!;
}
async function studyView(projectId: string, known?: any[]) {
  const p = await studyOf(projectId);
  if (!p) return null;
  const [refs, comparisons, questions, made] = await Promise.all([known ?? studyRefs(p.id), comparisonsOf(p.id),
    sql`select id, name from hopper.sections where project_id = ${p.id} order by position nulls last, created_at, name`,
    sql`select x.title, x.kind, x.url, x.about, x.created_at,
          (select count(*)::int from hopper.artifact_notes an join hopper.notes_for_ai n on n.id = an.note_id where an.artifact_id = x.id) as notes
        from hopper.artifacts x where x.project_id = ${p.id} order by x.created_at desc limit 40`]);
  const pics = refs.length ? await sql`select c.id, c.image_path, c.link_thumb, a.width, a.height from hopper.note_cards c
    left join lateral (select width, height from hopper.attachments where note_id = c.id and storage_path = c.image_path limit 1) a on true
    where c.id = any(${sql.array(refs.map((r: any) => r.id))}::uuid[])` : [];
  // The picture's own size, so the app can hold its place in the right shape before it loads.
  const size = new Map(pics.map((r: any) => [r.id, r]));
  const urls = await gridSigned(pics.map((r: any) => r.image_path)), pic = new Map(pics.map((r: any) => [r.id, (r.image_path ? urls[r.image_path] : r.link_thumb) ?? null]));
  return {
    study: { id: p.id, name: p.name, brief: p.brief ?? p.description ?? "", ink: p.ink, icon: p.icon },
    questions: questions.map((q: any) => ({ id: q.id, name: q.name })),
    comparisons: comparisons.map((c) => ({ id: c.id, at: c.at, ...countComparison(c, refs.map((r: any) => r.id)) })).filter((c) => c.patterns.length),
    references: refs.map((r: any) => ({ id: r.id, title: displayTitle(r.title, r.body, r.summary, r.format) ?? r.title ?? "Untitled", url: r.url ?? null, image: pic.get(r.id) ?? null, image_w: size.get(r.id)?.width ?? null, image_h: size.get(r.id)?.height ?? null,
      looking_for: r.look, finding: r.finding, shown: r.shown, by: r.finding_by, questions: r.sections ?? [], due: r.due })),
    made: made.map((x: any) => ({ title: x.title, kind: x.kind, url: x.url, about: x.about, at: x.created_at, notes: x.notes })),
  };
}
// Drafts the findings still missing or out of date, up to twelve a call, from text Hopper already holds.
async function draftFindings(projectId: string) {
  const p = await studyOf(projectId);
  if (!p) return null;
  const refs = await studyRefs(p.id), apiKey = Deno.env.get("HOPPER_API");
  const names = new Map((await sql`select id, name from hopper.sections where project_id = ${p.id}`).map((s: any) => [s.id, s.name as string]));
  let failed = 0;
  const due = refs.filter((r: any) => r.due);
  const shotUrls = await signed(due.slice(0, FINDINGS_PER_CALL).flatMap((r: any) => (r.shots ?? []).map((x: any) => x.path)));
  await Promise.all(due.slice(0, FINDINGS_PER_CALL).map(async (r: any) => {
    try {
      if (!apiKey) throw new Error("no key");
      const res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(45000),
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(findingRequest(r.look, (r.sections ?? []).map((id: string) => names.get(id)).filter(Boolean) as string[], r.evidence,
          (r.shots ?? []).filter((x: any) => shotUrls[x.path]).map((x: any) => ({ url: shotUrls[x.path], shows: x.shows ?? "a screen of the page" })))) });
      const f = res.ok ? readFinding(await res.json()) : null;
      if (!f) throw new Error(`finding ${res.status}`);
      // Not over one Keith wrote or had Claude write, or on a note locked, while this was being read.
      const [u] = await sql`update hopper.note_projects np set finding = ${f.finding}, shown = ${f.shown}, finding_by = 'hopper', finding_key = ${r.key}
                 where np.note_id = ${r.id} and np.project_id = ${p.id} and coalesce(np.finding_by, 'hopper') = 'hopper'
                   and exists (select 1 from hopper.notes_for_ai n where n.id = np.note_id) returning np.note_id`;
      if (u) Object.assign(r, { finding: f.finding, shown: f.shown, finding_by: "hopper", due: false });
    } catch (e) { failed++; console.error("finding", String(e).slice(0, 120)); }
  }));
  return { ...(await studyView(p.id, refs))!, left: Math.max(0, due.length - FINDINGS_PER_CALL), failed };
}
// Everything is checked before anything is written, so a mistake in one reference changes nothing.
async function updateStudy(b: any): Promise<{ error: string; status: number } | Record<string, unknown>> {
  const no = (error: string, status = 400) => ({ error, status });
  const has = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o ?? {}, k) && o[k] !== undefined;
  if (!IS_UUID.test(String(b.project_id ?? ""))) return no("No such project.", 404);
  const [p] = await sql`select id, name, kind, brief, description from hopper.projects where id = ${b.project_id}::uuid`;
  if (!p) return no("No such project.", 404);
  if (has(b, "kind") && !["project", "study"].includes(b.kind)) return no("kind is project or study.");
  const kind = b.kind ?? p.kind;
  if (kind !== "study" && (has(b, "brief") || has(b, "questions") || has(b, "references"))) return no(`${p.name} is a plain project. Turn it into a study first.`);
  const brief = has(b, "brief") ? String(b.brief ?? "").trim() : p.brief ?? p.description ?? "";
  if (brief.length > BRIEF_MAX) return no(`Keep the brief to ${BRIEF_MAX} characters.`);
  const own = await sql`select id, name from hopper.sections where project_id = ${p.id}`;
  if (kind === "project" && own.some((s: any) => s.name.length > sectionMax("project"))) return no(`Some questions are longer than a plain project's section names can be (${sectionMax("project")} characters). Shorten those first.`);
  const refs: any[] = Array.isArray(b.references) ? b.references : [];
  if (refs.length > 60) return no("Give at most 60 references at a time.");
  const qs = readQuestions([...(Array.isArray(b.questions) ? b.questions : []), ...refs.map((r) => r?.question)]);
  if ("error" in qs) return no(qs.error);
  const fresh = qs.questions.filter((q) => !own.some((s: any) => fold(s.name) === fold(q)));
  if (own.length + fresh.length > 40) return no("That would make too many questions for one study.");
  for (const r of refs) {
    if (!IS_UUID.test(String(r?.id ?? ""))) return no("Each reference needs a note's id.");
    if (r.looking_for != null && String(r.looking_for).length > LOOKING_MAX) return no(`Keep looking_for to ${LOOKING_MAX} characters.`);
    if (r.finding != null && (!String(r.finding).trim() || String(r.finding).length > FINDING_MAX)) return no(`A finding is 1 to ${FINDING_MAX} characters.`);
    if ((r.finding != null) !== (typeof r.shown === "boolean")) return no("Give finding and shown together.");
  }
  const ids = [...new Set(refs.map((r) => String(r.id).toLowerCase()))];
  const live = ids.length ? new Set((await sql`select id from hopper.notes_for_ai where id = any(${sql.array(ids)}::uuid[])`).map((n: any) => n.id)) : new Set();
  const gone = ids.filter((id) => !live.has(id));
  if (gone.length) return no(`No such note, or it is locked or in the Bin: ${gone.slice(0, 5).join(", ")}. Nothing was changed.`, 404);
  // What Keith wrote himself (HOP-123) is his to change, in the app.
  const claimed = refs.filter((r) => r.finding != null).map((r) => String(r.id).toLowerCase());
  const his = claimed.length ? await sql`select np.note_id, n.title from hopper.note_projects np join hopper.notes_for_ai n on n.id = np.note_id
                                         where np.project_id = ${p.id} and np.finding_by = 'keith' and np.note_id = any(${sql.array(claimed)}::uuid[])` : [];
  if (his.length) return no(`Keith wrote the finding himself on ${his.slice(0, 5).map((n: any) => n.title ?? n.note_id).join(", ")}, so only he can change it, in the app. Nothing was changed.`, 409);
  await sql.begin(async (tx: any) => {
    if (kind !== p.kind || has(b, "brief")) {
      await tx`update hopper.projects set kind = ${kind}, brief = ${kind === "study" ? brief : p.brief}, auto_file = ${kind === p.kind ? tx`auto_file` : tx`${kind !== "study"}::boolean`},
               description = ${kind === "study" && brief ? shorten(brief, 200) : p.description} where id = ${p.id}`;
    }
    const at = new Map<string, string>(own.map((s: any) => [fold(s.name), s.id]));
    for (const q of fresh) {
      const [s] = await tx`insert into hopper.sections (project_id, name, position)
                           values (${p.id}, ${q}, (select coalesce(max(position), 0) + 1 from hopper.sections where project_id = ${p.id})) returning id`;
      at.set(fold(q), s.id);
    }
    for (const r of refs) {
      const [was] = await tx`select confirmed from hopper.note_projects where note_id = ${r.id}::uuid and project_id = ${p.id}`;
      await tx`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by) values (${r.id}::uuid, ${p.id}, 'high', true, 'assistant')
               on conflict (note_id, project_id) do update set confirmed = true, confidence = 'high'`;
      if (!was?.confirmed) {
        await tx`delete from hopper.tag_rejections where note_id = ${r.id}::uuid and project_id = ${p.id}`;
        await tx`insert into hopper.corrections (note_id, facet, action, old_value, new_value) values (${r.id}::uuid, 'project', 'add', null, ${p.name})`;
      }
      if (r.question) {
        // One question a reference: naming another moves it.
        const sid = at.get(fold(r.question))!;
        await tx`delete from hopper.note_sections ns using hopper.sections s where s.id = ns.section_id and s.project_id = ${p.id} and ns.note_id = ${r.id}::uuid and ns.section_id <> ${sid}::uuid`;
        await tx`insert into hopper.note_sections (note_id, section_id, confidence, confirmed, added_by) values (${r.id}::uuid, ${sid}::uuid, 'high', true, 'keith')
                 on conflict (note_id, section_id) do update set confirmed = true, confidence = 'high'`;
      }
      // A new looking-for line asks a new question of the page, so the old finding goes with the old line, unless Keith wrote it.
      if (r.looking_for != null) {
        await tx`update hopper.note_projects set looking_for = ${String(r.looking_for).replace(/\s+/g, " ").trim() || null}::text where note_id = ${r.id}::uuid and project_id = ${p.id}`;
        await tx`update hopper.note_projects set finding = null, shown = null, finding_by = null, finding_key = null
                 where note_id = ${r.id}::uuid and project_id = ${p.id} and finding_by is distinct from 'keith'`;
      }
      if (r.finding != null) await tx`update hopper.note_projects set finding = ${String(r.finding).replace(/\s+/g, " ").trim()}, shown = ${r.shown}, finding_by = 'claude', finding_key = null
                                      where note_id = ${r.id}::uuid and project_id = ${p.id} and finding_by is distinct from 'keith'`;
    }
  });
  return kind === "study" ? (await studyView(p.id))! : { ok: true, kind };
}

// Keith's own finding on a reference, from the app (HOP-123): nothing but another edit of his replaces it. No finding hands
// the reference back to Hopper, which drafts one again.
async function setFinding(b: any): Promise<{ error: string; status: number } | Record<string, unknown>> {
  if (!IS_UUID.test(String(b.project_id ?? "")) || !IS_UUID.test(String(b.id ?? ""))) return { error: "No such reference.", status: 404 };
  const finding = b.finding == null ? null : String(b.finding).replace(/\s+/g, " ").trim();
  if (finding !== null && (!finding || finding.length > FINDING_MAX)) return { error: `A finding is 1 to ${FINDING_MAX} characters.`, status: 400 };
  if (finding !== null && typeof b.shown !== "boolean") return { error: "Say whether the page shows it.", status: 400 };
  const [r] = await sql`update hopper.note_projects np set finding = ${finding}::text, shown = ${finding === null ? null : b.shown}::boolean,
                               finding_by = ${finding === null ? null : "keith"}::text, finding_key = null
                        where np.note_id = ${b.id}::uuid and np.project_id = ${b.project_id}::uuid and np.confirmed
                          and exists (select 1 from hopper.projects p where p.id = np.project_id and p.kind = 'study')
                          and exists (select 1 from hopper.notes_for_ai n where n.id = np.note_id) returning np.finding, np.shown, np.finding_by as by`;
  return r ? { ...r } : { error: "That note isn't in this study any more, or it is locked.", status: 404 };
}

const fold = (s: unknown) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\s_-]+/g, " ").trim();

async function embed(text: string) {
  const v = await session.run(text, { mean_pool: true, normalize: true });
  return `[${Array.from(v as number[]).join(",")}]`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const user = await owner(req);
    if (!user) return json({ error: "not signed in as the owner" }, 401);
    const b = await req.json().catch(() => ({}));

    switch (b.action) {
      // Through the hopper (8 Dec 2026): each background step's done and waiting counts, for the boards home's bar.
      case "status":
        return json(await hopperStatus());
      case "projects": {
        // Pinned projects first, in the order they were pinned (HOP-13); then by most recent note.
        const rows = await sql`
          select p.id, p.name, count(n.id) filter (where np.confirmed)::int as notes, count(n.id) filter (where not np.confirmed and not n.is_locked)::int as suggested,
                 max(n.created_at) filter (where np.confirmed) as last_activity, p.pinned_at is not null as pinned, p.ink, p.icon, p.kind,
                 count(n.id) filter (where np.confirmed and np.shown = false and not n.is_locked)::int as open
          from hopper.projects p left join hopper.note_projects np on np.project_id = p.id
          left join hopper.notes n on n.id = np.note_id and not n.archived and n.deleted_at is null
          group by p.id, p.name, p.pinned_at, p.ink, p.icon, p.kind order by p.pinned_at nulls last, max(n.created_at) filter (where np.confirmed) desc nulls last`;
        // Boards home (7 Dec 2026, Keith picked "A · Boards home"): each project is a board whose cover is its newest
        // three pictures, with recent note titles in the spare places of a project with few pictures. All notes is the
        // first board. Locked, archived and binned notes never reach a cover.
        const live = await sql`
          with live as (
            select np.project_id, n.id, n.title, n.image_path, n.link_thumb, n.created_at, n.format
            from hopper.note_projects np join hopper.note_cards n on n.id = np.note_id
            where np.confirmed and not n.is_locked and not n.archived and n.deleted_at is null),
          ranked as (select *, row_number() over (partition by project_id, (image_path is not null or link_thumb is not null)
                                                  order by created_at desc) as rn from live)
          select * from ranked where rn <= 6 order by created_at desc`;
        const allPics = await sql`select image_path, link_thumb from hopper.note_cards
          where not is_locked and not archived and deleted_at is null and (image_path is not null or link_thumb is not null)
          order by created_at desc limit 3`;
        const [{ total }] = await sql`select count(*)::int as total from hopper.notes where not archived and deleted_at is null`;
        const meta = await sql`
          select p.id, p.description, count(distinct nt.topic_id) filter (where t.name <> 'Unsorted')::int as topics,
                 (select count(*)::int from hopper.sections s where s.project_id = p.id) as sections
          from hopper.projects p left join hopper.note_projects np on np.project_id = p.id and np.confirmed
          left join hopper.note_topics nt on nt.note_id = np.note_id left join hopper.topics t on t.id = nt.topic_id
          group by p.id, p.description`;
        // The Books board's tile: how many books, and the covers of the three most recently mentioned.
        const bookTile = await sql`
          with b as (select w.id, w.cover_id, max(n.created_at) as at from hopper.works w
                     join hopper.note_works nw on nw.work_id = w.id join hopper.notes n on n.id = nw.note_id and n.deleted_at is null
                     where w.kind = 'book' and not w.not_book group by w.id)
          select count(*)::int as n, coalesce((select array_agg(cover_id) from (select cover_id from b where cover_id is not null
                 order by at desc limit 3) c), '{}') as covers from b`;
        // Smart boards: Hopper's own groupings by what a note is, with the same kind of cover.
        const pairs = await boardNotes();
        const smart = BOARDS.map((bd) => ({ bd, mine: pairs.filter((r: any) => r.board === bd.key) }))
          .filter((x) => x.mine.length >= MIN_BOARD);
        const smartPics = smart.flatMap((x) => x.mine.filter((r: any) => r.image_path || r.link_thumb).slice(0, 3));
        const urls = await gridSigned([...live, ...allPics, ...smartPics].map((r: any) => r.image_path));
        const pic = (r: any) => (r.image_path ? urls[r.image_path] : r.link_thumb) ?? null;
        const metaOf = new Map(meta.map((m: any) => [m.id, m]));
        const cover = (id: string) => {
          const mine = live.filter((r: any) => r.project_id === id);
          const pics = mine.map(pic).filter(Boolean).slice(0, 3).map((image: string) => ({ image }));
          const titles = mine.filter((r: any) => !r.image_path && !r.link_thumb && !badTitle(r.title))
            .map((r: any) => ({ title: shorten(r.title, 60) }));
          return [...pics, ...titles].slice(0, 3);
        };
        return json({
          // A project with sections counts its sections as its topics.
          projects: rows.map((r: any) => {
            const m: any = metaOf.get(r.id);
            return { ...r, description: m?.description ?? null, topics: (m?.sections || m?.topics) ?? 0, sections: m?.sections ?? 0, cover: cover(r.id) };
          }),
          all: { notes: total, cover: allPics.map(pic).filter(Boolean).map((image: string) => ({ image })) },
          boards: smart.map(({ bd, mine }) => ({ key: bd.key, name: bd.name, notes: mine.length,
            cover: mine.filter((r: any) => r.image_path || r.link_thumb).slice(0, 3).map(pic).filter(Boolean).map((image: string) => ({ image })) })),
                 books: bookTile[0]?.n ? { count: bookTile[0].n, cover: bookTile[0].covers.map((id: number) => ({ image: OL_COVER(id) })) } : null,
          look_back: await lookBackTile().catch(() => null),
        });
      }
      case "create_project": {
        // HOP-84: a new project from the app, then the existing notes closest to it by meaning, for Keith to pick
        // from. Suggestions read through notes_for_ai, so locked and binned notes never appear.
        const name = String(b.name ?? "").replace(/\s+/g, " ").trim();
        const description = String(b.description ?? "").replace(/\s+/g, " ").trim();
        if (!name || name.length > 40) return json({ error: "Give the project a name of up to 40 characters." }, 400);
        if (!description || description.length > 200) return json({ error: "Add a one-line description (up to 200 characters): Hopper files notes by it." }, 400);
        const all = await sql`select name from hopper.projects`;
        const clash = all.find((x: any) => fold(x.name) === fold(name));
        if (clash) return json({ error: `There's already a project called ${clash.name}.` }, 409);
        const taken = (await sql`select ink from hopper.projects where ink is not null`).map((r: any) => r.ink);
        const [[p], style] = await Promise.all([
          sql`insert into hopper.projects (name, description) values (${name}, ${description}) returning id, name, description`,
          pickStyle(name, description, taken)]);
        await sql`update hopper.projects set ink = ${style.ink}, icon = ${style.icon} where id = ${p.id}`;
        Object.assign(p, { ink: style.ink, icon: style.icon });
        // 9 Dec 2026 (Keith: "Hopper is visual, I can't judge these from titles"): the closest notes become the new
        // project's suggestions, shown as picture cards on its Suggested list, which a new project opens on. Two ways in:
        // close in meaning to the name and description (as before, not far behind the closest), and pictures that look
        // like the name (CLIP, the same look match as search). Locked, binned and archived notes never appear.
        const [vec, lv] = await Promise.all([embed(`${name}. ${description}`), lookVec(name)]);
        const rows = await sql`
          select n.id, n.title, n.summary, n.format, left(n.body, 300) as head,
            1 - (e.embedding <=> ${vec}::extensions.vector) as score
          from hopper.note_embeddings e join hopper.notes_for_ai n on n.id = e.note_id
          where not n.archived
          order by e.embedding <=> ${vec}::extensions.vector limit ${NEW_PROJECT_SUGGESTIONS}`;
        const close = rows.filter((r: any) => r.score >= 0.8);
        const top = close[0]?.score ?? 0;
        const byMeaning = close.filter((r: any) => r.score >= top - 0.1);
        const byLook = lv ? await sql`
          select v.note_id as id, max(-(v.embedding <#> ${lv}::extensions.vector)) as look
          from hopper.look_vectors v join hopper.notes_for_ai n on n.id = v.note_id
          where not n.archived and -(v.embedding <#> ${lv}::extensions.vector) >= ${LOOK_FLOOR}
          group by v.note_id order by look desc limit ${NEW_PROJECT_SUGGESTIONS}` : [];
        const picked = new Map<string, string>();
        for (const r of byMeaning) picked.set(r.id, r.score >= 0.85 ? "high" : "medium");
        for (const r of byLook) if (!picked.has(r.id)) picked.set(r.id, r.look >= LOOK_FLOOR + 0.03 ? "high" : "medium");
        const ids = [...picked.keys()].slice(0, NEW_PROJECT_SUGGESTIONS);
        for (const id of ids) {
          await sql`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by)
                    values (${id}, ${p.id}, ${picked.get(id)}, false, 'rule') on conflict do nothing`;
        }
        const suggestions = byMeaning.filter((r: any) => ids.includes(r.id)).map((r: any) => ({
          id: r.id, title: displayTitle(r.title, r.head, r.summary, r.format) ?? r.title ?? "Untitled", summary: r.summary ?? null,
        }));
        return json({ project: p, suggestions, suggested: ids.length });
      }
      case "create_study": {
        const name = String(b.name ?? "").replace(/\s+/g, " ").trim(), brief = String(b.brief ?? "").trim();
        if (!name || name.length > 40) return json({ error: "Give the study a name of up to 40 characters." }, 400);
        if (!brief || brief.length > BRIEF_MAX) return json({ error: `Write a brief of up to ${BRIEF_MAX} characters: what the study is for.` }, 400);
        const qs = readQuestions(b.questions);
        if ("error" in qs) return json({ error: qs.error }, 400);
        const all = await sql`select name, ink from hopper.projects`;
        const clash = all.find((x: any) => fold(x.name) === fold(name));
        if (clash) return json({ error: `There's already a project or study called ${clash.name}.` }, 409);
        const line = shorten(brief, 200), style = await pickStyle(name, line, all.map((r: any) => r.ink).filter(Boolean));
        // auto_file off: Hopper never suggests notes for a study, whose references are chosen one by one.
        const p = await sql.begin(async (tx: any) => {
          const [p] = await tx`insert into hopper.projects (name, description, kind, brief, auto_file, ink, icon)
                               values (${name}, ${line}, 'study', ${brief}, false, ${style.ink}, ${style.icon}) returning id, name, kind, brief, ink, icon`;
          for (const [i, q] of qs.questions.entries()) await tx`insert into hopper.sections (project_id, name, position) values (${p.id}, ${q}, ${i + 1})`;
          return p;
        });
        return json({ project: { ...p, questions: qs.questions } });
      }
      case "study": {
        const s = await studyView(String(b.project_id ?? ""));
        return s ? json(s) : json({ error: "No such study." }, 404);
      }
      case "study_findings": {
        const s = await draftFindings(String(b.project_id ?? ""));
        return s ? json(s) : json({ error: "No such study." }, 404);
      }
      case "set_finding": {
        const r = await setFinding(b);
        return "error" in r ? json({ error: r.error }, r.status as number) : json(r);
      }
      case "save_comparison": {
        const r = await saveComparison(b);
        return "error" in r ? json({ error: r.error }, r.status as number) : json(r);
      }
      case "delete_comparison": {
        if (!IS_UUID.test(String(b.id ?? "")) || !IS_UUID.test(String(b.project_id ?? ""))) return json({ error: "No such comparison." }, 404);
        const [d] = await sql`delete from hopper.study_comparisons where id = ${b.id}::uuid and project_id = ${b.project_id}::uuid returning id`;
        return d ? json({ ok: true }) : json({ error: "That comparison has already gone." }, 404);
      }
      case "update_study": {
        const r = await updateStudy(b);
        return "error" in r ? json({ error: r.error }, r.status as number) : json(r);
      }
      case "delete_project": {
        // Delete a project (7 Dec 2026). Its notes stay in Hopper, in All notes and any other project; its sections and
        // filing go with it. With bin_notes, notes in no other project move to the Bin (restorable for BIN_DAYS).
        // preview: true says what would happen and changes nothing.
        const [p] = await sql`select id, name from hopper.projects where id = ${b.project_id ?? null}::uuid`;
        if (!p) return json({ error: "not found" }, 404);
        const only = await sql`
          select n.id from hopper.notes n join hopper.note_projects np on np.note_id = n.id and np.project_id = ${p.id} and np.confirmed
          where n.deleted_at is null
            and not exists (select 1 from hopper.note_projects o where o.note_id = n.id and o.project_id <> ${p.id} and o.confirmed)`;
        const [{ notes }] = await sql`select count(*)::int as notes from hopper.note_projects np join hopper.notes n on n.id = np.note_id
                                      where np.project_id = ${p.id} and np.confirmed and n.deleted_at is null`;
        if (b.preview) return json({ name: p.name, notes, only_here: only.length });
        const ids = only.map((r: any) => r.id);
        await sql.begin(async (tx: any) => {
          if (b.bin_notes && ids.length) await tx`update hopper.notes set deleted_at = now() where id = any(${sql.array(ids)}::uuid[]) and deleted_at is null`;
          await tx`delete from hopper.projects where id = ${p.id}`;
          await tx`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                   values (null, 'project', 'delete_project', ${p.name}, ${b.bin_notes ? `binned ${ids.length}` : null}::text)`;
        });
        return json({ ok: true, binned: b.bin_notes ? ids.length : 0 });
      }
      case "style_project": {
        // { project_id, ink?, icon? } sets either; { project_id, auto: true } asks Hopper to choose both again.
        const [p] = await sql`select id, name, description, ink, icon from hopper.projects where id = ${b.project_id ?? null}::uuid`;
        if (!p) return json({ error: "No such project." }, 404);
        let ink = p.ink, icon = p.icon;
        if (b.auto) {
          const taken = (await sql`select ink from hopper.projects where ink is not null and id <> ${p.id}`).map((r: any) => r.ink);
          ({ ink, icon } = await pickStyle(p.name, p.description, taken));
        } else {
          if (b.ink !== undefined) { if (!INKS.includes(b.ink)) return json({ error: "Unknown ink." }, 400); ink = b.ink; }
          if (b.icon !== undefined) { if (!ICON_RE.test(String(b.icon)) || String(b.icon).length > 40) return json({ error: "Unknown icon." }, 400); icon = b.icon; }
        }
        const [q] = await sql`update hopper.projects set ink = ${ink}, icon = ${icon} where id = ${p.id} returning id, ink, icon`;
        return json({ project: q });
      }
      case "pin_project": {
        // Pin or unpin a project pill. Pinning again keeps the original place in the pinned order.
        const [p] = await sql`update hopper.projects set pinned_at = case when ${Boolean(b.pinned)}::boolean then coalesce(pinned_at, now()) else null end
                              where id = ${b.project_id}::uuid returning id, pinned_at is not null as pinned`;
        if (!p) return json({ error: "not found" }, 404);
        return json({ ok: true, pinned: p.pinned });
      }
      case "topics": {
        const own = await sql`select id, name from hopper.sections where project_id = ${b.project_id}::uuid
                              order by position nulls last, created_at, name`;
        if (own.length) {
          // A sectioned project's cards are its sections, in Keith's order, empty ones too (he has just made them).
          const counts = await sql`
            select ns.section_id, count(*)::int as notes from hopper.note_sections ns join hopper.notes n on n.id = ns.note_id
            join hopper.note_projects np on np.note_id = n.id and np.project_id = ${b.project_id}::uuid and np.confirmed
            where ns.section_id = any(${sql.array(own.map((s: any) => s.id))}::uuid[]) and n.deleted_at is null and not n.archived
            group by ns.section_id`;
          const pics = await sql`
            select section_id, image_path, link_thumb from (
              select ns.section_id, n.image_path, n.link_thumb, row_number() over (partition by ns.section_id order by n.created_at desc) as rn
              from hopper.note_sections ns join hopper.note_cards n on n.id = ns.note_id
              join hopper.note_projects np on np.note_id = n.id and np.project_id = ${b.project_id}::uuid and np.confirmed
              where ns.section_id = any(${sql.array(own.map((s: any) => s.id))}::uuid[])
                and not n.is_locked and not n.archived and n.deleted_at is null
                and (n.image_path is not null or n.link_thumb is not null)) x
            where rn <= 4`;
          const urls = await gridSigned(pics.map((r: any) => r.image_path));
          return json({ sections: true, topics: own.map((s: any) => ({
            name: s.name, section_id: s.id, notes: counts.find((c: any) => c.section_id === s.id)?.notes ?? 0,
            cover: pics.filter((r: any) => r.section_id === s.id).map((r: any) => (r.image_path ? urls[r.image_path] : r.link_thumb) ?? null).filter(Boolean),
          })) });
        }
        const rows = await sql`
          select t.name, count(*)::int as notes from hopper.note_topics nt
          join hopper.topics t on t.id = nt.topic_id
          join hopper.note_projects np on np.note_id = nt.note_id
          join hopper.notes n on n.id = nt.note_id and n.deleted_at is null
          where np.project_id = ${b.project_id} and np.confirmed and t.name <> 'Unsorted'
          group by t.name order by count(*) desc limit 12`;
        // Topic cards (boards home): each topic's newest four pictures in this project, unlocked and live notes only.
        const pics = await sql`
          select name, image_path, link_thumb from (
            select t.name, n.image_path, n.link_thumb, row_number() over (partition by t.name order by n.created_at desc) as rn
            from hopper.note_topics nt join hopper.topics t on t.id = nt.topic_id
            join hopper.note_projects np on np.note_id = nt.note_id
            join hopper.note_cards n on n.id = nt.note_id
            where np.project_id = ${b.project_id} and np.confirmed and not n.is_locked and not n.archived and n.deleted_at is null
              and (n.image_path is not null or n.link_thumb is not null)) x
          where rn <= 4`;
        const urls = await gridSigned(pics.map((r: any) => r.image_path));
        return json({ sections: false, topics: rows.map((t: any) => ({ ...t, cover: pics.filter((r: any) => r.name === t.name)
          .map((r: any) => (r.image_path ? urls[r.image_path] : r.link_thumb) ?? null).filter(Boolean) })) });
      }
      case "feed": {
        const limit = Math.min(Number(b.limit ?? 40), 80);
        const before = b.before ?? null;
        const project = b.project_id ?? null;
        const topic = b.topic ?? null;
        // A smart board (7 Dec 2026): only the notes Hopper put on it.
        const kind = BOARDS.some((x) => x.key === b.kind) ? String(b.kind) : null;
        const onKind = kind ? (await boardNotes(kind)).map((r: any) => r.note_id) : [];
        const archived = Boolean(b.archived);
        const pinned = b.pinned === undefined ? null : Boolean(b.pinned);
        // Stacked view (HOP-85): notes in a stack leave the feed, and each stack comes back with the page that holds
        // its newest note, for the app to place among the cards by date. The Pinned row is never stacked.
        const stacked = Boolean(b.stacked) && !b.unsorted && !archived && pinned !== true && !kind;
        const groups = stacked ? await stackGroups(project, topic) : [];
        const hide = [...new Set(groups.flatMap((g) => g.note_ids))];
        // Suggested projects (9 Dec 2026, Keith): a project's Suggested list holds the notes Hopper would have filed there
        // on its own (unconfirmed project rows), newest first, with how many wait and why each was suggested. Adding one
        // is the tag action's confirm; refusing is its remove, which also stops Hopper suggesting it again.
        if (b.suggested && project && !topic && !kind && !archived) {
          const rows = await sql`
            select n.*, np.confidence as s_confidence,
                   (select coalesce(nullif(r.title, ''), left(r.summary, 60)) from hopper.notes r where r.id = np.reason_note_id and not r.is_locked and r.deleted_at is null) as s_near
            from hopper.note_projects np join hopper.note_cards n on n.id = np.note_id
            where np.project_id = ${project}::uuid and not np.confirmed and not n.is_locked and not n.archived and n.deleted_at is null
              and (${before}::timestamptz is null or n.created_at < ${before}::timestamptz)
            order by n.created_at desc limit ${limit}`;
          const [{ total }] = await sql`select count(*)::int as total from hopper.note_projects np join hopper.notes n on n.id = np.note_id
            where np.project_id = ${project}::uuid and not np.confirmed and not n.is_locked and not n.archived and n.deleted_at is null`;
          const [p] = await sql`select id, name from hopper.projects where id = ${project}::uuid`;
          const by = new Map(rows.map((r: any) => [r.id, r]));
          const notes = (await cards(rows)).map((c: any) => ({ ...c,
            suggest_project: p ? { project_id: p.id, name: p.name, confidence: by.get(c.id)?.s_confidence ?? null, near: by.get(c.id)?.s_near ?? null } : null }));
          return json({ notes, suggested: total });
        }
        // Sorting into sections (7 Dec 2026): unsorted brings a sectioned project's inbox, the notes in none of its
        // sections, with how many there are and Hopper's guess at a section for each.
        const [sec] = project ? await sql`select exists (select 1 from hopper.sections s where s.project_id = ${project}::uuid) as yes` : [{ yes: false }];
        const unsorted = Boolean(b.unsorted) && sec.yes && !topic && !kind && !archived ? project : null;
        const rows = await sql`
          select n.* from hopper.note_cards n
          where n.archived = ${archived} and n.deleted_at is null
            and not (n.id = any(${sql.array(hide)}::uuid[]))
            and (${unsorted}::uuid is null or not exists (select 1 from hopper.note_sections ns join hopper.sections s on s.id = ns.section_id
                                                          where ns.note_id = n.id and s.project_id = ${unsorted}::uuid))
            and (${pinned}::boolean is null or n.pinned = ${pinned}::boolean)
            and (${before}::timestamptz is null or n.created_at < ${before}::timestamptz)
            and (${project}::uuid is null or exists (select 1 from hopper.note_projects np where np.note_id = n.id and np.project_id = ${project}::uuid and np.confirmed))
            and ${topicMatch(project, topic)}
            and (${kind}::text is null or n.id = any(${sql.array(onKind)}::uuid[]))
          order by n.created_at desc limit ${limit}`;
        if (unsorted) {
          const [{ total }] = await sql`select count(*)::int as total from hopper.notes n
            where not n.archived and n.deleted_at is null
              and exists (select 1 from hopper.note_projects np where np.note_id = n.id and np.project_id = ${unsorted}::uuid and np.confirmed)
              and not exists (select 1 from hopper.note_sections ns join hopper.sections s on s.id = ns.section_id
                              where ns.note_id = n.id and s.project_id = ${unsorted}::uuid)`;
          const guesses = await sectionGuesses(unsorted, rows.map((r: any) => r.id));
          const notes = (await cards(rows)).map((c: any) => ({ ...c, suggest: guesses.get(c.id) ?? null }));
          return json({ notes, unsorted: total });
        }
        if (!stacked) return json({ notes: await cards(rows) });
        // A full page ends at its oldest note; the last page takes every older stack too.
        const last = rows.length === limit ? +new Date(rows[rows.length - 1].created_at) : -Infinity;
        const stacks = groups.filter((g) => (!before || +new Date(g.newest) < +new Date(before)) && +new Date(g.newest) >= last)
          .map(({ note_ids, ...g }) => ({ ...g, note_id: note_ids.length === 1 ? note_ids[0] : null }));
        return json({ notes: await cards(rows), stacks });
      }
      case "create_section":
      case "rename_section": {
        const name = String(b.name ?? "").replace(/\s+/g, " ").trim();
        const [target] = b.action === "rename_section"
          ? await sql`select s.id, s.project_id, p.kind from hopper.sections s join hopper.projects p on p.id = s.project_id where s.id = ${b.section_id ?? null}::uuid`
          : await sql`select null::uuid as id, id as project_id, kind from hopper.projects where id = ${b.project_id ?? null}::uuid`;
        if (!target) return json({ error: "not found" }, 404);
        const max = sectionMax(target.kind), word = target.kind === "study" ? "question" : "section";
        if (!name || name.length > max) return json({ error: target.kind === "study" ? `Give the question in up to ${max} characters.` : `Give the section a name of up to ${max} characters.` }, 400);
        const [clash] = await sql`select name from hopper.sections where project_id = ${target.project_id} and lower(name) = lower(${name})
                                    and id is distinct from ${target.id}::uuid`;
        if (clash) return json({ error: `This ${target.kind} already has a ${word} called ${clash.name}.` }, 409);
        const [s] = target.id
          ? await sql`update hopper.sections set name = ${name} where id = ${target.id} returning id, name, project_id`
          : await sql`insert into hopper.sections (project_id, name, position)
                      values (${target.project_id}, ${name}, (select coalesce(max(position), 0) + 1 from hopper.sections where project_id = ${target.project_id}))
                      returning id, name, project_id`;
        return json({ ok: true, section: s });
      }
      case "delete_section": {
        // The section goes; its notes stay in the project (and in any other section).
        const [s] = await sql`delete from hopper.sections where id = ${b.section_id ?? null}::uuid returning id`;
        if (!s) return json({ error: "not found" }, 404);
        return json({ ok: true });
      }
      case "look_back": {
        // Look back (HOP-19): today's round, the notes still to answer in order, and how far Keith has got.
        const r = await lookBackRound();
        const left = await lookBackLeft(r);
        return json({ ...lookBackCounts(r, left), notes: await lookBackNotes(left) });
      }
      case "look_back_answer": {
        // Keep sends a note away for longer each time; Forget moves it to the Bin; undo puts back what either changed.
        const r = await lookBackRound();
        const id = String(b.id ?? "");
        const answer = String(b.answer ?? "");
        if (!r.note_ids.includes(id)) return json({ error: "That note isn't in today's look back." }, 404);
        if (!["keep", "forget", "undo"].includes(answer)) return json({ error: "answer is keep, forget or undo" }, 400);
        const prev = r.answers?.[id];
        if (answer === "undo") {
          if (prev) {
            if (prev.a === "forget") {
              const [back] = await sql`update hopper.notes set deleted_at = null where id = ${id} and deleted_at is not null returning id, is_locked`;
              if (back && !back.is_locked) { try { await embedAndFile(id, false); } catch (_) { /* search catches up on the next edit */ } }
            }
            await sql`update hopper.note_reviews set kept = ${prev.kept ?? 0}, due_at = ${prev.due_at ?? null}, last_answer = ${prev.last_answer ?? null},
                      answered_at = ${prev.answered_at ?? null} where note_id = ${id}`;
            await sql`update hopper.review_rounds set answers = answers - ${id}::text where day = ${r.day}`;
          }
        } else if (!prev) {
          const [nr] = await sql`select kept, due_at, last_answer, answered_at from hopper.note_reviews where note_id = ${id}`;
          const was = { a: answer, kept: nr?.kept ?? 0, due_at: nr?.due_at ?? null, last_answer: nr?.last_answer ?? null, answered_at: nr?.answered_at ?? null };
          if (answer === "keep") {
            const kept = was.kept + 1;
            const days = KEEP_DAYS[Math.min(kept, KEEP_DAYS.length) - 1];
            await sql`insert into hopper.note_reviews (note_id, kept, due_at, last_answer, answered_at, last_shown_at)
                      values (${id}, ${kept}, now() + make_interval(days => ${days}), 'keep', now(), now())
                      on conflict (note_id) do update set kept = excluded.kept, due_at = excluded.due_at, last_answer = 'keep', answered_at = now()`;
          } else {
            await sql`update hopper.notes set deleted_at = now() where id = ${id} and deleted_at is null`;
            await sql`delete from hopper.note_embeddings where note_id = ${id}`;
            await sql`insert into hopper.note_reviews (note_id, last_answer, answered_at, last_shown_at) values (${id}, 'forget', now(), now())
                      on conflict (note_id) do update set last_answer = 'forget', answered_at = now()`;
          }
          await sql`update hopper.review_rounds set answers = answers || jsonb_build_object(${id}::text, ${sql.json(was)}::jsonb) where day = ${r.day}`;
        }
        const now = await lookBackRound();
        return json({ ok: true, ...lookBackCounts(now, await lookBackLeft(now)) });
      }
      case "stack": {
        // One stack's notes, newest first (HOP-85).
        const g = (await stackGroups(null, null)).find((x) => x.key === String(b.key ?? ""));
        if (!g) return json({ error: "That stack has no notes now." }, 404);
        const rows = await sql`select n.* from hopper.note_cards n where n.id = any(${sql.array(g.note_ids)}::uuid[]) order by n.created_at desc`;
        const { note_ids, ...stack } = g;
        return json({ stack, notes: await cards(rows) });
      }
      case "bin": {
        // Most recently binned first, in pages ({ offset, limit }). Includes locked notes (title and lock only).
        // Paged by offset, not by date: a bulk clear-out bins many notes with the same deleted_at.
        const limit = Math.min(Number(b.limit ?? 60), 100);
        const offset = Math.max(Number(b.offset ?? 0), 0);
        const rows = await sql`select n.* from hopper.note_cards n where n.deleted_at is not null
                               order by n.deleted_at desc, n.id limit ${limit} offset ${offset}`;
        const [{ total }] = await sql`select count(*)::int as total from hopper.notes where deleted_at is not null`;
        return json({ notes: await cards(rows), bin_days: BIN_DAYS, total });
      }
      case "search": {
        // Narrowing a search step by step (HOP-92, 16 Dec 2026, Keith picked "Tap to narrow"): chips hold the steps
        // (words, times, kinds, colours, projects, words to leave out) and q is what's still being typed.
        const q = String(b.q ?? "").trim();
        const chips = await parseChipsAsync(b.chips);
        if (!q && !chips.length) return json({ notes: [], chips: [], narrow: [] });
        const words = [...chips.filter((c) => c.t === "word").map((c) => c.v), q].filter(Boolean).join(" ");
        let found: any[], colour: any = null, named: any = null, boardIds: string[] = [], board: any = null;
        if (words) ({ found, colour, named, boardIds } = await plainSearch(words));
        else { const base = await chipBase(chips, chips.some(isFilter)); found = base.rows; colour = base.colour ?? null; if (base.board) { board = base.board; boardIds = []; } }
        found = await narrowBy(found, chips);
        // HOP-65: a filter can leave hundreds of notes, so the app takes the results in pages ({ limit, offset }).
        const limit = Number(b.limit) > 0 ? Math.min(Number(b.limit), 100) : null, offset = limit ? Math.max(0, Number(b.offset) || 0) : 0;
        const page = limit ? found.slice(offset, offset + limit) : found;
        const next = limit && offset + limit < found.length ? offset + limit : null;
        if (offset) return json({ notes: await cards(page), next, total: found.length });
        const narrow = await narrowSuggestions(found, chips);
        // HOP-63: Keith searched in the app. Only the query's length is kept, never its words.
        const device = b.device === "phone" || b.device === "desktop" ? b.device : null;
        await sql`insert into hopper.ui_events (event, actor, device, query_len, result_ids)
                  values ('search', 'keith', ${device}, ${words.length}, ${sql.array(found.map((r: any) => r.id))}::uuid[])`.catch(() => {});
        return json({ notes: await cards(page), next, colour, chips, narrow, total: found.length,
          board: named ? { key: named.board.key, name: named.board.name, notes: boardIds.length, narrowed: Boolean(named.rest) } : board });
      }
      case "filters": {
        // HOP-65: the filter sheet's choices for the notes a search or project holds, each with its count, and how many
        // notes pass what's picked. No words are kept.
        const chips = await parseChipsAsync(b.chips);
        const words = chips.filter((c) => c.t === "word").map((c) => c.v).join(" ");
        const rest = chips.filter((c) => !isFilter(c)), picked = chips.filter(isFilter);
        const plain = !rest.length;
        const found = plain ? null : await narrowBy(words ? (await plainSearch(words)).found : (await chipBase(rest, true)).rows, rest);
        const facts = [...(await noteFacts(found ? found.map((r: any) => r.id) : null)).values()];
        return json({ ...choices(facts, picked), chips, total: facts.filter((f) => picked.every((c) => passes(f, c))).length });
      }
      case "note": {
        const [n] = await sql`select * from hopper.notes where id = ${b.id}`;
        if (!n) return json({ error: "not found" }, 404);
        const bin = { deleted_at: n.deleted_at ?? null, erases_at: erasesAt(n.deleted_at) };
        if (n.is_locked) return json({ note: { id: n.id, locked: true, title: n.title, created_at: n.created_at, user_locked: n.lock_source === "user",
          can_unlock: canUnlock(n), lock_reason: n.lock_source === "user" ? null : n.lock_reason, ...bin } });
        // Every query below is independent, so they run side by side (9 Dec 2026: a note took ~2 s to open, most of it
        // waiting on these one after another and on the related query).
        const tagsQ = sql`
          select 'project' as kind, p.name, np.confidence, np.confirmed, np.added_by,
                 (select coalesce(nullif(r.title, ''), left(r.summary, 60)) from hopper.notes r where r.id = np.reason_note_id and not r.is_locked and r.deleted_at is null) as near
            from hopper.note_projects np join hopper.projects p on p.id = np.project_id where np.note_id = ${n.id} and np.confirmed
          union all select 'topic', t.name, nt.confidence, null, null, null from hopper.note_topics nt join hopper.topics t on t.id = nt.topic_id where nt.note_id = ${n.id}
          union all select 'person', p.name, np.confidence, np.confirmed, null, null from hopper.note_people np join hopper.people p on p.id = np.person_id where np.note_id = ${n.id}
          union all select 'work', w.title, nw.confidence, null, null, null from hopper.note_works nw join hopper.works w on w.id = nw.work_id where nw.note_id = ${n.id}`;
        // Suggested projects (9 Dec 2026, Keith): a project holds only what he filed, himself or by asking Claude.
        // Where Hopper would have filed the note on its own, the closest guess comes back as one suggestion to add or refuse.
        const suggestQ = sql`
          select p.id as project_id, p.name, np.confidence, np.added_by,
                 (select coalesce(nullif(r.title, ''), left(r.summary, 60)) from hopper.notes r where r.id = np.reason_note_id and not r.is_locked and r.deleted_at is null) as near
            from hopper.note_projects np join hopper.projects p on p.id = np.project_id
           where np.note_id = ${n.id} and not np.confirmed
           order by case np.confidence when 'high' then 0 when 'medium' then 1 else 2 end, np.added_by = 'ai' desc, p.name limit 1`;
        // Sections: the note's own, and every section of its projects to choose from.
        const sectionsQ = sql`
          select s.id, s.name, p.id as project_id, p.name as project,
                 ns.note_id is not null as filed, ns.confirmed, ns.added_by, ns.confidence
          from hopper.sections s join hopper.projects p on p.id = s.project_id
          join hopper.note_projects np on np.project_id = p.id and np.note_id = ${n.id} and np.confirmed
          left join hopper.note_sections ns on ns.section_id = s.id and ns.note_id = ${n.id}
          order by p.name, s.position nulls last, s.created_at, s.name`;
        const linksQ = sql`select url, page_title, page_text, thumbnail_url, captured_on, page_height_px_at_1440, videos_on_page, layout_read,
                                  kind, transcript_summary, (transcript is not null) as has_transcript, fetch_status, price
                                from hopper.note_links where note_id = ${n.id} order by (layout_read is null), url`;
        const attsQ = sql`select id, storage_path, width, height, caption, design_read, image_role, source_page_url, position_from_top_px_at_1440,
                                 rendered_width_at_1440, caption_on_page, text_in_image, book_read, video_path, video_ms, video_loops, after_paragraph
                               from hopper.attachments where note_id = ${n.id}
                               order by source_page_url nulls first, position_from_top_px_at_1440 nulls first,
                                 coalesce(original_file, storage_path), id`;
        // Related: the 24 nearest embeddings first (one vector, no join), then their cards. Joining note_cards before the
        // sort made Postgres build every card in Hopper on each open (~770 ms; this is ~5 ms).
        const relatedQ = sql`
          with me as (select embedding from hopper.note_embeddings where note_id = ${n.id}),
          near as (select e.note_id, e.embedding <=> (select embedding from me) as d from hopper.note_embeddings e
                   where e.note_id <> ${n.id} and exists (select 1 from me) order by e.embedding <=> (select embedding from me) limit 24)
          select n.*, 1 - near.d as score from near join hopper.note_cards n on n.id = near.note_id
          where not n.is_locked and n.deleted_at is null order by near.d limit 8`;
        const attsSigned = attsQ.then(async (atts: any[]) => {
          const own = atts.filter((a: any) => a.image_role !== "inline"), inl = atts.filter((a: any) => a.image_role === "inline");
          const [urls, inlineUrls] = await Promise.all([signed(own.flatMap((a: any) => [a.storage_path, a.video_path])), gridSigned(inl.map((a: any) => a.storage_path))]);
          return { atts, urls, inlineUrls };
        });
        const editQ = sql`select at, changes from hopper.note_edits where note_id = ${n.id} and undone_at is null order by id desc limit 1`;
        const [tags, [suggest], sections, links, { atts, urls, inlineUrls }, relatedCards, book, through, [edit]] = await Promise.all([
          tagsQ, suggestQ, sectionsQ, linksQ, attsSigned, relatedQ.then((r: any[]) => cards(r)), bookFor(n),
          n.deleted_at ? [] : throughFor(n), editQ,
        ]);
        return json({
          note: {
            id: n.id, locked: false, title: n.title, display_title: displayTitle(n.title, n.body, n.summary, n.format),
            body: n.body, summary: n.summary, format: n.format,
            list_items: n.list_items, why_saved: n.why_saved, created_at: n.created_at, source: n.source,
            pinned: n.pinned, archived: n.archived, color: n.keep_color, edited_at: n.edited_at, ...bin,
            claude_edit: edit ? { at: edit.at, can_undo: canUndo(n as any, edit.changes) } : null, // HOP-119
            capture: n.capture_log ?? null, // HOP-69: which capture ran, and why
            aesthetics: n.aesthetics ?? [],
            // HOP-31: the read of the note's images as a set, when there is one.
            set_read: n.set_read?.summary ? {
              summary: n.set_read.summary, coherent: n.set_read.is_coherent_set, page_types: n.set_read.page_types ?? [],
              constants: n.set_read.constants ?? [], variations: n.set_read.variations ?? [], sequence: n.set_read.sequence || null,
              good_for: n.set_read.good_reference_for ?? [], borrow: n.set_read.how_to_borrow || null,
            } : null,
            tags,
            suggest_project: suggest ?? null,
            sections: sections.map((s: any) => ({ id: s.id, name: s.name, project_id: s.project_id, project: s.project, filed: s.filed,
              confirmed: s.filed ? s.confirmed : null, added_by: s.added_by ?? null, confidence: s.confidence ?? null })),
            links: links.map(({ layout_read, ...l }: any) => ({ ...l, page_read: pageReadFor(layout_read) })),
            // Each image says where it came from: a page's screenshot (first screens, whole page) or figure, or neither.
            // width and height (pixels) let the app hold each picture's place while it loads (7 Dec 2026).
            // HOP-49: an article's own pictures, by the paragraph each follows, from their grid copy; the app loads them
            // only when the whole text is opened.
            inline_images: atts.filter((a: any) => a.image_role === "inline").map((a: any) => ({ id: a.id,
              url: inlineUrls[a.storage_path] ?? null, width: a.width ?? null, height: a.height ?? null,
              alt: a.caption_on_page ?? null, after: a.after_paragraph ?? -1 })),
            images: atts.filter((a: any) => a.image_role !== "inline").map((a: any) => ({ id: a.id, url: urls[a.storage_path] ?? null, width: a.width ?? null, height: a.height ?? null,
              caption: a.caption, design: designFor(a.design_read),
              role: a.image_role ?? null, page: a.source_page_url ?? null, top: a.position_from_top_px_at_1440 ?? null,
              width_at_1440: a.rendered_width_at_1440 ?? null, caption_on_page: a.caption_on_page ?? null,
              text: a.text_in_image ?? null, page_label: a.book_read?.page_label || null, highlights: a.book_read?.highlights ?? [],
              // A clip from a post: the image is its poster frame, and the clip plays in its place.
              video: a.video_path ? { url: urls[a.video_path] ?? null, ms: a.video_ms ?? null, loops: !!a.video_loops } : null,
              swatches: swatchesOf(a.design_read) })),
            book,
            // Book lists (9 Dec 2026): the books a list note names, each checked with Open Library (hopper-book).
            book_list: bookListFor(n),
            // Through the hopper (8 Dec 2026): Saved, then each step that applies, done or waiting with its wait in hours.
            through,
          },
          related: relatedCards,
        });
      }
      case "same_look": {
        // Desktop gallery: notes whose pictures look like this one. Candidates are every unlocked note with a measured
        // palette (a few hundred) and the 80 pictures closest by CLIP look vector (9 Dec 2026: so unread pictures, and
        // pictures of the same kind of thing in other colours, count too). Each note is scored on its closest picture.
        const [n] = await sql`select id, aesthetics from hopper.notes where id = ${b.id} and not is_locked and deleted_at is null`;
        if (!n) return json({ error: "not found" }, 404);
        const mine = await sql`select a.id, a.design_read->'measured' as m, a.moves, v.embedding::text as lv from hopper.attachments a
                               left join hopper.look_vectors v on v.attachment_id = a.id
                               where a.note_id = ${n.id} and (a.design_read->'measured'->'palette' is not null or v.attachment_id is not null)
                               order by (a.id = ${b.image_id ?? null}::uuid) desc nulls last, (a.design_read->'measured'->'palette' is not null) desc,
                                 (a.image_role is null) desc limit 1`;
        if (!mine.length) return json({ notes: [], reason: "no_palette" });
        const src = mine[0];
        const others = await sql`
          select a.note_id, a.design_read->'measured' as m, a.moves, o.aesthetics, l.sim
          from hopper.attachments a join hopper.notes o on o.id = a.note_id
            left join (${src.lv
              ? sql`select attachment_id, -(embedding <#> ${src.lv}::extensions.vector) as sim from hopper.look_vectors
                    where note_id <> ${n.id} order by embedding <#> ${src.lv}::extensions.vector limit 80`
              : sql`select null::uuid as attachment_id, null::float8 as sim where false`}) l on l.attachment_id = a.id
          where a.note_id <> ${n.id} and not o.is_locked and o.deleted_at is null and a.image_role is distinct from 'page-tile'
            and (a.design_read->'measured'->'palette' is not null or l.attachment_id is not null)`;
        const best = new Map<string, number>();
        for (const o of others) {
          const score = (o.m ? lookScore(src.m, o.m) : 0) + 0.35 * overlap(n.aesthetics, o.aesthetics) + 0.1 * overlap(src.moves, o.moves)
            + SAME_LOOK_W * Math.max(0, ((o.sim ?? 0) - SAME_LOOK_FROM) / 0.3);
          if (score > (best.get(o.note_id) ?? -1)) best.set(o.note_id, score);
        }
        const top = [...best].sort((x, y) => y[1] - x[1]).slice(0, 24);
        if (!top.length) return json({ notes: [] });
        const rows = await sql`select * from hopper.note_cards where id = any(${sql.array(top.map((t) => t[0]))}::uuid[])`;
        const order = new Map(top.map((t, i) => [t[0], i]));
        rows.sort((x: any, y: any) => order.get(x.id)! - order.get(y.id)!);
        return json({ notes: await cards(rows) });
      }
      case "update": {
        // Title, body, why-saved line, format, colour, pin and archive. Locked and binned notes can't be edited here.
        // why_saved is how a share gets its note after it has been saved (shares save on arrival; the note is optional).
        const [n] = await sql`select id, is_locked, format, source, deleted_at, list_items, why_saved from hopper.notes where id = ${b.id}`;
        if (!n) return json({ error: "not found" }, 404);
        if (n.deleted_at) return IN_BIN();
        if (n.is_locked) return json({ error: "locked" }, 403);
        const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
        // A checklist (HOP-97): the whole list each time, ticks and words together.
        const list = has("list_items") ? cleanList(b.list_items) : undefined;
        if (has("list_items") && list === undefined) return json({ error: "bad list" }, 400);
        // Only a change of words sends the note back to the tagger; a tick doesn't.
        const listWordsChanged = has("list_items") && listWords(list) !== listWords(n.list_items);
        const FORMATS = ["note", "list", "quote", "bookmark", "image", "scratch", "reference", "component"];
        const COLOURS = ["RED", "ORANGE", "YELLOW", "GREEN", "TEAL", "BLUE", "CERULEAN", "PURPLE", "PINK", "BROWN", "GRAY"];
        if (has("format") && b.format !== null && !FORMATS.includes(b.format)) return json({ error: "bad format" }, 400);
        if (has("color") && b.color !== null && !COLOURS.includes(b.color)) return json({ error: "bad colour" }, 400);
        const [u] = await sql`
          update hopper.notes set
            title = case when ${has("title")}::boolean then nullif(trim(${b.title ?? ""}::text), '') else title end,
            body = case when ${has("body")}::boolean then nullif(${b.body ?? ""}::text, '') else body end,
            why_saved = case when ${has("why_saved")}::boolean then nullif(trim(${b.why_saved ?? ""}::text), '') else why_saved end,
            format = case when ${has("format")}::boolean then ${b.format ?? null}::text else format end,
            keep_color = case when ${has("color")}::boolean then ${b.color ?? null}::text else keep_color end,
            pinned = case when ${has("pinned")}::boolean then ${Boolean(b.pinned)}::boolean else pinned end,
            archived = case when ${has("archived")}::boolean then ${Boolean(b.archived)}::boolean else archived end,
            list_items = case when ${has("list_items")}::boolean then ${list ? sql.json(list) : null}::jsonb else list_items end,
            edited_at = now()
          where id = ${b.id}
          returning id, edited_at, format, keep_color, pinned, archived, why_saved, list_items`;
        if ((has("title") || has("body") || has("why_saved") || listWordsChanged) && OWN_CAPTURES.includes(n.source)) {
          // Marked for a fresh Claude tagging pass; the sweep runs it once the note has been still for two minutes.
          await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked`;
          const [{ c }] = await sql`select count(*)::int as c from hopper.note_projects where note_id = ${n.id}`;
          try { await embedAndFile(n.id, c === 0); } catch (_) { /* best-effort */ }
        }
        // HOP-69: a reason added or changed after the save (a share's note) can call for the full capture.
        if (has("why_saved") && (u.why_saved ?? "") !== (n.why_saved ?? "")) background(chooseCapture(n.id));
        if (has("format") && b.format !== n.format) {
          await sql`insert into hopper.corrections (note_id, facet, action, old_value, new_value) values (${n.id}, 'format', 'change', ${n.format}::text, ${b.format ?? null}::text)`;
        }
        return json({ note: u });
      }
      case "claude_edit": {
        // HOP-119: only hopper-mcp, on Keith's ask. The note is read and written in one transaction, so nothing Keith
        // types in between is lost: a note that no longer matches the version Claude read is left alone.
        if (user.email !== "service") return json({ error: "not allowed" }, 403);
        const [{ c: lately }] = await sql`select count(*)::int as c from hopper.note_edits where at > now() - interval '1 hour'`;
        if (lately >= EDITS_PER_HOUR) return json({ error: `Claude has edited ${lately} notes in the last hour, the limit. Try again later.` }, 429);
        const r = await sql.begin(async (tx: any) => {
          const [n] = await tx`select id, title, body, why_saved, list_items, source from hopper.notes
                               where id = ${b.id} and not is_locked and deleted_at is null for update`;
          if (!n) return { error: "No such note, or it is locked or in the Bin.", status: 404 };
          if (b.version !== await versionOf(n)) return { error: "The note has changed since you read it. Read it again with get_note, then make the edit.", status: 409 };
          const e = applyEdit(n, b, Array.isArray(n.list_items) && n.list_items.length > 0);
          if ("error" in e) return { error: e.error, status: 400 };
          if (!Object.keys(e.changes).length) return { n, changes: e.changes, version: b.version };
          const next = await writeWords(tx, n, e.changes, "after");
          await tx`insert into hopper.note_edits (note_id, changes) values (${n.id}, ${tx.json(e.changes)})`;
          return { n, changes: e.changes, version: await versionOf(next) };
        });
        if ("error" in r) return json({ error: r.error }, r.status);
        const changed = Object.keys(r.changes);
        if (changed.length) await wordsChanged(r.n, "why_saved" in r.changes);
        return json({ ok: true, version: r.version, retagged: changed.length > 0 && OWN_CAPTURES.includes(r.n.source),
          changes: Object.fromEntries(Object.entries(r.changes as Changes).map(([f, c]) => [f, excerpt(c!)])) });
      }
      case "undo_edit": {
        // Puts back what Claude's last edit changed. Asked again, it undoes the one before.
        const r = await sql.begin(async (tx: any) => {
          const [n] = await tx`select id, title, body, why_saved, source from hopper.notes
                               where id = ${b.id} and not is_locked and deleted_at is null for update`;
          if (!n) return { error: "No such note, or it is locked or in the Bin.", status: 404 };
          const [e] = await tx`select id, changes from hopper.note_edits where note_id = ${n.id} and undone_at is null order by id desc limit 1`;
          if (!e) return { error: "Claude has no edit on this note to undo.", status: 404 };
          if (!canUndo(n, e.changes)) return { error: "The note has been changed since Claude's edit, so undoing it would lose those words.", status: 409 };
          const next = await writeWords(tx, n, e.changes, "before");
          await tx`update hopper.note_edits set undone_at = now() where id = ${e.id}`;
          return { n, changes: e.changes, version: await versionOf(next) };
        });
        if ("error" in r) return json({ error: r.error }, r.status);
        await wordsChanged(r.n, "why_saved" in r.changes);
        return json({ ok: true, version: r.version, restored: Object.fromEntries(Object.entries(r.changes as Changes).map(([f, c]) => [f, excerpt(c!).before])) });
      }
      case "lock": {
        const lock = Boolean(b.lock);
        const [n] = await sql`select id, is_locked, lock_source, lock_reason, source, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n) return json({ error: "not found" }, 404);
        if (n.deleted_at) return IN_BIN();
        // Keith can unlock his own locks, and safety-check locks on notes he captured in the app.
        // Safety-check locks on imported Keep notes wait for the master password.
        if (!lock && n.is_locked && !canUnlock(n)) return json({ error: "This note was locked by the safety check. It opens with the master password, which comes later." }, 403);
        await sql`update hopper.notes set is_locked = ${lock}::boolean, lock_source = ${lock ? "user" : null}::text,
                  lock_reason = ${lock ? "Locked by Keith" : null}::text, edited_at = now() where id = ${b.id}`;
        if (lock) {
          await sql`delete from hopper.note_embeddings where note_id = ${b.id}`;
          await sql`delete from hopper.look_vectors where note_id = ${b.id}`;
        }
        if (!lock && n.is_locked && n.lock_source !== "user") {
          // Overruling the safety check: logged, never locked by it again, and tagged afresh.
          await sql`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                    values (${n.id}, 'lock', 'unlock', ${`${n.lock_source}: ${n.lock_reason ?? ""}`}::text, null)`;
          await sql`update hopper.notes set tagged_at = null where id = ${n.id}`;
        }
        if (!lock && n.is_locked) {
          const [{ c }] = await sql`select count(*)::int as c from hopper.note_projects where note_id = ${n.id}`;
          try { await embedAndFile(n.id, c === 0); } catch (_) { /* best-effort */ }
        }
        return json({ ok: true, locked: lock });
      }
      case "delete": {
        // Moves the note to the Bin. { forever: true } on a note already in the Bin erases it now.
        const [n] = await sql`select id, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n) return json({ error: "not found" }, 404);
        if (b.forever) {
          if (!n.deleted_at) return json({ error: "Move the note to the Bin first." }, 409);
          await erase([n.id]);
          return json({ ok: true, erased: true });
        }
        if (n.deleted_at) return json({ ok: true, binned: true, deleted_at: n.deleted_at, erases_at: erasesAt(n.deleted_at) });
        const [u] = await sql`update hopper.notes set deleted_at = now() where id = ${n.id} returning deleted_at`;
        // Dropping the embedding takes it out of search, related notes and project anchors until restored.
        await sql`delete from hopper.note_embeddings where note_id = ${n.id}`;
        return json({ ok: true, binned: true, deleted_at: u.deleted_at, erases_at: erasesAt(u.deleted_at) });
      }
      case "restore": {
        const [n] = await sql`update hopper.notes set deleted_at = null where id = ${b.id} and deleted_at is not null returning id, is_locked`;
        if (!n) return json({ error: "not in the Bin" }, 404);
        if (!n.is_locked) { try { await embedAndFile(n.id, false); } catch (_) { /* search catches up on the next edit */ } }
        return json({ ok: true, restored: true });
      }
      case "empty_bin": {
        // Nightly job: erase notes binned more than BIN_DAYS ago. Keith can pass { all: true } to empty the whole Bin now.
        const all = Boolean(b.all) && user.email !== "service";
        const rows = all
          ? await sql`select id from hopper.notes where deleted_at is not null`
          : await sql`select id from hopper.notes where deleted_at < now() - make_interval(days => ${BIN_DAYS})`;
        const erased = await erase(rows.map((r: any) => r.id));
        if (!all) { try { await sweepUploads(); } catch (e) { console.error("uploads", String(e).slice(0, 200)); } } // HOP-120
        return json({ ok: true, erased });
      }
      case "tag_options": {
        const projects = await sql`select name from hopper.projects order by name`;
        const topics = await sql`select name from hopper.topics where name <> 'Unsorted' order by name`;
        return json({ projects: projects.map((r: any) => r.name), topics: topics.map((r: any) => r.name) });
      }
      case "tag": {
        // kind: project | topic | person | work; op: add | remove | confirm
        const kind = String(b.kind), op = String(b.op), name = String(b.name ?? "").trim();
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        if (kind === "section") {
          // Sections are named per project, so they go by id. Keith's choice is confirmed and the tagger never undoes it.
          const [s] = await sql`select s.id, s.name, s.project_id from hopper.sections s where s.id = ${b.section_id ?? null}::uuid`;
          if (!s) return json({ error: "No such section" }, 404);
          if (op === "add" || op === "confirm") {
            await sql.begin(async (tx: any) => {
              await tx`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by) values (${n.id}, ${s.project_id}, 'high', true, 'keith')
                       on conflict (note_id, project_id) do update set confirmed = true, confidence = 'high'`;
              await tx`insert into hopper.note_sections (note_id, section_id, confidence, confirmed, added_by) values (${n.id}, ${s.id}, 'high', true, 'keith')
                       on conflict (note_id, section_id) do update set confirmed = true, confidence = 'high'`;
            });
          } else if (op === "remove") await sql`delete from hopper.note_sections where note_id = ${n.id} and section_id = ${s.id}`;
          else return json({ error: "bad op" }, 400);
          await sql`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                    values (${n.id}, 'section', ${op}, ${op === "remove" ? s.name : null}::text, ${op === "remove" ? null : s.name}::text)`;
          return json({ ok: true });
        }
        const T: Record<string, { link: string; ref: string; tbl: string; col: string }> = {
          project: { link: "note_projects", ref: "project_id", tbl: "projects", col: "name" },
          topic: { link: "note_topics", ref: "topic_id", tbl: "topics", col: "name" },
          person: { link: "note_people", ref: "person_id", tbl: "people", col: "name" },
          work: { link: "note_works", ref: "work_id", tbl: "works", col: "title" },
        };
        const t = T[kind];
        if (!t || !name) return json({ error: "bad tag" }, 400);
        const [ref] = await sql`select id from ${sql("hopper." + t.tbl)} where ${sql(t.col)} = ${name} limit 1`;
        if (op === "add") {
          if (!ref) return json({ error: `No ${kind} called ${name}` }, 400);
          if (kind === "topic") await sql`insert into hopper.note_topics (note_id, topic_id, confidence) values (${n.id}, ${ref.id}, 'high') on conflict do nothing`;
          else if (kind === "project") {
            await sql`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by) values (${n.id}, ${ref.id}, 'high', true, 'keith')
                      on conflict (note_id, project_id) do update set confirmed = true, confidence = 'high'`;
            await sql`delete from hopper.tag_rejections where note_id = ${n.id} and project_id = ${ref.id}`;
          }
          else return json({ error: "add people and works later" }, 400);
        } else if (op === "remove") {
          if (!ref) return json({ error: "not found" }, 404);
          await sql`delete from ${sql("hopper." + t.link)} where note_id = ${n.id} and ${sql(t.ref)} = ${ref.id}`;
          if (kind === "project") await sql`insert into hopper.tag_rejections (note_id, project_id) values (${n.id}, ${ref.id}) on conflict do nothing`;
        } else if (op === "confirm") {
          if (!ref) return json({ error: "not found" }, 404);
          if (kind === "topic" || kind === "work") await sql`update ${sql("hopper." + t.link)} set confidence = 'high' where note_id = ${n.id} and ${sql(t.ref)} = ${ref.id}`;
          else await sql`update ${sql("hopper." + t.link)} set confirmed = true, confidence = 'high' where note_id = ${n.id} and ${sql(t.ref)} = ${ref.id}`;
        } else return json({ error: "bad op" }, 400);
        await sql`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                  values (${n.id}, ${kind}, ${op}, ${op === "add" ? null : name}::text, ${op === "remove" ? null : name}::text)`;
        return json({ ok: true });
      }
      case "unsuggest": {
        // Undo for a suggested project (9 Dec 2026): { id, project_id, added } puts Hopper's suggestion back as it was.
        // An added note leaves the project and is a suggestion again; a refused one is suggested again.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id ?? null}::uuid`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        const [p] = await sql`select id, name from hopper.projects where id = ${b.project_id ?? null}::uuid`;
        if (!p) return json({ error: "No such project." }, 404);
        await sql.begin(async (tx: any) => {
          if (b.added) {
            await tx`update hopper.note_projects set confirmed = false, is_anchor = false where note_id = ${n.id} and project_id = ${p.id}`;
          } else {
            await tx`delete from hopper.tag_rejections where note_id = ${n.id} and project_id = ${p.id}`;
            await tx`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by)
                     values (${n.id}, ${p.id}, 'medium', false, 'ai') on conflict do nothing`;
          }
          await tx`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                   values (${n.id}, 'project', 'undo', ${b.added ? "confirm" : "remove"}, ${p.name})`;
        });
        return json({ ok: true });
      }
      case "capture": {
        const title = (b.title ?? "").trim() || null;
        const text = (b.text ?? "").trim() || null;
        const url = (b.url ?? "").trim() || null;
        const why = (b.note ?? "").trim() || null;
        // A checklist made in the app (HOP-97).
        const list = cleanList(b.list_items) ?? null;
        // HOP-7: up to four shared images, already shrunk to JPEG by the app.
        const images = (Array.isArray(b.images) ? b.images : []).slice(0, NOTE_IMAGES)
          .filter((im: any) => typeof im?.data === "string" && im.data.length < 4_000_000);
        // Image addresses for Hopper to fetch and keep (hopper-mcp's save tool: Claude can see a page's pictures but not hand over their bytes).
        const imageUrls: string[] = (Array.isArray(b.image_urls) ? b.image_urls : [])
          .map((u: unknown) => String(u ?? "").trim()).filter((u: string) => /^https?:\/\//i.test(u)).slice(0, 4 - images.length);
        const uploads = uploadIds(b, user.email === "service").slice(0, NOTE_IMAGES - images.length - imageUrls.length);
        if (!title && !text && !url && !why && !list && !images.length && !imageUrls.length && !uploads.length) return json({ error: "nothing to save" }, 400);
        const wantShot = Boolean(b.screenshot) && Boolean(url) && /^https?:\/\//i.test(url ?? "");
        // HOP-117: a draft the app has already saved (the reply was lost, so the phone sent it again) comes back as the
        // note it made, whatever happened to that note since, and nothing new is saved. Only the app's own drafts.
        const draftKey = user.email !== "service" && typeof b.draft_key === "string" && /^[\w:.-]{4,80}$/.test(b.draft_key) ? b.draft_key : null;
        const sameDraft = async () => {
          if (!draftKey) return null;
          const [had] = await sql`select id, title, is_locked, created_at from hopper.notes where client_draft_key = ${draftKey}`;
          return had ? json({ saved: { id: had.id, title: had.is_locked ? null : had.title, created_at: had.created_at }, filed: [], repeat: true }) : null;
        };
        { const again = await sameDraft(); if (again) return again; }
        // A bare link already in Hopper isn't saved twice (10 Dec 2026): the existing note comes back with already: true.
        // A capture carrying its own words, pictures, a screenshot or a transcript is new material and saves as usual,
        // so two quotes from one article stay two notes. again: true saves a second copy anyway.
        const blurb = b.route === "share" && shareBlurb(text); // Pinterest's "Take a look!" isn't Keith's
        const bare = url && (!text || blurb) && !why && !images.length && !imageUrls.length && !uploads.length && !wantShot && !b.transcript && !b.book_page && b.again !== true;
        if (bare) {
          const had = await savedAlready(url);
          if (had) return json({ saved: { id: had.id, title: had.is_locked ? null : had.title, created_at: had.created_at }, already: true, filed: [] });
        }
        // Only trusted server-side callers (hopper-mcp) may mark a note as saved by Claude; everything else is the app.
        const source = user.email === "service" && b.source === "assistant" ? "assistant" : "app";
        const lock = Boolean(b.lock);
        // HOP-43: how and on what the note was captured. Only the app's own routes are taken from a signed-in caller.
        const service = user.email === "service";
        const route = source === "assistant" ? "mcp"
          : service ? (b.route === "extension" ? "extension" : "app")
          : (["share", "new"].includes(b.route) ? b.route : "app");
        const device = source === "assistant" ? null
          : deviceFrom(service ? String(b.user_agent ?? "") : (req.headers.get("user-agent") ?? ""), Boolean(b.touch));
        // HOP-112: join the share before it (see the header). Only Keith's own phone shares, never a locked one.
        if (route === "share" && !service && !lock && !why && !list && b.join !== false) {
          const [prev] = await sql`select n.id, n.title, n.body, n.format, n.is_locked, l.url, l.fetch_status
                                   from hopper.notes n left join hopper.note_links l on l.note_id = n.id
                                   where n.capture_route = 'share' and n.deleted_at is null
                                     and n.created_at > now() - interval '5 minutes'
                                   order by n.created_at desc limit 1`;
          if (prev && !prev.is_locked && images.length && !url && !text && !imageUrls.length && prev.url
              && (pictureSite(prev.url) || ["blocked", "error", "timeout"].includes(prev.fetch_status))) {
            const [{ c }] = await sql`select count(*)::int as c from hopper.attachments where note_id = ${prev.id} and image_role is null`;
            const added: string[] = [];
            for (const im of images.slice(0, Math.max(0, NOTE_IMAGES - c))) {
              const bytes = Uint8Array.from(atob(im.data), (ch) => ch.charCodeAt(0));
              const hash = await bytesHash(bytes);
              if (await sameOnNote(prev.id, hash)) continue;
              const path = `app/${prev.id}/${hash.slice(0, 12)}.jpg`;
              const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
              if (error) continue;
              const [row] = await sql`insert into hopper.attachments (note_id, storage_path, mime, width, height, content_sha256)
                        values (${prev.id}, ${path}, 'image/jpeg', ${Number(im.width) || null}, ${Number(im.height) || null}, ${hash}) returning id`;
              added.push(row.id);
            }
            if (added.length) {
              await sql`update hopper.notes set tagged_at = null where id = ${prev.id} and not is_locked`;
              try { await sql`select hopper.tag_new(${prev.id}::uuid)`; } catch (_) { /* the sweep picks it up */ }
              const [n] = await sql`select id, title, created_at from hopper.notes where id = ${prev.id}`;
              return json({ saved: n, filed: [], joined: { id: n.id, title: n.title, images: added } });
            }
          }
          const shortText = !text || text.length <= 300;
          if (prev && !prev.is_locked && url && /^https?:\/\//i.test(url) && pictureSite(url) && !images.length && !imageUrls.length
              && shortText && !prev.url && prev.format === "image" && !prev.body) {
            await sql`insert into hopper.note_links (note_id, url, page_title) values (${prev.id}, ${url}, ${title}) on conflict (note_id, url) do nothing`;
            if (title) await sql`update hopper.notes set title = ${title} where id = ${prev.id} and coalesce(title, '') = ''`;
            await sql`update hopper.notes set format = null, tagged_at = null where id = ${prev.id} and not is_locked`;
            try {
              const read = await linkify(prev.id);
              if (read && !read.ok) background(rescue(prev.id, read.linkId, read.url));
            } catch (_) { /* the link is on the note either way */ }
            try { await embedAndFile(prev.id, false); } catch (_) { /* search catches up on the next edit */ }
            try { await sql`select hopper.tag_new(${prev.id}::uuid)`; } catch (_) { /* the sweep picks it up */ }
            const [n] = await sql`select id, title, created_at from hopper.notes where id = ${prev.id}`;
            return json({ saved: n, filed: [], joined: { id: n.id, title: n.title, url } });
          }
        }
        // hopper-mcp only (HOP-60): projects named exactly, to file the note there instead of filing by closeness.
        const projectNames: string[] = user.email === "service" && Array.isArray(b.projects) ? b.projects.map(String).slice(0, 10) : [];
        // The app (9 Dec 2026): images dropped on a project page come with that project's id, Keith's own choice.
        const projectId = !service && typeof b.project_id === "string" ? b.project_id : null;
        const chosen = projectNames.length ? await sql`select id, name from hopper.projects where name = any(${projectNames}::text[])`
          : projectId ? await sql`select id, name from hopper.projects where id = ${projectId}::uuid` : [];
        if (chosen.length < new Set(projectNames).size || (projectId && !chosen.length)) return json({ error: "unknown project" }, 400);
        const [n] = await sql`
          insert into hopper.notes (source, title, body, why_saved, is_locked, lock_source, lock_reason, format, capture_route, capture_device, list_items, client_draft_key)
          values (${source}, ${title}, ${text}, ${why}, ${lock}, ${lock ? "user" : null}, ${lock ? "Locked at capture" : null},
                  ${list ? "list" : (images.length || imageUrls.length || uploads.length) && !url && !text ? "image" : null}, ${route}, ${device},
                  ${list ? sql.json(list) : null}::jsonb, ${draftKey})
          on conflict (client_draft_key) where client_draft_key is not null do nothing
          returning id, created_at`;
        // Two sends of one draft at once: the second finds the first's note.
        if (!n) { const again = await sameDraft(); if (again) return again; return json({ error: "couldn't save" }, 500); }
        // Keith's Book page switch: the medium is stated, so the tagger's guess never replaces it.
        if (b.book_page === true) await sql`update hopper.notes set medium = 'book-page', medium_inferred = false where id = ${n.id}`;
        // HOP-69: what hopper-mcp says the note is and is for, set first so the capture is chosen by it.
        const medium = service && MEDIA.includes(b.medium) ? String(b.medium) : null;
        const borrow = service && Array.isArray(b.borrow) ? BORROWS.filter((x) => b.borrow.includes(x)) : [];
        if (medium) await sql`update hopper.notes set medium = ${medium}, medium_inferred = false where id = ${n.id}`;
        if (borrow.length) await sql`update hopper.notes set borrow = ${borrow}::text[], borrow_inferred = false where id = ${n.id}`;
        // Screenshots first, so the first screen is the note's picture on the board.
        let shotResult: any = null;
        if (wantShot) {
          const shot = await takeShot(url!);
          shotResult = "error" in shot ? shot : { kept: await keepShots(n.id, shot, url!), clipped: shot.clipped, full_height: shot.full_height };
          if (!("error" in shot) && !lock) background(measurePage(n.id, url!));
          await logCapture(n.id, "error" in shot ? { tier: "light", why: "asked for", by: "asked", state: "failed", error: shot.error } : { tier: "full", why: "asked for", by: "asked", state: "done" });
        }
        if (url) await sql`insert into hopper.note_links (note_id, url, page_title) values (${n.id}, ${url}, ${title}) on conflict (note_id, url) do nothing`;
        for (const [i, im] of images.entries()) {
          const path = `app/${n.id}/${i}.jpg`;
          const bytes = Uint8Array.from(atob(im.data), (c) => c.charCodeAt(0));
          const hash = await bytesHash(bytes);
          if (await sameOnNote(n.id, hash)) continue;
          const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
          if (error) continue;
          await sql`insert into hopper.attachments (note_id, storage_path, mime, width, height, content_sha256)
                    values (${n.id}, ${path}, 'image/jpeg', ${Number(im.width) || null}, ${Number(im.height) || null}, ${hash})`;
        }
        let fetched = 0;
        for (const [i, src] of imageUrls.entries()) {
          const p = await fetchPicture(src, url ?? undefined);
          if (!p) continue;
          const path = `link/${n.id}/${images.length + i}.${IMAGE_TYPES[p.mime]}`;
          const hash = await bytesHash(p.bytes);
          if (await sameOnNote(n.id, hash)) continue;
          const { error } = await storage.upload(path, p.bytes, { contentType: p.mime, upsert: true });
          if (error) continue;
          const size = pictureSize(p.bytes);
          const rows = await sql`insert into hopper.attachments (note_id, original_file, storage_path, mime, width, height, content_sha256)
                    values (${n.id}, ${p.source}, ${path}, ${p.mime}, ${size?.width ?? null}, ${size?.height ?? null}, ${hash})
                    on conflict (note_id, original_file) do nothing returning id`;
          fetched += rows.length;
        }
        const uploaded = uploads.length ? await attachUploads(n.id, uploads, NOTE_IMAGES) : null;
        try {
          const read = await linkify(n.id, source === "assistant");
          // HOP-50: a page that refused the fetch gets a real browser, after the reply (a screenshot capture already has one).
          if (read && !read.ok && !wantShot && !lock) background(rescue(n.id, read.linkId, read.url));
        } catch (_) { /* the note is saved either way */ }
        // HOP-66: the page's text as Keith's browser rendered it, signed in. Login-walled pages (X, Substack, LinkedIn)
        // give Hopper's own fetch only a title or a sign-in wall; keep the extension's text when it is the longer.
        const seen = service && route === "extension" && url && typeof b.page_text === "string"
          ? b.page_text.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim().slice(0, PAGE_TEXT_MAX) : "";
        if (seen.length >= 200) {
          await sql`update hopper.note_links set page_text = ${seen},
                      fetch_status = case when fetch_status in ('blocked', 'error', 'timeout', 'private') then 'ok' else fetch_status end
                    where note_id = ${n.id} and url = ${url} and length(coalesce(page_text, '')) < ${seen.length}`;
        }
        // HOP-61: the extension reads a video's transcript off the page; keep it on the link and summarise it in the background.
        const transcript = url && typeof b.transcript === "string" ? b.transcript.trim().slice(0, TRANSCRIPT_MAX) : "";
        let transcriptKept = false;
        if (transcript.length >= 200) {
          const rows = await sql`update hopper.note_links set transcript = ${transcript},
                                   transcript_language = ${String(b.transcript_language ?? "").slice(0, 20) || null},
                                   transcript_source = ${service && route === "extension" ? "extension" : "assistant"},
                                   transcript_at = now(), transcript_summary = null
                                 where note_id = ${n.id} and url = ${url} returning id`;
          transcriptKept = rows.length > 0;
          if (transcriptKept && !lock) {
            try { await sql`select hopper.call_fn('hopper-transcript', ${sql.json({ link_ids: [rows[0].id] })})`; } catch (_) { /* a sweep picks it up */ }
          }
        }
        let filed: any[] = [];
        if (chosen.length && !lock) {
          for (const p of chosen) {
            await sql`insert into hopper.note_projects (note_id, project_id, confidence, confirmed, added_by)
                      values (${n.id}, ${p.id}, 'high', true, ${projectId ? "keith" : "assistant"}) on conflict do nothing`;
          }
          filed = chosen.map((p: any) => ({ project: p.name, band: "chosen" }));
          try { await embedAndFile(n.id, false); } catch (_) { /* search catches up on the next edit */ }
        } else {
          try { filed = await embedAndFile(n.id, true); } catch (_) { /* filing is best-effort; the note is saved either way */ }
        }
        // HOP-69: the full capture runs only when the note calls for it. Best-effort, after the save.
        let capture: any = null;
        if (!wantShot && !lock) { try { capture = await chooseCapture(n.id, b.screenshot === false ? false : null); } catch (e) { console.error("route", String(e).slice(0, 200)); } }
        // Claude tagging runs in the background once filing is done (HOP-5); it does nothing while auto_tag is off.
        try { await sql`select hopper.tag_new(${n.id}::uuid)`; } catch (_) { /* the sweep picks it up */ }
        const [{ c: stored }] = await sql`select count(*)::int as c from hopper.attachments where note_id = ${n.id}`;
        const [{ t }] = await sql`select title as t from hopper.notes where id = ${n.id}`;
        return json({ saved: { ...n, title: t }, filed, images: stored, image_urls_kept: fetched, uploads: uploaded ?? undefined, screenshot: shotResult, capture,
                      transcript: transcriptKept || undefined });
      }
      case "book": {
        const [n] = await sql`select id, is_locked, deleted_at, medium, book_read from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const br: any = n.book_read ?? { v: 1, status: "unknown", candidates: [], rejected: [] };
        const candidates: any[] = Array.isArray(br.candidates) ? br.candidates : [];
        const shown = br.book ?? candidates[0] ?? null;
        const answer = String(b.answer ?? "");
        const note = (action: string, value: string | null) => sql`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                                                                    values (${n.id}, 'book', ${action}, ${shown?.title ?? null}::text, ${value}::text)`;
        if (answer === "yes" || answer === "set") {
          const pick = answer === "set"
            ? { title: String(b.title ?? "").trim().slice(0, 300), author: String(b.author ?? "").trim().slice(0, 200), year: "", edition: "",
                confidence: "high", basis: "Given by Keith" }
            : (Number.isInteger(b.candidate) ? candidates[b.candidate] : shown);
          if (!pick?.title) return json({ error: answer === "set" ? "Give the book's title" : "no book to confirm" }, 400);
          await sql.begin(async (tx: any) => {
            const { work_id, person_id } = await workFor(tx, pick);
            await tx`delete from hopper.note_works where note_id = ${n.id} and added_by in ('reader', 'keith') and work_id <> ${work_id}`;
            await tx`insert into hopper.note_works (note_id, work_id, confidence, confirmed, added_by) values (${n.id}, ${work_id}, 'high', true, 'keith')
                     on conflict (note_id, work_id) do update set confirmed = true, confidence = 'high', added_by = 'keith'`;
            if (person_id) await tx`insert into hopper.note_people (note_id, person_id, role, confidence, confirmed)
                                    values (${n.id}, ${person_id}, 'author', 'high', true)
                                    on conflict (note_id, person_id, role) do update set confirmed = true, confidence = 'high'`;
            await tx`update hopper.notes set book_read = ${sql.json({ ...br, status: "confirmed", book: { ...pick, work_id } })} where id = ${n.id}`;
          });
          await note(answer === "set" ? "add" : "confirm", pick.title);
          // A typed book gets its facts from Open Library in the background.
          if (answer === "set") { try { await sql`select hopper.call_fn('hopper-book', ${sql.json({ enrich: n.id })})`; } catch (_) { /* facts can wait */ } }
        } else if (answer === "no") {
          if (!shown) return json({ error: "no book to reject" }, 400);
          const rejected = [...new Set([...(br.rejected ?? []), shown.title])];
          const left = candidates.filter((c) => c.title !== shown.title);
          await sql.begin(async (tx: any) => {
            if (shown.work_id) await tx`delete from hopper.note_works where note_id = ${n.id} and work_id = ${shown.work_id}`;
            else await tx`delete from hopper.note_works nw using hopper.works w
                          where nw.work_id = w.id and nw.note_id = ${n.id} and lower(w.title) = lower(${shown.title})`;
            await tx`update hopper.notes set book_read = ${sql.json({ ...br, status: left.length ? "ask" : "unknown", book: null, candidates: left, rejected })}
                     where id = ${n.id}`;
          });
          await note("remove", null);
        } else if (answer === "not_pages") {
          await sql.begin(async (tx: any) => {
            await tx`update hopper.notes set medium = 'image', medium_inferred = false,
                       book_read = ${sql.json({ ...br, status: "not-pages" })} where id = ${n.id}`;
            await tx`delete from hopper.note_works where note_id = ${n.id} and added_by = 'reader' and not confirmed`;
          });
          await note("not_pages", null);
        } else if (answer === "is_pages") {
          // The other way round: Keith marks a saved note as book pages; hopper-book reads it on its next run.
          await sql`update hopper.notes set medium = 'book-page', medium_inferred = false,
                      book_read = case when book_read->>'status' = 'not-pages' then null else book_read end where id = ${n.id}`;
          await note("is_pages", null);
        } else return json({ error: "bad answer" }, 400);
        const [fresh] = await sql`select id, medium, book_read from hopper.notes where id = ${n.id}`;
        return json({ ok: true, book: await bookFor(fresh) });
      }
      case "library": {
        const feels = await sql`select name, description from hopper.feels order by position`;
        return json({ feels, saves: await libraryBoard(b.pictures === true) });
      }
      case "library_save": {
        const save = await librarySave(b.id);
        return save ? json({ save }) : json({ error: "not found" }, 404);
      }
      case "library_pages":
        return json({ pages: await libraryPages() });
      case "library_page": {
        const page = await libraryPage(b.id);
        return page ? json({ page }) : json({ error: "not found" }, 404);
      }
      case "set_feels": {
        const feels = [...new Set((Array.isArray(b.feels) ? b.feels : []).map(String))] as string[];
        const known = (await sql`select name from hopper.feels` as any[]).map((f) => f.name);
        if (feels.length > 3 || feels.some((f) => !known.includes(f))) return json({ error: "Choose up to three feels from the list" }, 400);
        const done = await sql.begin(async (tx: any) => {
          const [a] = await tx`select a.id, a.note_id, a.feels from hopper.attachments a join hopper.notes n on n.id = a.note_id
                               where a.id = ${b.id} and not n.is_locked and n.deleted_at is null for update of a`;
          if (!a) return null;
          await tx`update hopper.attachments set feels = ${feels}::text[], feels_by = ${b.undo === true ? "hopper" : "keith"} where id = ${a.id}`;
          await tx`insert into hopper.corrections (note_id, facet, action, old_value, new_value)
                   values (${a.note_id}, 'feels', ${b.undo === true ? "undo" : "change"}, ${(a.feels ?? []).join(", ")}, ${feels.join(", ")})`;
          return a;
        });
        return done ? json({ ok: true, feels, mine: b.undo !== true }) : json({ error: "not found" }, 404);
      }
      case "books":
        return json({ books: await booksBoard() });
      case "book_status": {
        // Keith marks a book To read, Reading or Read (null clears it). Saving pages marks it Reading by itself
        // (status_by 'pages', the note_works_reading_from_pages trigger, HOP-86); this is always Keith's.
        const st = b.status == null ? null : String(b.status);
        if (st !== null && !["to", "reading", "read"].includes(st)) return json({ error: "bad status" }, 400);
        const [w] = await sql`update hopper.works set reading_status = ${st}, status_at = ${st ? new Date() : null},
                                status_by = ${st ? "keith" : null}
                              where id = ${b.id} and kind = 'book' returning id, reading_status, status_at, status_by`;
        if (!w) return json({ error: "not found" }, 404);
        return json({ ok: true, status: w.reading_status, status_at: w.status_at, status_by: w.status_by });
      }
      case "not_book": {
        // "Not a book": off the board for good. Undo puts it back.
        const [w] = await sql`update hopper.works set not_book = ${b.undo ? false : true} where id = ${b.id} returning id`;
        if (!w) return json({ error: "not found" }, 404);
        await sql`insert into hopper.corrections (facet, action, old_value) values ('book', ${b.undo ? "is_book" : "not_book"}, ${b.id}::text)`.catch(() => {});
        return json({ ok: true });
      }
      case "book_fix": {
        // "Not this book": the right title and author for a work. If Hopper already knows that book, the notes move to it.
        const title = String(b.title ?? "").trim().slice(0, 300), author = String(b.author ?? "").trim().slice(0, 200);
        if (!title) return json({ error: "Give the book's title" }, 400);
        const [old] = await sql`select w.id, w.title, w.reading_status, w.status_at, w.status_by from hopper.works w where w.id = ${b.id}`;
        if (!old) return json({ error: "not found" }, 404);
        const ol = await olLookup(title, author);
        const id = await sql.begin(async (tx: any) => {
          let person: any = null;
          if (author) {
            [person] = await tx`select id from hopper.people where lower(name) = lower(${author})
                                or lower(${author}) = any(select lower(x) from unnest(aliases) x)`;
            if (!person) [person] = await tx`insert into hopper.people (name) values (${author}) returning id`;
          }
          const [same] = await tx`select id from hopper.works where lower(title) = lower(${title})
                                  and person_id is not distinct from ${person?.id ?? null} and id <> ${old.id} limit 1`;
          let id = old.id;
          if (same) {
            // Hopper already has the right book: move the notes and the status over, then drop the wrong one.
            await tx`insert into hopper.note_works (note_id, work_id, confidence, confirmed, added_by)
                     select note_id, ${same.id}, 'high', true, 'keith' from hopper.note_works where work_id = ${old.id}
                     on conflict (note_id, work_id) do update set confirmed = true`;
            await tx`update hopper.works set kind = 'book', not_book = false,
                       status_by = case when reading_status is null then ${old.status_by} else status_by end,
                       reading_status = coalesce(reading_status, ${old.reading_status}), status_at = coalesce(status_at, ${old.status_at}),
                       blurb = null
                     where id = ${same.id}`;
            await tx`delete from hopper.works where id = ${old.id}`;
            id = same.id;
          } else {
            await tx`update hopper.works set title = ${title}, person_id = ${person?.id ?? null}, kind = 'book', not_book = false,
                       year = null, publisher = null, edition = null, openlibrary_key = null, cover_id = null, isbn = null,
                       blurb = null
                     where id = ${old.id}`;
            await tx`update hopper.note_works set confirmed = true where work_id = ${old.id}`;
          }
          if (ol) await tx`update hopper.works set year = coalesce(year, ${ol.year}), openlibrary_key = coalesce(openlibrary_key, ${ol.openlibrary_key}),
                             cover_id = coalesce(cover_id, ${ol.cover_id}), isbn = coalesce(isbn, ${ol.isbn}) where id = ${id}`;
          // The note shelves read their own list of books: correct the entry there too.
          const fix = { title, author: author || null, year: ol?.year ?? null, openlibrary_key: ol?.openlibrary_key ?? null,
                        cover_id: ol?.cover_id ?? null, isbn: ol?.isbn ?? null, confidence: "high", note: null, work_id: id };
          const lists = await tx`select n.id, n.book_list from hopper.notes n join hopper.note_works nw on nw.note_id = n.id
                                 where nw.work_id = ${id} and n.book_list->>'status' = 'listed'`;
          for (const n of lists) {
            const books = (n.book_list.books ?? []).map((x: any) =>
              x.work_id === old.id || x.work_id === id || String(x.title ?? "").toLowerCase() === String(old.title).toLowerCase() ? { ...x, ...fix } : x);
            await tx`update hopper.notes set book_list = ${sql.json({ ...n.book_list, books })} where id = ${n.id}`;
          }
          return id;
        });
        await sql`insert into hopper.corrections (facet, action, old_value, new_value) values ('book', 'fix', ${old.title}, ${title})`.catch(() => {});
        const book = (await booksBoard()).find((x: any) => x.id === id) ?? null;
        return json({ ok: true, book, found: !!ol });
      }
      case "screenshot": {
        // Add (or retake) page screenshots on an existing note: its own link, or { url } for another page of the same
        // site (a case study, an about page), which is added to the note as a link. Locked and binned notes are left alone.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const [link] = await sql`select url from hopper.note_links where note_id = ${n.id} order by url limit 1`;
        const url = String(b.url ?? link?.url ?? "");
        if (!/^https?:\/\//i.test(url)) return json({ error: "this note has no web address" }, 400);
        // { views: ["first-screen-390"] } takes only some views, e.g. adding phone screens without redoing the desktop ones.
        const roles = Array.isArray(b.views) ? ROLES.filter((r) => b.views.includes(r)) : ROLES;
        if (!roles.length) return json({ error: `views must be some of ${ROLES.join(", ")}` }, 400);
        const shot = await takeShot(url, roles);
        if ("error" in shot) return json(shot, 502);
        const kept = await keepShots(n.id, shot, url);
        // A desktop retake measures the page again, after the reply (HOP-55, 56, 57).
        if (roles.includes("first-screen-1440")) background(measurePage(n.id, url));
        return json({ ok: true, kept, clipped: shot.clipped, full_height: shot.full_height });
      }
      case "upgrade": {
        // HOP-69: the full capture for a page saved lightly. { borrow } records what Keith wants from it, as stated.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const page = await pageOf(n.id);
        if (!page) return json({ error: "this note has no web address" }, 400);
        const borrow = Array.isArray(b.borrow) ? BORROWS.filter((x) => b.borrow.includes(x)) : [];
        if (borrow.length) await sql`update hopper.notes set borrow = ${borrow}::text[], borrow_inferred = false where id = ${n.id}`;
        const got = await fullCapture(n.id, page.url, borrow.length ? `asked for, to learn ${borrow.join(", ")}` : "asked for", "asked");
        return "error" in got ? json(got, 502) : json({ ok: true, url: page.url, ...got });
      }
      case "states": {
        // HOP-70: states of a saved page, or of another page of the same site, which joins the note as a link.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const page = await pageOf(n.id);
        if (!page) return json({ error: "this note has no web address" }, 400);
        const links = (await sql`select url from hopper.note_links where note_id = ${n.id}`).map((l: any) => String(l.url));
        const bare = (u: string) => u.split("#")[0].replace(/\/+$/, "");
        const asked = b.url ? String(b.url).trim() : page.url;
        if (!/^https?:\/\//i.test(asked)) return json({ error: "give a web address" }, 400);
        const url = links.find((l: string) => l === asked) ?? links.find((l: string) => bare(l) === bare(asked)) ?? asked;
        const site = (u: string) => hostOf(u).replace(/^www\./, "").toLowerCase();
        if (!links.some((l: string) => site(l) === site(url))) return json({ error: "that page isn't on the same site as this note's links" }, 400);
        const steps = Array.isArray(b.steps) ? b.steps : [];
        const view = b.view === "phone" ? "phone" : "desktop";
        const r: any = await shotCall({ url, steps, view });
        if (r.error) return json({ error: r.error }, 502);
        if ((r.status ?? 200) >= 400) return json({ error: `the site answered ${r.status}, as sites do when they turn away automated visitors` }, 502);
        if (WALL.test(r.title ?? "")) return json({ error: "the page wouldn't open without signing in" }, 502);
        if (r.stuck || !r.states) return json({ ok: false, url, stuck: r.stuck ?? null, look: r.look ?? null });
        // The tagger can lock a note while the browser works, so it is looked at again before anything is kept.
        const [now] = await sql`select is_locked, deleted_at from hopper.notes where id = ${n.id}`;
        if (!now || now.is_locked || now.deleted_at) return json({ error: "not available" }, 404);
        const kept = await keepStates(n.id, url, view, r.states, b.replace === true);
        if (!kept.length) return json({ error: `the pictures couldn't be kept (a page holds up to ${STATES_PER_PAGE} states; replace: true starts again)` }, 502);
        return json({ ok: true, url, kept: kept.map(({ key: _k, ...k }) => k), asked: r.states.length });
      }
      case "prune_shots": {
        // Server-side only: remove screenshot files that no attachment points at any more (left by retakes under the
        // older file names). Only touches shot/ in the images bucket.
        if (user.email !== "service") return json({ error: "not available" }, 403);
        const rows = await sql`select o.name from storage.objects o where o.bucket_id = 'hopper-images' and o.name like 'shot/%'
                                 and not exists (select 1 from hopper.attachments a where a.storage_path = o.name) limit 500`;
        const names = rows.map((r: any) => r.name);
        if (names.length) { const { error } = await storage.remove(names); if (error) return json({ error: error.message }, 500); }
        return json({ ok: true, removed: names });
      }
      case "hash_images": {
        // Server-side only: fill content_sha256 for images stored before hashing, up to 25 a call, and report what is
        // left. Reads files; changes nothing but the hash column.
        if (user.email !== "service") return json({ error: "not available" }, 403);
        const rows = await sql`select id, storage_path from hopper.attachments where storage_path is not null and content_sha256 is null
                               order by id limit 25`;
        let hashed = 0;
        const failed: string[] = [];
        for (const r of rows as any[]) {
          const { data, error } = await storage.download(r.storage_path);
          if (error || !data) { failed.push(r.id); continue; }
          await sql`update hopper.attachments set content_sha256 = ${await bytesHash(new Uint8Array(await data.arrayBuffer()))} where id = ${r.id}`;
          hashed++;
        }
        const [{ left }] = await sql`select count(*)::int as left from hopper.attachments where storage_path is not null and content_sha256 is null`;
        return json({ ok: true, hashed, failed, left });
      }
      case "measure": {
        // HOP-55, 56, 57: measure a captured page's motion and type again, without retaking its screenshots.
        // { id, url? } (the note's first captured page by default). Waits for the readings and says what was stored.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const [link] = b.url
          ? await sql`select url from hopper.note_links where note_id = ${n.id} and url = ${String(b.url)}`
          : await sql`select url from hopper.note_links where note_id = ${n.id} order by captured_on is null, url limit 1`;
        if (!link || !/^https?:\/\//i.test(link.url)) return json({ error: "this note has no captured page at that address" }, 400);
        return json({ ok: true, url: link.url, ...(await measurePage(n.id, link.url)) });
      }
      case "refetch": {
        // HOP-50 Retry: read the note's page again, plainly and then in a real browser. Says whether it worked.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const read = await linkify(n.id);
        if (!read) return json({ error: "this note has no web address" }, 400);
        const ok = read.ok || await rescue(n.id, read.linkId, read.url);
        if (read.ok) { try { await embedAndFile(n.id, false); } catch (_) { /* search catches up on the next edit */ } }
        return json({ ok });
      }
      case "add_images": {
        // HOP-50 Add screenshot: pictures added to a saved note (shrunk to JPEG by the app), four per note at most,
        // not counting page screenshots. The tagger and the design read look again.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const [{ c }] = await sql`select count(*)::int as c from hopper.attachments where note_id = ${n.id} and image_role is null`;
        const uploads = uploadIds(b, user.email === "service");
        if (uploads.length) {
          const got = await attachUploads(n.id, uploads, Math.max(0, NOTE_IMAGES - c));
          if (got.kept) await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked and source = any(${OWN_CAPTURES}::text[])`;
          return json({ ok: true, added: got.kept, uploads: got, full: c >= NOTE_IMAGES || undefined });
        }
        const images = (Array.isArray(b.images) ? b.images : []).slice(0, Math.max(0, NOTE_IMAGES - c))
          .filter((im: any) => typeof im?.data === "string" && im.data.length < 4_000_000);
        if (!images.length) return json({ error: c >= 4 ? "this note already has four images" : "no image" }, 400);
        let added = 0;
        for (const im of images) {
          const bytes = Uint8Array.from(atob(im.data), (ch) => ch.charCodeAt(0));
          const hash = await bytesHash(bytes);
          if (await sameOnNote(n.id, hash)) continue;
          const path = `app/${n.id}/${hash.slice(0, 12)}.jpg`;
          const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
          if (error) continue;
          await sql`insert into hopper.attachments (note_id, storage_path, mime, width, height, content_sha256)
                    values (${n.id}, ${path}, 'image/jpeg', ${Number(im.width) || null}, ${Number(im.height) || null}, ${hash})`;
          added++;
        }
        if (added) await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked`;
        return json({ ok: true, added });
      }
      case "remove_image":
      case "replace_image": {
        // HOP-54: Keith's own pictures on a note (not page screenshots or figures) can be removed, or replaced by one
        // new picture (shrunk to JPEG by the app). Removed pictures go at once, with their design read; the tagger
        // looks again.
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const [old] = await sql`select id, storage_path, video_path, video_motion from hopper.attachments
                                where id = ${b.image_id ?? null} and note_id = ${n.id} and image_role is null`;
        if (!old) return json({ error: "that image isn't on this note" }, 404);
        if (b.action === "replace_image") {
          const im = b.image;
          if (typeof im?.data !== "string" || im.data.length >= 4_000_000) return json({ error: "no image" }, 400);
          const bytes = Uint8Array.from(atob(im.data), (ch) => ch.charCodeAt(0));
          const hash = await bytesHash(bytes);
          const same = await sameOnNote(n.id, hash);
          if (!same) {
            const path = `app/${n.id}/${hash.slice(0, 12)}.jpg`;
            const { error } = await storage.upload(path, bytes, { contentType: "image/jpeg", upsert: true });
            if (error) return json({ error: error.message }, 500);
            await sql`insert into hopper.attachments (note_id, storage_path, mime, width, height, content_sha256)
                      values (${n.id}, ${path}, 'image/jpeg', ${Number(im.width) || null}, ${Number(im.height) || null}, ${hash})`;
          } else if (same.id === old.id) return json({ ok: true, unchanged: true });
        }
        await sql`delete from hopper.attachments where id = ${old.id}`;
        // The file goes too, unless another row still points at it.
        const [{ c }] = await sql`select count(*)::int as c from hopper.attachments where storage_path = ${old.storage_path}`;
        if (old.storage_path && c === 0) await storage.remove([old.storage_path]);
        if (old.video_path) await storage.remove([old.video_path, ...sheetPaths(old)]);
        await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked`;
        return json({ ok: true });
      }
      case "unjoin": {
        // HOP-112 Undo: takes a joined share back off a note (pictures it added, or the link it added).
        const [n] = await sql`select id, is_locked, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || n.is_locked) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        const ids: string[] = Array.isArray(b.images) ? b.images.map(String).slice(0, NOTE_IMAGES) : [];
        if (ids.length) {
          const gone = await sql`delete from hopper.attachments where note_id = ${n.id} and image_role is null and id = any(${ids}::uuid[])
                                 returning storage_path`;
          for (const g of gone) {
            const [{ c }] = await sql`select count(*)::int as c from hopper.attachments where storage_path = ${g.storage_path}`;
            if (g.storage_path && c === 0) await storage.remove([g.storage_path]);
          }
        } else if (typeof b.url === "string" && b.url) {
          const [l] = await sql`delete from hopper.note_links where note_id = ${n.id} and url = ${b.url} returning page_title`;
          if (!l) return json({ error: "that link isn't on this note" }, 404);
          await sql`update hopper.notes set format = 'image', summary = null,
                      title = case when title = ${l.page_title ?? ""}::text or title = ${String(b.title ?? "")}::text then null else title end
                    where id = ${n.id}`;
          // A picture the link brought (HOP-50's first screen or the page's preview) goes with it.
          const brought = await sql`delete from hopper.attachments where note_id = ${n.id} and (storage_path like 'link/%' or original_file like 'rescue:%')
                                    returning storage_path`;
          for (const g of brought) if (g.storage_path) await storage.remove([g.storage_path]);
          try { await embedAndFile(n.id, false); } catch (_) { /* search catches up on the next edit */ }
        } else return json({ error: "nothing to undo" }, 400);
        await sql`update hopper.notes set tagged_at = null where id = ${n.id} and not is_locked`;
        return json({ ok: true });
      }
      case "relink": {
        // Repair a note saved before links were recognised: linkify, re-embed and file if it has no projects.
        const [n] = await sql`select id, source, deleted_at from hopper.notes where id = ${b.id}`;
        if (!n || !OWN_CAPTURES.includes(n.source)) return json({ error: "not available" }, 404);
        if (n.deleted_at) return IN_BIN();
        await linkify(n.id);
        const [{ c }] = await sql`select count(*)::int as c from hopper.note_projects where note_id = ${n.id}`;
        const filed = await embedAndFile(n.id, c === 0);
        return json({ ok: true, filed });
      }
      case "event": {
        // Silent navigation count (hopper.ui_events), for deciding where the project pills live, and (HOP-63)
        // which notes Keith opens. Searches are logged by the search action itself.
        const EVENTS = ["open", "pill", "sheet", "sheet_pick", "topic", "note_open"];
        if (!EVENTS.includes(b.event)) return json({ error: "bad event" }, 400);
        const device = b.device === "phone" || b.device === "desktop" ? b.device : null;
        const topic = typeof b.topic === "string" ? b.topic.slice(0, 80) : null;
        const noteId = typeof b.note_id === "string" && /^[0-9a-f-]{36}$/i.test(b.note_id) ? b.note_id : null;
        await sql`insert into hopper.ui_events (event, actor, project_id, topic, device, note_id)
                  values (${b.event}, 'keith', ${b.project_id ?? null}::uuid, ${topic}, ${device}, ${noteId}::uuid)`;
        return json({ ok: true });
      }
      default:
        return json({ error: "unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: String(e).slice(0, 300) }, 500);
  }
});
