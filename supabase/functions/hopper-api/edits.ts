// Claude's edits to a saved note (HOP-119): working out what an edit changes, and whether it can still be undone.
// Pure, no database: hopper-api writes the result and hopper-mcp uses versionOf. Checked by tests/edits_check.mjs.

export type Words = { title: string | null; body: string | null; why_saved: string | null };
export type Field = keyof Words;
export type Ask = {
  title?: unknown; text?: unknown; why_saved?: unknown; append?: unknown;
  replace?: unknown; // [{ find, with, all? }]
};
export type Change = { before: string | null; after: string | null };
export type Changes = Partial<Record<Field, Change>>;

export const BODY_MAX = 200_000, TITLE_MAX = 300, WHY_MAX = 2000, REPLACE_MAX = 50;
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

// A short fingerprint of a note's words. get_note gives it out and an edit hands it back, so an edit made from an old
// reading is refused. Pinning, ticking or filing the note doesn't change it.
export async function versionOf(n: Words): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([n.title ?? "", n.body ?? "", n.why_saved ?? ""])));
  return [...new Uint8Array(d)].slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function applyEdit(n: Words, ask: Ask, checklist = false): { error: string } | { changes: Changes } {
  const given = (k: keyof Ask) => ask[k] !== undefined && ask[k] !== null;
  for (const k of ["title", "text", "why_saved", "append"] as const) {
    if (given(k) && typeof ask[k] !== "string") return { error: `${k} must be text.` };
  }
  const ways = (["text", "replace", "append"] as const).filter(given);
  if (!ways.length && !given("title") && !given("why_saved")) return { error: "Say what to change: title, text, replace, append or why_saved." };
  if (given("text") && ways.length > 1) return { error: "Give text on its own (it replaces everything), or replace and append, not both." };
  if (ways.length && checklist) return { error: "This note is a checklist, and its items can't be edited from here. Its title and why_saved can; Keith edits the items in the app." };

  const next: Words = { title: n.title, body: n.body, why_saved: n.why_saved };
  if (given("title")) next.title = clean(ask.title)?.trim() ?? null;
  if (given("why_saved")) next.why_saved = clean(ask.why_saved)?.trim() ?? null;
  if (given("text")) next.body = clean(ask.text);
  if (given("replace")) {
    if (!Array.isArray(ask.replace) || !ask.replace.length) return { error: "replace must be a list of { find, with }." };
    if (ask.replace.length > REPLACE_MAX) return { error: `At most ${REPLACE_MAX} replacements a call.` };
    let body = n.body ?? "";
    for (const [i, r] of (ask.replace as any[]).entries()) {
      const at = `Replacement ${i + 1}`;
      if (typeof r?.find !== "string" || !r.find || typeof r?.with !== "string") return { error: `${at} needs find and with, both text. Nothing was changed.` };
      const parts = body.split(r.find);
      if (parts.length === 1) return { error: `${at}: those words aren't in the note's text. Copy them exactly from get_note. Nothing was changed.` };
      if (parts.length > 2 && r.all !== true) return { error: `${at}: those words appear ${parts.length - 1} times. Give a longer piece, or all: true. Nothing was changed.` };
      body = parts.join(r.with);
    }
    next.body = clean(body);
  }
  if (given("append")) {
    const add = clean(ask.append)?.trim();
    if (!add) return { error: "append is empty." };
    next.body = next.body ? `${next.body.trimEnd()}\n\n${add}` : add;
  }
  if (n.body?.trim() && !next.body) return { error: "That would leave the note with no text. Claude can't empty a note." };
  if ((next.title ?? "").length > TITLE_MAX) return { error: `A title is up to ${TITLE_MAX} characters.` };
  if ((next.why_saved ?? "").length > WHY_MAX) return { error: `why_saved is up to ${WHY_MAX} characters.` };
  if ((next.body ?? "").length > BODY_MAX) return { error: `A note's text is up to ${BODY_MAX} characters.` };

  const changes: Changes = {};
  for (const f of ["title", "body", "why_saved"] as const) {
    if ((n[f] ?? "") !== (next[f] ?? "")) changes[f] = { before: n[f] ?? null, after: next[f] };
  }
  return { changes };
}

// An edit can be undone while every field it changed still reads as it left it. Once someone has written over one,
// putting the old words back would lose theirs.
export const canUndo = (n: Words, c: Changes) => (Object.entries(c) as [Field, Change][]).every(([f, x]) => (n[f] ?? "") === (x.after ?? ""));

// A changed field for Claude to show Keith: short ones whole, long ones only around what changed.
export function excerpt(c: Change, around = 120): Change {
  const a = c.before ?? "", b = c.after ?? "";
  if (a.length <= 600 && b.length <= 600) return c;
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const cut = (t: string) => {
    const from = Math.max(0, s - around), to = Math.min(t.length, t.length - e + around);
    const mid = t.slice(from, to);
    return `${from ? "…" : ""}${mid.length > 1500 ? `${mid.slice(0, 1500)}…` : mid}${to < t.length && mid.length <= 1500 ? "…" : ""}`;
  };
  return { before: c.before === null ? null : cut(a), after: c.after === null ? null : cut(b) };
}
