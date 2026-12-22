// Hopper extension (HOP-8): background service worker.
// Every save goes to the hopper-clip function with the capture-only token from Options; hopper-clip passes it
// to hopper-api, which links, embeds, files and tags the note exactly as for captures from the app.
// Images (right-click, hover button, screenshots) are shrunk here to JPEG, at most 1600px on the long side.

const ENDPOINT = "https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/hopper-clip";
const MAX_SIDE = 1600;

async function token() {
  const { token } = await chrome.storage.local.get("token");
  if (!token) throw new Error("Add your capture token in the extension's Options first.");
  return token;
}

async function call(body) {
  // "endpoint" in storage is only for automated tests (a local stand-in for Hopper).
  const { endpoint } = await chrome.storage.local.get("endpoint");
  const r = await fetch(endpoint || ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${await token()}` },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Hopper said ${r.status}`);
  return j;
}

function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Any image blob to { data (base64 JPEG), width, height }, shrunk to MAX_SIDE, on white for transparent images.
async function toJpeg(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return { data: b64(await out.arrayBuffer()), width: w, height: h };
}

async function imageFromUrl(src) {
  const r = await fetch(src, { credentials: "include" });
  if (!r.ok) throw new Error(`Couldn't load the image (${r.status}).`);
  return toJpeg(await r.blob());
}

async function screenshot(windowId, tabId) {
  // The hover Save button is Hopper's, not the page's, so it steps out of the picture. Pages without it just don't answer.
  if (tabId != null) await chrome.tabs.sendMessage(tabId, { type: "hideButton" }).catch(() => {});
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  return toJpeg(await (await fetch(dataUrl)).blob());
}

// One clock per tab: the last save's own tidy-up mustn't wipe what this one has to say.
const flashes = new Map();
async function flash(tabId, ok, message) {
  if (tabId == null) return;
  clearTimeout(flashes.get(tabId));
  await chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? "#3f7d4e" : "#b3412e" });
  await chrome.action.setBadgeText({ tabId, text: ok ? "✓" : "!" });
  await chrome.action.setTitle({ tabId, title: ok ? "Saved to Hopper" : `Not saved: ${message}` });
  flashes.set(tabId, setTimeout(() => {
    flashes.delete(tabId);
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
    chrome.action.setTitle({ tabId, title: "Save to Hopper (Alt+Shift+H)" }).catch(() => {});
  }, ok ? 2500 : 8000));
}

// HOP-61: on a YouTube video, read the transcript off the page itself (the description's "Show transcript" panel), as
// Keith sees it, so Hopper can summarise what the video says. Runs in the page; best-effort: "" when there is none.
const VIDEO_PAGE = /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts|live)/;

async function youtubeTranscript(tabId, url) {
  if (tabId == null || !VIDEO_PAGE.test(url || "")) return "";
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId }, world: "MAIN",
      func: async () => {
        const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
        // One element per line, old panel and new; within a line, its text node (YouTube renames these classes).
        const read = () => [...document.querySelectorAll("ytd-transcript-segment-renderer, transcript-segment-view-model")].map((s) =>
          (s.querySelector(".segment-text, .ytAttributedStringHost, .yt-core-attributed-string") || s).textContent.replace(/\s+/g, " ").trim())
          .filter(Boolean);
        let lines = read();
        if (!lines.length) {
          document.querySelector("#description-inline-expander #expand, tp-yt-paper-button#expand")?.click();
          await wait(400);
          const button = document.querySelector("ytd-video-description-transcript-section-renderer button")
            || [...document.querySelectorAll("button")].find((b) => /transcript/i.test(b.getAttribute("aria-label") || b.textContent || ""));
          if (!button) return "";
          button.click();
          for (let i = 0; i < 20 && !lines.length; i++) { await wait(300); lines = read(); }
          await wait(1000); // long transcripts fill in a beat after the first lines
          lines = read();
        }
        return lines.join("\n").slice(0, 400000);
      },
    });
    return typeof r?.result === "string" ? r.result : "";
  } catch (_) {
    return ""; // the page wouldn't run the script: save without a transcript
  }
}

