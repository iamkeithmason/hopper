// The Library's free typefaces (HOP-121 stage 4, 26 Dec 2026): 119 to use, free lookalikes for the paid ones Keith's
// saves are set in, and where to find more. Keith approved the look on the third mock-up (25 Dec).
// Every licence was read from Google Fonts' own files, and all of them allow commercial work. The specimens are Latin
// subsets kept in /faces, fetched only when one is on screen. Lookalikes are a judgement by build and proportion.

// By style: name, feels (a letter each, below), who drew it, and its licence where that isn't the Open Font License.
const LETTER = { O: "Old-world", C: "Crafted", W: "Warm", Q: "Quiet", S: "Scholarly", R: "Refined", B: "Confident", P: "Playful", X: "Precise", M: "Mystical" };
const LIST = {
  oldstyle: [
    ["Fraunces", "WCO", "Undercase Type"],
    ["EB Garamond", "OWSR", "Georg Duffner"],
    ["Cormorant Garamond", "OWSR", "Christian Thalmann"],
    ["IM Fell DW Pica", "OCS", "Igino Marini"],
    ["Sorts Mill Goudy", "OSW", "Barry Schwartz"],
    ["Alegreya", "OWS", "Juan Pablo del Peral"],
    ["Libre Caslon Text", "OSW", "Pablo Impallari"],
    ["Crimson Text", "SQ", "Sebastian Kosch"],
    ["Caudex", "OCS", "Nidud"],
    ["IM Fell English", "OCS", "Igino Marini"],
  ],
  transitional: [
    ["Libre Baskerville", "OS", "Impallari Type"],
    ["Source Serif 4", "SQ", "Frank Grießhammer"],
    ["Merriweather", "WQS", "Sorkin Type"],
    ["Spectral", "SRQ", "Production Type"],
    ["Lora", "WS", "Cyreal"],
    ["Newsreader", "SR", "Production Type"],
    ["PT Serif", "WS", "ParaType"],
    ["Noto Serif", "SQ", "Google"],
    ["Redaction", "SO", "MCKL"],
  ],
  didone: [
    ["Playfair Display", "RWO", "Claus Eggers Sørensen"],
    ["Bodoni Moda", "RO", "Owen Earl"],
    ["Abril Fatface", "BO", "TypeTogether"],
    ["Instrument Serif", "RQ", "Rodrigo Fuenzalida"],
    ["Gloock", "RB", "Duarte Pinto"],
    ["Italiana", "RQ", "Santiago Orozco"],
    ["DM Serif Display", "RB", "Colophon Foundry"],
  ],
  slab: [
    ["Zilla Slab", "CX", "Typotheque"],
    ["Josefin Slab", "OR", "Santiago Orozco"],
    ["Roboto Slab", "XQ", "Christian Robertson", "Apache 2.0"],
    ["Arvo", "BC", "Anton Koovit"],
    ["Bitter", "WS", "Sol Matas"],
    ["Alfa Slab One", "BC", "JM Solé"],
  ],
  grotesque: [
    ["Inter", "QX", "Rasmus Andersson"],
    ["Work Sans", "QW", "Wei Huang"],
    ["Public Sans", "QX", "USWDS"],
    ["Space Grotesk", "XB", "Florian Karsten"],
    ["Bricolage Grotesque", "BC", "Mathieu Triay"],
    ["Geist", "QX", "Andrés Briganti"],
    ["Roboto", "QX", "Christian Robertson"],
    ["Hanken Grotesk", "QX", "Alfredo Marco Pradil"],
    ["Archivo", "BX", "Omnibus-Type"],
    ["Libre Franklin", "QW", "Impallari Type"],
    ["Mona Sans", "XB", "Tobias Bjerrome Ahlin"],
    ["Instrument Sans", "QX", "Rodrigo Fuenzalida"],
  ],
  geometric: [
    ["Figtree", "QW", "Erik Kennedy"],
    ["Jost", "XQ", "Owen Earl"],
    ["Poppins", "QW", "Indian Type Foundry"],
    ["DM Sans", "QX", "Colophon Foundry"],
    ["Montserrat", "BX", "Julieta Ulanovsky"],
    ["Outfit", "QX", "Smartsheet Inc"],
    ["Plus Jakarta Sans", "QW", "Tokotype"],
    ["Urbanist", "QX", "Corey Hu"],
    ["Raleway", "RQ", "Matt McInerney"],
    ["Josefin Sans", "OR", "Santiago Orozco"],
    ["Manrope", "QX", "Mikhail Sharanda"],
    ["Lexend", "WQ", "Bonnie Shaver-Troup"],
    ["Clarity City", "QX", "VMware"],
  ],
  humanist: [
    ["Balsamiq Sans", "PC", "Michael Angeles"],
    ["Fira Sans", "QX", "Carrois Apostrophe"],
    ["Source Sans 3", "QX", "Paul D. Hunt"],
    ["Cabin", "WQ", "Impallari Type"],
    ["Open Sans", "Q", "Steve Matteson"],
    ["Nunito Sans", "QW", "Vernon Adams"],
    ["Google Sans", "QX", "Google"],
  ],
  rounded: [
    ["Fredoka", "PW", "Milena Brandão"],
    ["Nunito", "WQ", "Vernon Adams"],
    ["Bagel Fat One", "PB", "Kyungwon Kim"],
    ["Varela Round", "QW", "Joe Prince"],
    ["Lilita One", "PBC", "Juan Montoreano"],
    ["Poetsen One", "PB", "Rodrigo Fuenzalida"],
  ],
  wide: [
    ["Oswald", "B", "Vernon Adams"],
    ["Bebas Neue", "B", "Ryoichi Tsunekawa"],
    ["League Gothic", "BO", "Tyler Finck"],
    ["Michroma", "X", "Vernon Adams"],
    ["Syne", "BP", "Bonjour Monde"],
    ["Barlow Condensed", "XB", "Jeremy Tribby"],
    ["Big Shoulders", "B", "Patric King"],
  ],
  uncial: [
    ["Uncial Antiqua", "OCM", "Astigmatic"],
    ["Almendra", "OMC", "Ana Sanfelippo"],
    ["MedievalSharp", "OCM", "Wojciech Kalinowski"],
    ["Macondo", "OM", "John Vargas Beltrán"],
    ["Metamorphous", "OCM", "James Grieshaber"],
    ["Eagle Lake", "OCRM", "Astigmatic"],
  ],
  blackletter: [
    ["UnifrakturMaguntia", "OCS", "j. \\'mach\\' wust"],
    ["UnifrakturCook", "OB", "j. \\'mach\\' wust"],
    ["Pirata One", "OBC", "Rodrigo Fuenzalida"],
    ["Grenze Gotisch", "OCB", "Omnibus-Type"],
    ["Jacquard 24", "OMC", "Sarah Cadigan-Fried"],
    ["Texturina", "OCM", "Guillermo Torres"],
  ],
  inscriptional: [
    ["Cinzel", "OR", "Natanael Gama"],
    ["Marcellus", "ORQ", "Astigmatic"],
    ["Forum", "ORQ", "Denis Masharov"],
    ["Philosopher", "MWS", "Jovanny Lemonad"],
    ["Cormorant SC", "OR", "Christian Thalmann"],
  ],
  nouveau: [
    ["Amarante", "OCM", "Karolina Lach"],
    ["Aubrey", "OP", "Cyreal"],
    ["Federo", "OC", "Cyreal"],
    ["Glass Antiqua", "OC", "Denis Masharov"],
    ["Elsie", "RW", "Alejandro Inler"],
  ],
  script: [
    ["Caveat", "CWP", "Impallari Type"],
    ["Kaushan Script", "BC", "Impallari Type"],
    ["Homemade Apple", "CW", "Font Diner", "Apache 2.0"],
    ["Dancing Script", "PW", "Impallari Type"],
    ["Reenie Beanie", "CP", "James Grieshaber"],
    ["Pinyon Script", "RO", "Nicole Fally"],
    ["Kalam", "CWP", "Indian Type Foundry"],
  ],
  mono: [
    ["IBM Plex Mono", "XQ", "Mike Abbink"],
    ["JetBrains Mono", "X", "JetBrains"],
    ["Courier Prime", "OQ", "Alan Dague-Greene"],
    ["Special Elite", "OC", "Astigmatic", "Apache 2.0"],
    ["Space Mono", "X", "Colophon Foundry"],
    ["Cutive Mono", "OS", "Vernon Adams"],
    ["Geist Mono", "X", "Andrés Briganti"],
    ["Source Code Pro", "XQ", "Paul D. Hunt"],
  ],
  pixel: [
    ["VT323", "XP", "Peter Hull"],
    ["Press Start 2P", "PB", "CodeMan38"],
    ["Silkscreen", "PX", "Jason Kottke"],
    ["Pixelify Sans", "P", "Stefie Justprince"],
    ["Jersey 10", "BP", "Sarah Cadigan-Fried"],
  ],};
