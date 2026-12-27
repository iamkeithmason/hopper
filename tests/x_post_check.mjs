// X posts through fxtwitter, X's error page, and share wording that isn't Keith's own.
// Run: node --experimental-strip-types tests/x_post_check.mjs
import { fromFx, shareBlurb, xErrorPage } from "../supabase/functions/hopper-api/xpost.ts";
let bad = 0;
const same = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what, ok ? "" : JSON.stringify(got)); };
const author = { name: "Ann", screen_name: "ann" };
const p = fromFx({ text: "Hi", raw_text: { text: "Hi there\nline two" }, author, media: {
  photos: [{ type: "photo", url: "https://pbs.twimg.com/media/A1.jpg?name=orig" }], videos: [] } });
same([p.text, p.user, p.mediaDetails], ["Hi there\nline two", author, [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/A1.jpg?name=orig" }]], "words, author and photo");
const v = fromFx({ text: "", author, media: { all: [{ type: "video", url: "https://video.twimg.com/a/1.mp4", thumbnail_url: "https://pbs.twimg.com/amplify_video_thumb/1/img/a.jpg", duration: 25.133,
  formats: [{ url: "https://video.twimg.com/a/1.mp4", container: "mp4", bitrate: 2176000 }, { url: "https://video.twimg.com/a/1.m3u8", container: "m3u8" }] }] } });
same(v.mediaDetails[0].video_info, { duration_millis: 25133, variants: [
  { url: "https://video.twimg.com/a/1.mp4", bitrate: 2176000, content_type: "video/mp4" }, { url: "https://video.twimg.com/a/1.m3u8", bitrate: 0, content_type: "" }] }, "a clip's length and sizes");
const g = fromFx({ text: "", media: { videos: [{ type: "gif", url: "https://video.twimg.com/tweet_video/a.mp4", thumbnail_url: "https://pbs.twimg.com/tweet_video_thumb/a.jpg" }] } });
same([g.mediaDetails[0].type, g.mediaDetails[0].video_info.variants.length], ["animated_gif", 1], "a GIF with one address");
same([fromFx(null), fromFx({}), fromFx({ text: "", media: {} })], [null, null, null], "nothing to keep is null");
same([xErrorPage("X", null), xErrorPage(null, "body { -ms-overflow-style: scrollbar; }"), xErrorPage("Ann (@ann) on X", "Hello"), xErrorPage(undefined, undefined)], [true, true, false, false], "X's error page is told from a post");
same(["Take a look! 📌", "Take a look!", "", "Take a look at the kerning", "Fall of Gods"].map(shareBlurb), [true, true, false, false, false], "only the stock wording counts as a share blurb");
console.log(bad ? `\n${bad} failed` : "\nall passed"); process.exit(bad ? 1 : 0);
