// Hopper service worker. Deployed from GitHub (iamkeithmason/hopper) via Vercel.
// Makes Hopper installable, lets Android list it as a share target, and lets it open with no signal (HOP-116).
//
// The app itself (page, script, styles, fonts, icons) goes to the network first, so a deploy shows at once; the last
// copy that loaded is kept and used when there's no signal, or when the network takes over 4 seconds to answer.
// The Supabase client from esm.sh is versioned in its address, so a kept copy is used first.
// Pictures from Hopper's storage are kept by their path (the signed token changes, the picture doesn't), so a note
// seen once shows its pictures offline, and a picture already on the phone isn't downloaded again.
//
// Shares arrive as POST /share (multipart, so images can come too). The worker parks any images in the
// "hopper-share" cache and redirects to GET /share with the text fields, where the page picks them up.
const SHELL = "hopper-shell-v1", PICS = "hopper-pics-v1", MAX_PICS = 600;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// The page asks for pictures to be forgotten (a locked note's) or for every kept thing to go (sign-out).
self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.forget) e.waitUntil(caches.open(PICS).then((c) => Promise.all(m.forget.map((u) => c.delete(picKey(u))))));
  if (m.forgetAll) e.waitUntil(Promise.all([caches.delete(PICS), caches.delete("hopper-data")]));
});

const picKey = (u) => { const x = new URL(u, self.location.href); return x.origin + x.pathname; };
const isPic = (u) => /\.supabase\.co$/.test(u.hostname) && /^\/storage\/v1\/(object|render\/image)\/(sign|public)\//.test(u.pathname);

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === "POST" && u.pathname === "/share") return e.respondWith(share(e));
  if (e.request.method !== "GET") return;
  if (isPic(u)) return e.respondWith(picture(e.request, u));
  if (u.hostname === "esm.sh") return e.respondWith(keptFirst(e.request));
  if (u.origin === self.location.origin && !u.pathname.startsWith("/api/")) return e.respondWith(networkFirst(e.request));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  // Every page address (/, /n/<id>, /share) is the same app page, kept once.
  const key = req.mode === "navigate" ? "/" : req.url.split("?")[0];
  const net = fetch(req).then((r) => { if (r.ok && r.type === "basic") cache.put(key, r.clone()); return r; });
  const kept = await cache.match(key);
  if (!kept) return net;
  const slow = new Promise((res) => setTimeout(() => res(null), 4000));
  try { return (await Promise.race([net, slow])) || kept; } catch { return kept; }
}

async function keptFirst(req) {
  const cache = await caches.open(SHELL);
  const kept = await cache.match(req.url);
  if (kept) return kept;
  const r = await fetch(req);
  if (r.ok) cache.put(req.url, r.clone());
  return r;
}

async function picture(req, u) {
  const cache = await caches.open(PICS), key = picKey(u.href);
  const kept = await cache.match(key);
  if (kept) return kept;
  try {
    // Fetched with CORS (storage allows it) so the kept copy is a plain response, not an opaque one.
    const r = await fetch(u.href, { mode: "cors", credentials: "omit" });
    if (r.ok) { await cache.put(key, r.clone()); trim(cache); }
    return r;
  } catch { return fetch(req); }
}
async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_PICS))) await cache.delete(k); // oldest first
}

async function share(e) {
  const q = new URLSearchParams();
  try {
    const f = await e.request.formData();
    for (const k of ["title", "text", "url"]) { const v = f.get(k); if (typeof v === "string" && v) q.set(k, v); }
    const files = f.getAll("images").filter((x) => x && typeof x !== "string" && String(x.type).startsWith("image/"));
    const cache = await caches.open("hopper-share");
    for (const k of await cache.keys()) await cache.delete(k);
    let i = 0;
    for (const file of files.slice(0, 4)) {
      await cache.put(`/shared-image/${i++}`, new Response(file, { headers: { "content-type": file.type } }));
    }
    if (i) q.set("images", String(i));
  } catch (_) { /* fall through with whatever was read */ }
  return Response.redirect(`/share?${q}`, 303);
}