const slug = (name) => name.toLowerCase().replace(/ /g, "-");
export const FREE = Object.entries(LIST).flatMap(([style, faces]) => faces.map(([name, feels, by, licence = "Open Font License"]) =>
  ({ name, style, by, licence, feels: [...feels].map((x) => LETTER[x]), family: `free-${slug(name)}`, file: `/faces/${slug(name)}.woff2`, url: `https://fonts.google.com/specimen/${name.replace(/ /g, "+")}` })));
const freeOf = (name) => FREE.find((f) => f.name === name);

// Typefaces that aren't in the list above: what they cost, where that was seen, and free ones like them, closest first.
const PAID = "Paid", TRY = "Paid for client work, free to try", UNKNOWN = "No licence found, so treat it as paid", own = (who) => `${who}'s own, not sold`;
const myfonts = (x) => `https://www.myfonts.com/collections/${x}`;
export const OTHERS = {
  "ABC Diatype": [PAID, "https://abcdinamo.com/news/typeface-release-abc-diatype", ["Hanken Grotesk", "Inter"]],
  "Adelle Sans": [PAID, myfonts("adelle-sans-font-typetogether"), ["Source Sans 3", "Cabin"]],
  "Adobe Clean": [own("Adobe"), null, ["Source Sans 3", "Open Sans"]],
  "Aeonik": [PAID, "https://cotypefoundry.com/our-fonts/aeonik", ["Manrope", "DM Sans"]],
  "Airbnb Cereal": [own("Airbnb"), null, ["Figtree", "Nunito Sans"]],
  "Aktiv Grotesk": [PAID, "https://daltonmaag.com/aktiv-grotesk", ["Inter", "Roboto"]],
  "Albertus Nova": [PAID, myfonts("albertus-nova-font-monotype-imaging"), ["Marcellus", "Forum"]],
  "Apothecary Serif": [PAID, "https://fontspring.com/fonts/nicky-laatz/apothecary-serif", ["IM Fell DW Pica", "Caudex"]],
  "Ariana Pro": [PAID, "https://fontspring.com/fonts/mostardesign/ariana-pro", ["Outfit", "Figtree"]],
  "Avenir Next": [PAID, myfonts("avenir-next-pro-font-linotype"), ["Nunito Sans", "Montserrat"]],
  "Avenir Next Condensed": [PAID, myfonts("avenir-next-pro-font-linotype"), ["Barlow Condensed"]],
  "Biotif": [PAID, "https://fontspring.com/fonts/degarism-studio/biotif", ["DM Sans", "Manrope"]],
  "Caecilia": [PAID, null, ["Roboto Slab", "Merriweather"]],
  "Carolingia": ["Listed as freeware. Confirm before client work", "https://www.fontspace.com/carolingia-font-f9659", ["Eagle Lake", "Almendra"]],
  "Caslon Antique": [PAID, "https://fontspring.com/fonts/fonthaus/caslon-antique", ["IM Fell DW Pica", "Libre Caslon Text"]],
  "Costa": [UNKNOWN, null, ["Fredoka", "Lilita One"]],
  "Duolingo Sans": [own("Duolingo"), null, ["Nunito", "Varela Round"]],
  "Effra": [PAID, "https://daltonmaag.com/library/effra", ["Source Sans 3", "Open Sans"]],
  "Elza": [PAID, "https://fontstand.com/fonts/elza", ["Figtree", "Plus Jakarta Sans"]],
  "FF DIN Round": [PAID, myfonts("ff-din-round-font-fontfont/"), ["Nunito", "Varela Round"]],
  "FS Benjamin": [PAID, myfonts("fs-benjamin-font-fontsmith"), ["Philosopher", "Marcellus"]],
  "Futura": [PAID, "https://myfonts.com/fonts/mti/futura-now", ["Jost", "Josefin Sans"]],
  "Gilroy": [PAID, "https://myfonts.com/fonts/radomir-tinkov/gilroy", ["Outfit", "Urbanist"]],
  "Gotham": [PAID, "https://www.typography.com/fonts/gotham/inside/gotham-narrow/", ["Montserrat", "Raleway", "Poppins"]],
  "Graphik": [PAID, null, ["Inter", "Public Sans"]],
  "GT Walsheim": [PAID, "https://www.grillitype.com/font/gt-walsheim", ["Figtree", "Poppins"]],
  "Helvetica Neue": [PAID, null, ["Inter", "Roboto", "Work Sans"]],
  "Kent": [UNKNOWN, null, ["Uncial Antiqua", "Metamorphous"]],
  "Legendarium": [UNKNOWN, null, ["Eagle Lake", "Almendra"]],
  "Mabry": [PAID, myfonts("mabry-font-colophon-foundry"), ["Bricolage Grotesque", "Space Grotesk"]],
  "Morris Gotisch": ["Historic metal type", null, ["Texturina", "UnifrakturMaguntia"]],
  "Netflix Sans": [own("Netflix"), null, ["Figtree", "Montserrat"]],
  "PP Neue Machina": [TRY, "https://pangrampangram.com/faq", ["Space Grotesk", "Michroma"]],
  "PP Neue Montreal": [TRY, "https://pangrampangram.com/products/neue-montreal", ["Instrument Sans", "Hanken Grotesk"]],
  "Proxima Nova": [PAID, "https://www.marksimonson.com/fonts/view/proxima-nova", ["Figtree", "Montserrat"]],
  "SF Pro": ["For mock-ups of Apple apps only", "https://developer.apple.com/fonts/", ["Inter", "Public Sans"]],
  "Silva Display": [PAID, "https://www.fontspring.com/fonts/blackletra/silva-display", ["Playfair Display", "DM Serif Display"]],
  "Söhne": [PAID, "https://klim.co.nz/licences", ["Inter", "Hanken Grotesk"]],
  "Switzer": ["Free for commercial work, from Fontshare", "https://www.fontshare.com", ["Inter", "Hanken Grotesk"]],
  "Therist": [UNKNOWN, null, ["Elsie", "Playfair Display"]],
  "Thornfield": [PAID, myfonts("thornfield-font-lettramina-studio/"), ["Instrument Serif", "Bodoni Moda"]],
  "Tiempos Text": [PAID, "https://klim.co.nz/licences", ["Source Serif 4", "Newsreader"]],
  "Tolkienesque": [PAID, "https://www.mikeafford.com/?p=2805", ["Eagle Lake", "Almendra"]],
  "Usual": [PAID, "https://www.fontspring.com/fonts/rui-abreu/usual", ["Work Sans", "Public Sans"]],
  "Workman": [UNKNOWN, null, ["IM Fell DW Pica", "Caudex"]],
};
const REPOS = [
  ["Google Fonts", "https://fonts.google.com", "The biggest. Nearly all Open Font License: use it anywhere, client work included."],
  ["Fontshare", "https://www.fontshare.com", "Polished families from Indian Type Foundry. Free for commercial work, though not open source, so read the licence before passing files on."],
  ["The League of Moveable Type", "https://www.theleagueofmoveabletype.com", "Small and carefully chosen. Open Font License."],
  ["Collletttivo", "https://collletttivo.it", "Display faces with character. Open Font License, with a credit."],
  ["Velvetyne", "https://velvetyne.fr", "Experimental and strange. Libre fonts; each page carries its own terms."],
  ["Uncut", "https://uncut.wtf", "A catalogue of contemporary open-source faces. Licence varies by typeface."],
  ["Font Squirrel", "https://www.fontsquirrel.com", "Hand-picked for commercial use. Licence varies by typeface."],
];

