// A study (HOP-73, 1 Jan 2027, Keith chose a kind of project): a design teardown opens as its brief, its questions with
// the references that answer each, the gaps where a saved page doesn't show what he wanted, and what was made from it.
// The questions are the project's sections, so filing, search and the phone's bar work as they do anywhere else.
export function createStudy({ $, el, icon, api, toast, plural, fmtDate, autosize, projIcon, openNote, openSection, openLook, openDelete, onCounts }) {
  let id = null, data = null, turn = 0, reading = false, missed = false, saving = null, briefId = null, edit = null;
  const KINDS = { "design-md": "Design file", doc: "Document", other: "Made by Claude" };
  const kindName = (k) => KINDS[k] || k.charAt(0).toUpperCase() + k.slice(1);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const jump = (to) => $(to)?.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "start" });
  const isOpen = (r) => r.shown === false;

  const brief = el("textarea", { class: "quiet st-brief", id: "st-brief", rows: 1, maxlength: 2000, "aria-label": "Brief", placeholder: "What is this study for?" });
  brief.addEventListener("input", () => { autosize(brief); clearTimeout(saving); saving = setTimeout(saveBrief, 900); });
  brief.addEventListener("blur", saveBrief);
  async function saveBrief() {
    clearTimeout(saving);
    const to = briefId, text = brief.value.trim();
    if (!to || !data || data.study.id !== to || text === data.study.brief.trim()) return;
    const was = data.study.brief;
    data.study.brief = text;
    try { await api({ action: "update_study", project_id: to, brief: text }); }
    catch (e) { if (data?.study.id === to) data.study.brief = was; toast(`The brief isn't saved yet: ${e.message}`); }
  }

  function found(r) {
    if (r.finding) return [el("span", { class: "ref-mark" }, `${isOpen(r) ? "Not shown yet" : "Shown"}${r.by === "keith" ? " · your words" : ""}`), r.finding];
    if (!r.looking_for) return ["Open it and add why you saved it, and Hopper will check the page for that."];
    if (r.due) return [reading ? "Reading the saved page…" : missed ? "Couldn't read the saved page just now." : "Waiting to be read."];
    return ["Hopper hasn't read this one yet."];
  }

  // Keith's own finding (HOP-123), edited where it stands. The fields are kept in `edit`, so a redraw while findings come
  // in, or a look at the note, doesn't lose what he has typed. A reference under two questions is edited in its first card.
  const editing = (r) => edit?.study === id && edit.id === r.id;
  function startEdit(r) {
    const mine = edit = { study: id, id: r.id, shown: r.shown, busy: false };
    const words = el("textarea", { rows: 3, maxlength: 400, "aria-label": `Finding for ${r.title}`, placeholder: "What does the page show?" });
    words.value = r.finding || "";
    const pick = (v, name) => el("button", { type: "button", "aria-pressed": String(mine.shown === v), onclick: (e) => { mine.shown = v;
      for (const x of e.currentTarget.parentNode.children) x.setAttribute("aria-pressed", String(x === e.currentTarget)); } }, name);
    const send = async (body, failed) => {
      if (mine.busy) return;
      mine.busy = true; mine.form.inert = true;
      try {
        const u = await api({ action: "set_finding", project_id: mine.study, id: r.id, ...body });
        if (edit === mine) edit = null;
        if (id !== mine.study) return;
        const now = data?.references.find((x) => x.id === r.id);
        if (now) { Object.assign(now, { finding: u.finding, shown: u.shown, by: u.by, due: false }); render(); pencil(r.id)?.focus({ preventScroll: true }); }
        load(); // brings the counts up to date, and has a finding handed back to Hopper drafted again
      } catch (e) { mine.busy = false; mine.form.inert = false; toast(`${failed}: ${e.message}`); }
    };
    const save = () => {
      const finding = words.value.trim();
      if (!finding) { toast("Write what the page shows"); words.focus(); return; }
      if (typeof mine.shown !== "boolean") { toast("Choose Shown or Not shown"); return; }
      send({ finding, shown: mine.shown }, "The finding isn't saved yet");
    };
    const cancel = () => { edit = null; render(); pencil(r.id)?.focus({ preventScroll: true }); };
    words.addEventListener("input", () => autosize(words));
    mine.words = words;
    mine.form = el("form", { class: "ref-form", onsubmit: (e) => { e.preventDefault(); save(); }, onkeydown: (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } } },
      el("div", { class: "seg", role: "group", "aria-label": "Does the page show it?" }, pick(true, "Shown"), pick(false, "Not shown")), words,
      el("div", { class: "ref-acts" }, el("button", { type: "submit", class: "primary" }, "Save"), el("button", { type: "button", class: "second", onclick: cancel }, "Cancel"),
        ...(r.by === "keith" ? [el("button", { type: "button", class: "ref-back", onclick: () => send({ finding: null }, "Couldn't hand it back") }, "Let Hopper write it")] : [])));
    render(); words.focus({ preventScroll: true }); mine.form.scrollIntoView({ block: "nearest" });
  }
  const pencil = (rid) => $(`ref-${rid}`)?.querySelector(".ref-edit");
  // The whole card opens the note, as its title does for the keyboard; the pencil and the form are the exceptions.
  const refCard = (r, first) => { const form = first && editing(r) ? edit.form : null;
    return el("div", { class: `ref${isOpen(r) ? " open" : ""}${form ? " editing" : ""}`, id: first ? `ref-${r.id}` : null, "data-id": r.id, onclick: (e) => { if (!e.target.closest(".ref-edit, .ref-form")) openNote(r.id); } },
      el("span", { class: "ref-pic" }, r.image ? el("img", { src: r.image, alt: "", loading: "lazy", style: r.image_w && r.image_h ? `aspect-ratio:${r.image_w}/${r.image_h}` : null }) : null),
      el("div", { class: "ref-txt" }, el("button", { type: "button", class: "ref-name" }, r.title), r.looking_for ? el("span", { class: "ref-look" }, r.looking_for) : null,
        form ? null : el("div", { class: "ref-found" }, el("span", {}, ...found(r)),
          first && !(r.due && reading) ? el("button", { type: "button", class: "icon-btn ref-edit", "aria-label": `Edit the finding for ${r.title}`, title: "Edit finding", onclick: () => startEdit(r) }, icon("edit")) : null)),
      form); };

  function render() {
    const s = data.study, refs = data.references, open = refs.filter(isOpen), seen = new Set();
    const card = (r) => { const first = !seen.has(r.id); seen.add(r.id); return refCard(r, first); };
    const block = (key, head, rs, none) => { const n = rs.filter(isOpen).length;
      return el("section", { class: "st-q", id: key }, el("div", { class: "st-qh" }, head,
          el("p", { class: "st-slug" }, [rs.length ? plural(rs.length, "reference") : "No references yet", n ? `${n} still open` : null].filter(Boolean).join(" · "))),
        rs.length ? el("div", { class: "st-refs" }, ...rs.map(card)) : el("p", { class: "muted st-none" }, none)); };
    const loose = refs.filter((r) => !r.questions.length);
    if (briefId !== s.id || document.activeElement !== brief) { brief.value = s.brief; briefId = s.id; }
    const field = [brief, edit?.words].find((x) => x && document.activeElement === x), at = field?.selectionStart, to = field?.selectionEnd;
    $("study").replaceChildren(...[
      el("header", { class: "st-head" },
        el("div", {}, el("div", { class: "ph-top" }, el("button", { type: "button", class: "ph-look", "aria-label": "Ink and icon", title: "Ink and icon", onclick: openLook }, projIcon(s)), el("h2", {}, s.name),
            el("button", { type: "button", class: "icon-btn st-more", "aria-label": "Study options", title: "Delete study", onclick: openDelete }, icon("more"))),
          el("p", { class: "st-slug" }, ["Study", plural(refs.length, "reference"), plural(data.questions.length, "question")].join(" · ")), brief),
        open.length ? el("div", { class: "st-open" }, el("h3", {}, `${open.length} still open`),
          el("p", { class: "muted" }, "The saved page doesn't show what you wanted to see."),
          el("ul", {}, ...open.map((r) => el("li", {}, el("button", { type: "button", onclick: () => jump(`ref-${r.id}`) }, r.title))))) : null),
      ...(data.comparisons || []).map(comparison),
      ...data.questions.map((q) => { const rs = refs.filter((r) => r.questions.includes(q.id));
        return block(`q-${q.id}`, el("h3", {}, el("button", { type: "button", class: "st-name", title: "Reword or delete", onclick: () => openSection({ section_id: q.id, name: q.name, notes: rs.length }) }, q.name)), rs,
          "File a note here from the note itself, or ask Claude to save one to this question."); }),
      loose.length ? block("q-loose", el("h3", {}, "Not under a question yet"), loose) : null,
      el("div", { class: "st-add" }, el("button", { type: "button", class: "chip-btn", id: "st-add-q", onclick: () => openSection(null) }, "+ Question")),
      el("section", { class: "st-q st-made", id: "q-made" }, el("div", { class: "st-qh" }, el("h3", {}, "Made from this study")),
        data.made.length ? el("div", { class: "st-outs" }, ...data.made.map((m) => el("a", { class: "st-out", href: m.url, target: "_blank", rel: "noopener" },
            el("span", { class: "st-slug" }, `${kindName(m.kind)} · ${fmtDate(m.at)}`), el("b", {}, m.title), ...[m.about ? el("span", { class: "muted" }, m.about) : null, m.notes ? el("span", { class: "muted" }, `Draws on ${plural(m.notes, "reference")}`) : null].filter(Boolean))))
          : el("p", { class: "muted st-none" }, "Decks, wireframes and briefs Claude makes from these references will be listed here.")),
    ].filter(Boolean));
    autosize(brief);
    if (edit?.study === id) autosize(edit.words);
    if (field?.isConnected) { field.focus({ preventScroll: true }); field.setSelectionRange(at, to); }
  }

  // How the references compare (HOP-75): Claude marks each page in a chat, hopper-api counts. Names jump to their reference.
  const shortName = (t) => t.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+home ?page$/i, "") || t;
  const MARKS = [["yes", "Yes"], ["no", "No"], ["unclear", "Can't tell"]];
  function comparison(c) {
    const name = new Map(data.references.map((r) => [r.id, shortName(r.title)])), base = c.baseline && name.get(c.baseline);
    const names = (ms) => ms.flatMap((m, i) => [i ? ", " : "", el("button", { type: "button", class: "cmp-ref", onclick: () => jump(`ref-${m.id}`) }, name.get(m.id))]);
    const row = (p) => el("div", { class: "cmp" }, el("span", { class: "cmp-n" }, `${p.yes} of ${p.of}`),
      el("div", {}, el("h4", {}, p.pattern),
        ...MARKS.map(([k, label]) => [label, p.marks.filter((m) => m.mark === k)]).filter(([, ms]) => ms.length).map(([label, ms]) => el("p", {}, el("b", {}, `${label}: `), ...names(ms))),
        ...(p.baseline ? [el("p", {}, el("b", {}, `${base}: `), `${MARKS.find(([k]) => k === p.baseline.mark)[1].toLowerCase()}. ${p.baseline.seen}`)] : []),
        el("details", {}, el("summary", {}, "What each page shows"), ...p.marks.map((m) => el("p", {}, el("b", {}, `${name.get(m.id)}: `), m.seen)))));
    return el("section", { class: "st-q st-cmp", id: `cmp-${c.id}` },
      el("div", { class: "st-qh" }, el("h3", {}, "How they compare"), el("p", { class: "st-slug" }, `${c.lens} · ${fmtDate(c.at)}`),
        ...(c.not_compared.length ? [el("p", { class: "muted cmp-new" }, `Not compared yet: ${c.not_compared.map((x) => name.get(x)).join(", ")}. Ask Claude to compare again.`)] : []),
        el("button", { type: "button", class: "cmp-off", onclick: () => removeComparison(c) }, "Remove")),
      el("div", {}, ...c.patterns.map(row)));
  }
  async function removeComparison(c) {
    if (!confirm(`Remove the comparison “${c.lens}”? The references stay.`)) return;
    const from = id;
    try { await api({ action: "delete_comparison", project_id: from, id: c.id }); }
    catch (e) { toast(`Couldn't remove it: ${e.message}`); return; }
    if (id !== from || !data) return;
    data.comparisons = data.comparisons.filter((x) => x.id !== c.id); render(); onCounts();
  }

  async function load() {
    const mine = ++turn, to = id;
    const ours = () => mine === turn && id === to;
    try {
      const r = await api({ action: "study", project_id: to });
      if (!ours()) return;
      data = r; missed = false; reading = r.references.some((x) => x.due);
      render(); onCounts();
      // The findings still missing, a dozen at a time; a round that settles nothing stops.
      while (reading) {
        const before = data.references.filter((x) => x.due).length, f = await api({ action: "study_findings", project_id: to });
        if (!ours()) return;
        data = { ...f, study: { ...f.study, brief: data.study.brief } };
        const left = f.references.filter((x) => x.due).length;
        reading = left > 0 && left < before && !f.failed; missed = left > 0 && !reading;
        render(); onCounts(f.references.filter(isOpen).length);
      }
    } catch (e) {
      if (!ours()) return;
      reading = false; missed = true;
      if (data) render(); else $("study").replaceChildren(el("p", { class: "muted center" }, `Couldn't open the study: ${e.message}`));
    }
  }
  return {
    show(p) {
      $("study").hidden = false; $("home").classList.add("in-study");
      if (id !== p) { saveBrief(); id = p; data = null; $("study").replaceChildren(el("p", { class: "muted center" }, "Opening the study…")); }
      load();
    },
    hide() { if (id) saveBrief(); id = null; turn++; $("study").hidden = true; $("home").classList.remove("in-study"); },
    refresh() { if (id) load(); },
    redraw(ink) { if (data) { Object.assign(data.study, ink); render(); } },
    chips(topics) {
      return [...(data?.comparisons || []).slice(0, 1).map((c) => ["How they compare", `cmp-${c.id}`]), ...topics.map((t) => [t.name, `q-${t.section_id}`]), ["Made from it", "q-made"]]
        .map(([name, to]) => el("button", { type: "button", onclick: () => jump(to) }, name));
    },
  };
}