// HOP-66: the page's text as Keith sees it, signed in, so login-walled pages (X, Substack, LinkedIn) keep their words.
// Takes the first <article> when it holds real text (a post, an essay), else <main>, else the whole body. Skipped on
// YouTube, where the transcript does this job. Best-effort: "" when the page won't run the script.
async function pageText(tabId, url) {
  if (tabId == null || VIDEO_PAGE.test(url || "") || !/^https?:/.test(url || "")) return "";
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const text = (el) => (el?.innerText || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
        const article = text(document.querySelector("article"));
        const best = article.length >= 200 ? article : text(document.querySelector("main, [role=main]")) || text(document.body);
        return best.slice(0, 100000);
      },
    });
    return typeof r?.result === "string" ? r.result : "";
  } catch (_) {
    return "";
  }
}

// Saves an image by its address. If the site won't hand the image over, saves the image's address as a link.
async function saveImage({ src, pageUrl, title, note }) {
  try {
    const img = await imageFromUrl(src);
    return await call({ action: "capture", title, url: pageUrl, note, images: [img] });
  } catch (e) {
    if (String(e.message).startsWith("Add your capture token")) throw e;
    return await call({ action: "capture", title, url: src, note: [note, `Image from ${pageUrl}`].filter(Boolean).join("\n") });
  }
}

// HOP-45: the page as it looks now, saved as a picture with its address: the visible part only. Taken in this browser, so
// pages behind a sign-in work. The right-click item and Alt+Shift+S both land here; the picture is taken before anything
// else, so it shows what was on screen when asked.
async function saveScreenshot(tab) {
  if (!/^https?:/.test(tab?.url || "")) throw new Error("Only web pages can be saved.");
  const images = [await screenshot(tab.windowId, tab.id)];
  return call({ action: "capture", title: tab.title || undefined, url: tab.url, images, transcript: (await youtubeTranscript(tab.id, tab.url)) || undefined,
    page_text: (await pageText(tab.id, tab.url)) || undefined });
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "screenshot") return;
  if (tab?.id == null) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  try {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "…" });
    await saveScreenshot(tab);
    await flash(tab.id, true);
  } catch (e) { await flash(tab?.id, false, e.message); }
});

const MENUS = [
  { id: "page", title: "Save page to Hopper", contexts: ["page"] },
  { id: "shot", title: "Save screenshot of this view (Alt+Shift+S)", contexts: ["page", "image", "selection", "link", "video", "action"] },
  { id: "image", title: "Save image to Hopper", contexts: ["image"] },
  { id: "selection", title: "Save quote to Hopper", contexts: ["selection"] },
  { id: "link", title: "Save link to Hopper", contexts: ["link"] },
];

chrome.runtime.onInstalled.addListener(async (details) => {
  await chrome.contextMenus.removeAll();
  for (const m of MENUS) chrome.contextMenus.create(m);
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const title = tab?.title || undefined;
  const pageUrl = info.pageUrl || tab?.url;
  try {
    if (info.menuItemId === "page") await call({ action: "capture", title, url: pageUrl, transcript: (await youtubeTranscript(tab?.id, pageUrl)) || undefined,
      page_text: (await pageText(tab?.id, pageUrl)) || undefined });
    else if (info.menuItemId === "shot") await saveScreenshot(tab);
    else if (info.menuItemId === "image") await saveImage({ src: info.srcUrl, pageUrl, title });
    else if (info.menuItemId === "selection") await call({ action: "capture", title, url: pageUrl, text: info.selectionText });
    else if (info.menuItemId === "link") await call({ action: "capture", url: info.linkUrl, note: `Found on ${title || pageUrl}` });
    await flash(tab?.id, true);
  } catch (e) {
    await flash(tab?.id, false, e.message);
  }
});

// Messages from the popup, the hover Save button and Options.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === "ping") return call({ action: "ping" });
    if (msg.type === "savePage") {
      const images = msg.screenshot ? [await screenshot(msg.windowId, msg.tabId)] : undefined;
      const transcript = await youtubeTranscript(msg.tabId, msg.url);
      const page_text = await pageText(msg.tabId, msg.url);
      return call({ action: "capture", title: msg.title, url: msg.url, text: msg.text || undefined, note: msg.note || undefined, lock: !!msg.lock, images,
        transcript: transcript || undefined, page_text: page_text || undefined });
    }
    if (msg.type === "saveImage") {
      const r = await saveImage({ src: msg.src, pageUrl: msg.pageUrl, title: msg.title });
      await flash(sender.tab?.id, true);
      return r;
    }
    throw new Error("unknown message");
  })().then((r) => reply({ ok: true, result: r }), (e) => reply({ ok: false, error: e.message }));
  return true; // keeps the channel open for the async reply
});