// ---- What a save is set in. A page's stylesheet names its typefaces in its own way ("__Inter_69d019", "sohne-var",
// "Aeonik Bold"), and a picture's read adds words of its own ("SF Pro (system UI)").
const plain = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const KNOWN = new Map([...FREE.map((f) => f.name), ...Object.keys(OTHERS)].map((n) => [plain(n), n]));
for (const [from, to] of [["Aktiv", "Aktiv Grotesk"], ["DIN Round", "FF DIN Round"], ["Diatype", "ABC Diatype"], ["Neue Montreal", "PP Neue Montreal"], ["Neue Machina", "PP Neue Machina"],
  ["Helvetica", "Helvetica Neue"], ["Source Serif", "Source Serif 4"], ["Source Sans", "Source Sans 3"], ["Source Sans Pro", "Source Sans 3"], ["Cormorant", "Cormorant Garamond"], ["Inter Display", "Inter"], ["Mabry Pro", "Mabry"], ["Tiempos", "Tiempos Text"]]) KNOWN.set(plain(from), to);
const NOT_A_FACE = /^-|^system-ui|^ui-|^(sans-|)serif$|^(monospace|cursive|inherit|arial|times|times new roman|georgia|verdana|segoe ui|blinkmacsystemfont)$|icon|awesome|glyph|^feather$|^[a-z]{4}-[in]\d$/i; // system faces, icon sets, Adobe's kit codes
const CUT = /[\s_-]*(variable|var|vf|regular|roman|book|text|medium|semi-?bold|extra ?bold|bold|black|light|thin|italic|oblique|condensed)$/i;
export function faceName(raw) {
  let n = String(raw || "").replace(/^__|_[0-9a-f]{6}$|-[0-9a-f]{12,}$/g, "").replace(/\s*\(.*\)$| \/ .*$/g, "").replace(/^sn-/, "").replace(/_/g, " ").trim();
  if (!n || NOT_A_FACE.test(n)) return null;
  const first = n;
  for (;;) {
    const known = KNOWN.get(plain(n));
    if (known) return known;
    const less = n.replace(CUT, "");
    if (less === n || !less) return first;
    n = less;
  }
}
// [name, how sure]: "page" for a page that says so itself, "named" where a specimen gives its name, else the read's own word.
export function facesOf(s) {
  const out = new Map();
  if (s.where === "Specimens") for (const n of KNOWN.values()) {
    const words = `${s.title} ${s.summary || ""}`;
    if (["'", '"', "‘", "“"].some((q) => words.includes(q + n)) || (n.length > 6 && new RegExp(`\\b${n}\\b`).test(words))) out.set(n, "named");
  }
  for (const [raw, how] of s.fonts || []) { const n = faceName(raw); if (n && !out.has(n)) out.set(n, how); }
  return [...out];
}

