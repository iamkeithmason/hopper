// X posts read through fxtwitter (api.fxtwitter.com: free, no key, the service behind fxtwitter.com link previews).
// X's own embed service refuses everyone without a signed request since 18 Dec 2026, so this is the second source.
// Pure helpers, tested by tests/x_post_check.mjs.

// The post in the shape X's embed service used to give (text, user, mediaDetails), so one reader handles both.
export function fromFx(t: any): any | null {
  if (!t || typeof t !== "object") return null;
  const raw = typeof t.raw_text?.text === "string" ? t.raw_text.text : typeof t.text === "string" ? t.text : "";
  const all: any[] = Array.isArray(t.media?.all) ? t.media.all
    : [...(Array.isArray(t.media?.photos) ? t.media.photos : []), ...(Array.isArray(t.media?.videos) ? t.media.videos : [])];
  const mediaDetails = all.map((m: any) => {
    if (m?.type === "video" || m?.type === "gif") {
      if (typeof m.thumbnail_url !== "string") return null;
      const seconds = Number(m.duration) || 0;
      const forms: any[] = Array.isArray(m.formats) && m.formats.length ? m.formats : Array.isArray(m.variants) ? m.variants : [];
      const variants = forms.map((f: any) => ({ url: f?.url, bitrate: Number(f?.bitrate) || 0,
        content_type: f?.content_type ?? (f?.container === "mp4" || /\.mp4(\?|$)/.test(String(f?.url)) ? "video/mp4" : "") }));
      // With no list of sizes there is one address, its size unknown: keepClips still stops at CLIP_MAX.
      if (!variants.length && typeof m.url === "string") variants.push({ url: m.url, bitrate: 0, content_type: "video/mp4" });
      return { type: m.type === "gif" ? "animated_gif" : "video", media_url_https: m.thumbnail_url,
        video_info: { duration_millis: seconds ? Math.round(seconds * 1000) : null, variants } };
    }
    return typeof m?.url === "string" && (!m.type || m.type === "photo") ? { type: "photo", media_url_https: m.url } : null;
  }).filter(Boolean);
  if (!raw && !mediaDetails.length) return null;
  return { text: raw, whole: true, user: { name: t.author?.name, screen_name: t.author?.screen_name }, mediaDetails };
}

// What x.com answers a reader that isn't signed in: an error page titled "X" whose first words are its stylesheet.
export const xErrorPage = (title?: string | null, text?: string | null) =>
  /^\s*(x|x \/ \?|twitter)\s*$/i.test(title ?? "") || /^\s*body\s*\{|\.errorContainer/.test(text ?? "");

// Words an app adds to every share, not Keith's own: they don't make a link a new save.
export const shareBlurb = (text?: string | null) => /^\s*take a look!?(\p{Extended_Pictographic}|\uFE0F|\s)*$/iu.test(text ?? "");
