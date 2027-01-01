// A study (HOP-73, 1 Jan 2027, Keith chose a kind of project): a design teardown opens as its brief, its questions with
// the references that answer each, the gaps where a saved page doesn't show what he wanted, and what was made from it.
// The questions are the project's sections, so filing, search and the phone's bar work as they do anywhere else.
export function createStudy({ $, el, icon, api, toast, plural, fmtDate, autosize, projIcon, openNote, openSection, openLook, openDelete, onCounts }) {
  let id = null, data = null, turn = 0, reading = false, missed = false, saving = null, briefId = null;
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
    if (r.finding) return [el("span", { class: "ref-mark" }, isOpen(r) ? "Not shown yet" : "Shown"), r.finding];
    if (!r.looking_for) return ["Open it and add why you saved it, and Hopper will check the page for that."];
    if (r.due) return [reading ? "Reading the saved page…" : missed ? "Couldn't read the saved page just now." : "Waiting to be read."];
    return ["Hopper hasn't read this one yet."];
  }
  const refCard = (r, first) => el("button", { type: "button", class: `ref${isOpen(r) ? " open" : ""}`, id: first ? `ref-${r.id}` : null, "data-id": r.id, onclick: () => openNote(r.id) },
    el("span", { class: "ref-pic" }, r.image ? el("img", { src: r.image, alt: "", loading: "lazy" }) : null),
    el("span", { class: "ref-txt" }, el("b", {}, r.title), r.looking_for ? el("span", { class: "ref-look" }, r.looking_for) : null,
      el("span", { class: "ref-found" }, ...found(r))));

  function render() {
    const s = data.study, refs = data.references, open = refs.filter(isOpen), seen = new Set();
    const card = (r) => { const first = !seen.has(r.id); seen.add(r.id); return refCard(r, first); };
    const block = (key, head, rs, none) => { const n = rs.filter(isOpen).length;
      return el("section", { class: "st-q", id: key }, el("div", { class: "st-qh" }, head,
          el("p", { class: "st-slug" }, [rs.length ? plural(rs.length, "reference") : "No references yet", n ? `${n} still open` : null].filter(Boolean).join(" · "))),
        rs.length ? el("div", { class: "st-refs" }, ...rs.map(card)) : el("p", { class: "muted st-none" }, none)); };
    const loose = refs.filter((r) => !r.questions.length);
    if (briefId !== s.id || document.activeElement !== brief) { brief.value = s.brief; briefId = s.id; }
    const typing = document.activeElement === brief, at = brief.selectionStart;
    $("study").replaceChildren(...[
      el("header", { class: "st-head" },
        el("div", {}, el("div", { class: "ph-top" }, el("button", { type: "button", class: "ph-look", "aria-label": "Ink and icon", title: "Ink and icon", onclick: openLook }, projIcon(s)), el("h2", {}, s.name),
            el("button", { type: "button", class: "icon-btn st-more", "aria-label": "Study options", title: "Delete study", onclick: openDelete }, icon("more"))),
          el("p", { class: "st-slug" }, ["Study", plural(refs.length, "reference"), plural(data.questions.length, "question")].join(" · ")), brief),
        open.length ? el("div", { class: "st-open" }, el("h3", {}, `${open.length} still open`),
          el("p", { class: "muted" }, "The saved page doesn't show what you wanted to see."),
          el("ul", {}, ...open.map((r) => el("li", {}, el("button", { type: "button", onclick: () => jump(`ref-${r.id}`) }, r.title))))) : null),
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
    if (typing) { brief.focus({ preventScroll: true }); brief.setSelectionRange(at, at); }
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
      return [...topics.map((t) => [t.name, `q-${t.section_id}`]), ["Made from it", "q-made"]]
        .map(([name, to]) => el("button", { type: "button", onclick: () => jump(to) }, name));
    },
  };
}