export function createTypefaces({ $, el, plural, go, seg, chips, group, none, sect, redraw, styles, saves, feels }) {
  const tf = { feel: null, style: null, words: "", more: false };
  const HAND = "Handgloves & 1924";
  // Declared once; the browser fetches a face's file only when something on screen is set in it.
  const declare = () => { if (!$("free-faces")) document.head.append(el("style", { id: "free-faces" }, FREE.map((f) => `@font-face{font-family:"${f.family}";src:url("${f.file}") format("woff2");font-display:swap}`).join(""))); };
  const uses = (name) => saves().filter((s) => (s.faces ??= facesOf(s)).some(([n]) => n === name)).length;

  const specimen = (f, words) => { const n = uses(f.name); return el("a", { class: "tf-face", href: f.url, target: "_blank", rel: "noopener", "data-face": f.name },
    el("span", { class: "tf-say", style: `font-family:"${f.family}"` }, words || tf.words || HAND), el("b", {}, f.name),
    el("span", { class: "lib-m" }, `${f.licence} · ${f.by}${n ? ` · in ${plural(n, "save")}` : ""}`)); };
  const row = (list, words) => { declare(); return el("div", { class: "tf-faces" }, list.map((f) => specimen(f, words))); };
  const cost = ([status, url]) => (url ? el("a", { href: url, target: "_blank", rel: "noopener" }, status) : status);

  const top = (now) => el("div", { class: "lib-tools" }, seg("Browse type", [["style", "By style"], ["free", "Free typefaces"]], now, (v) => go(v === "free" ? { shelf: "type", by: "free" } : { shelf: "type" }, true)));

  function swap(name) {
    const [, , like] = OTHERS[name], n = uses(name);
    return el("div", { class: "tf-swap", "data-paid": name }, el("div", {}, el("h4", {}, name), el("span", { class: "lib-m" }, cost(OTHERS[name])), n ? el("span", { class: "lib-m" }, `In ${plural(n, "save")}`) : null), row(like.map(freeOf), name));
  }
  function page() {
    const ok = (f, feel, style) => (!feel || f.feels.includes(feel)) && (!style || styles[f.style][0] === style);
    const list = FREE.filter((f) => ok(f, tf.feel, tf.style)), names = Object.keys(OTHERS), used = names.filter(uses).sort((a, b) => uses(b) - uses(a)), rest = names.filter((n) => !used.includes(n));
    const jump = (label, id) => el("button", { type: "button", class: "linkish", onclick: () => $(id).scrollIntoView({ block: "start" }) }, label);
    const words = el("input", { id: "tf-words", class: "quiet-input", type: "text", value: tf.words, placeholder: "Type your own words to try them on", "aria-label": "Words to try", autocomplete: "off",
      oninput: (e) => { tf.words = e.target.value; document.querySelectorAll("#tf-list .tf-say").forEach((x) => { x.textContent = tf.words || HAND; }); } });
    return [top("free"),
      el("p", { class: "muted tf-lede" }, `${FREE.length} typefaces you can use anywhere, client work included. Tap one to get it. Also here: `, jump("free instead of paid", "tf-swaps"), " and ", jump("where to find more", "tf-repos"), "."),
      words,
      chips("Feel", feels().map((f) => f.name), tf.feel, (v) => { tf.feel = v; }, (x) => FREE.filter((f) => ok(f, x, tf.style)).length),
      chips("Style", Object.values(styles).map((x) => x[0]), tf.style, (v) => { tf.style = v; }, (x) => FREE.filter((f) => ok(f, tf.feel, x)).length),
      el("div", { id: "tf-list" }, Object.keys(LIST).map((id) => [id, list.filter((f) => f.style === id)]).filter(([, some]) => some.length)
        .map(([id, some]) => { const g = group(styles[id][0], some.length, row(some)); g.classList.add("tf-group"); g.style.setProperty("--n", some.length); return g; })),
      list.length ? null : none("No free typeface here has both. Take one filter off."),
      el("section", { id: "tf-swaps", class: "lib-group" }, el("h3", {}, "Free instead of paid"), el("p", { class: "muted tf-lede" }, "The typefaces your saves are set in, or seem to be, with free ones like them. Close, never identical: check the letters you need."),
        (tf.more ? [...used, ...rest] : used).map(swap),
        !tf.more && rest.length ? el("button", { type: "button", class: "chip-btn lib-more", onclick: () => { tf.more = true; redraw(); } }, `Show ${rest.length} more`) : null),
      el("section", { id: "tf-repos", class: "lib-group" }, el("h3", {}, "Where to find more"), el("ul", { class: "tf-repos" }, REPOS.map(([n, u, d]) => el("li", {}, el("a", { href: u, target: "_blank", rel: "noopener" }, n), el("span", { class: "muted" }, d)))))];
  }

  // Under a style's or a feel's saves: a few free typefaces that would do the same job.
  function few({ style, feel }) {
    const list = FREE.filter((f) => (style ? f.style === style : f.feels.includes(feel)));
    if (!list.length) return null;
    // A feel's row shows its range: one of each style first.
    const seen = {}, some = style ? list : list.map((f) => [seen[f.style] = (seen[f.style] || 0) + 1, f]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    return el("section", { class: "lib-group tf-few" }, el("h3", {}, style ? "Free in this style" : `Free typefaces that feel ${feel.toLowerCase()}`,
      list.length > 6 ? el("button", { type: "button", class: "linkish pg-all", onclick: () => { go({ shelf: "type", by: "free" }); tf.feel = feel || null; tf.style = style ? styles[style][0] : null; redraw(); } }, `See all ${list.length}`) : null), row(some.slice(0, 6)));
  }

  // On a save's sheet: each typeface it is set in, free or with free ones like it; else some in its style.
  function forSave(s) {
    const found = (s.faces ??= facesOf(s)).slice(0, 4), out = [];
    // What hopper-type found by comparing the lettering with every Google typeface (HOP-118).
    const link = (l) => (/^https:\/\/fonts\.google\.com\//.test(l.url || "") ? el("a", { href: l.url, target: "_blank", rel: "noopener" }, l.face) : l.face);
    for (const l of s.lettering || []) {
      const line = l.label === "confirmed" ? [`“${l.words}” is set in `, link(l), ", checked against the picture. Free to use."]
        : l.label === "lookalike" ? [`“${l.words}” looks like `, link(l), ", which is free, but it isn't the same face."]
        : l.label === "drawn" ? [`“${l.words}” is drawn by hand, not set in a typeface.`]
        : [`“${l.words}” is not identified.`];
      const why = l.label === "lookalike" ? l.differs : l.label === "unknown" ? l.evidence : null, f = l.face && freeOf(l.face);
      out.push(el("p", { class: "tf-checked", "data-label": l.label }, line, why ? el("span", { class: "muted" }, ` ${why}`) : null));
      if (f) out.push(row([f], l.words));
    }
    const says = (n, how) => (how === "page" ? `Set in ${n}.` : how === "named" ? `This is ${n}.` : how === "high" ? `Looks like ${n}.` : `May be ${n}.`);
    for (const [n, how] of found) {
      if (how === "confirmed") continue; // said above
      const f = freeOf(n), o = OTHERS[n];
      if (f) out.push(el("p", {}, `${says(n, how)} Free to use.`), row([f], n));
      else if (o) out.push(el("p", {}, says(n, how), " ", cost(o), ". Free ones like it:"), row(o[2].map(freeOf), n));
      else out.push(el("p", {}, says(n, how), el("span", { class: "muted" }, " Hopper doesn't know where it comes from.")));
    }
    if (!out.some((x) => x.matches(".tf-faces")) && s.styles.length) {
      const near = FREE.filter((f) => f.style === s.styles[0]).map((f) => [f.feels.filter((x) => s.feels.includes(x)).length, f]).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
      if (near.length) out.push(el("p", { class: "muted" }, found.length || s.lettering ? "Free ones in the same style:" : "The typeface isn't named. Free ones in the same style:"), row(near));
    }
    return out.length ? sect(s.lettering ? "The typeface" : "Free to use", out) : null;
  }
  return { top, page, few, forSave, clear() { tf.feel = tf.style = null; tf.more = false; } };
}
