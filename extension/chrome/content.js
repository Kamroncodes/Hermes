(function () {
  "use strict";
  if (window.top !== window || window.__jlsLoaded) return;
  window.__jlsLoaded = true;
  const B = typeof browser !== "undefined" ? browser : chrome;
  const DEFAULTS = {
    furigana: true, badge: true, minimized: false, secOpen: { hl: false, gram: false, subs: false }, tab: "page", highlight: false, goalHl: false, gloss: false, dict: true, autoplay: false,
    hl: { mastered: true, learned: true, studying: true, discovered: true },
    gram: true, ghl: { mastered: true, learned: true, studying: true, discovered: true, "not-started": true, none: true },
    knownFrom: 4,
    knownKanjiFrom: 5,
    goalLevel: 3,
    disabledHosts: [],
    hlMode: "stage",                                   // "stage": highlight by your study data; "jlpt": by JLPT level (chosen on the options page)
    lvOn: true, lvhl: { 5: true, 4: true, 3: true, 2: true, 1: true },
    scope: "article",                                  // "article": read only the page's article (Readability); "page": the whole page
    glvhl: { 5: true, 4: true, 3: true, 2: true, 1: true, x: true },  // grammar bars by JLPT level (x = casual, Kansai, no level)
    // own Netflix subtitles (subtitles beta): mode, blur, auto-pause, speed, on-screen buttons
    subView: "janew", subBlurJa: false, subBlurEn: false, subPause: false, subSpeed: 1, osbArrows: true, osbRepeat: true
  };
  const HL_KEYS = ["mastered", "learned", "studying", "discovered"];
  const merge = (s) => { const m = merge0(s); if (!m.highlight) for (const k of HL_KEYS) m.hl[k] = false; m.highlight = HL_KEYS.some(k => m.hl[k]); return m; };
  const merge0 = (s) => ({ ...DEFAULTS, ...(s || {}), hl: { ...DEFAULTS.hl, ...((s || {}).hl || {}) }, ghl: { ...DEFAULTS.ghl, ...((s || {}).ghl || {}) }, gram: (s || {}).gram !== false, secOpen: { ...DEFAULTS.secOpen, ...((s || {}).secOpen || {}) }, lvhl: { ...DEFAULTS.lvhl, ...((s || {}).lvhl || {}) }, glvhl: { ...DEFAULTS.glvhl, ...((s || {}).glvhl || {}) }, hlMode: (s || {}).hlMode === "jlpt" ? "jlpt" : "stage", scope: (s || {}).scope === "page" ? "page" : "article",
    knownFrom: Number.isInteger((s || {}).knownFrom) ? s.knownFrom : DEFAULTS.knownFrom, knownKanjiFrom: Number.isInteger((s || {}).knownKanjiFrom) ? s.knownKanjiFrom : DEFAULTS.knownKanjiFrom, goalLevel: [1, 2, 3, 4, 5].includes((s || {}).goalLevel) ? s.goalLevel : DEFAULTS.goalLevel,
    disabledHosts: Array.isArray((s || {}).disabledHosts) ? s.disabledHosts.filter(h => typeof h === "string") : [],
    subView: ["ja", "jaen", "janew"].includes((s || {}).subView) ? s.subView : DEFAULTS.subView, subSpeed: [1, 0.9, 0.8].includes((s || {}).subSpeed) ? s.subSpeed : 1 });

  const meta = new WeakMap();   // word element -> {key, rd}; kept out of the page-visible DOM
  const JP = /[぀-ヿ㐀-鿿]/;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "RT", "RP", "CODE", "PRE", "SVG", "CANVAS"]);
  let settings = merge(), data = null, idx = null, stats = null, summary = null, badge = null, phase = "idle", errorMsg = "";
  // ---- grammar: the points of Hermes' grammar index found on the page, drawn as bars under the words (like the Sentence Breakdown) ----
  const G_BANDS = ["mastered", "learned", "studying", "discovered", "not-started", "none"];
  const G_COLOR = { mastered: ["#9B7FE0", "#000"], learned: ["#2DB57A", "#000"], studying: ["#F2A51B", "#000"], discovered: ["#19A7CE", "#000"], "not-started": ["#A47B57", "#000"], none: ["#7D8388", "#000"] };   // the app's stage colours (Dev 03.033); brown = not started, grey = not on your list
  const G_NAME = { mastered: "Mastered", learned: "Learning", studying: "Studying", discovered: "Discovering", "not-started": "Not started", none: "Not on your list" };
  const lvShort = lv => ({ Casual: "Cas", Kansai: "Kan" })[lv] || lv || "NL";
  let gst = new Map();                       // your Grammar list from the export: id -> stage 0-10
  const gBand = id => gst.has(id) ? JLS.bandOf(gst.get(id)) : "none";
  const gKnown = id => gst.has(id) && gst.get(id) >= settings.knownFrom;
  let gstats = { uniq: new Map(), occ: 0, all: [] }, gsum = null;
  const ggroups = [];                        // one per text node with grammar: { occs: [{id, segs, spans: []}], spans: [] }
  const gOf = new WeakMap();                 // bar span -> { g: group, occs: [occ…] }

  function applyClasses() {
    const c = document.documentElement.classList;
    c.toggle("jls-furi-off", !settings.furigana);
    c.toggle("jls-dict-off", !settings.dict);
    const lvMode = settings.hlMode === "jlpt";
    c.toggle("jls-hl", !lvMode && !!settings.highlight);
    c.toggle("jls-lvmode", lvMode && !!settings.lvOn);
    for (let n = 1; n <= 5; n++) c.toggle("jls-lv-" + n, settings.lvhl[n] !== false);
    for (const k of ["mastered", "learned", "studying", "discovered"]) c.toggle("jls-hl-" + k, !!settings.hl[k]);
    c.toggle("jls-goal", !lvMode && !!settings.goalHl);
    c.toggle("jls-gloss", !!settings.gloss);
    for (let g = 1; g <= 5; g++) c.toggle("jls-goal-" + g, settings.goalLevel === g);
    renderBadge();
  }

  function isJapanesePage() {
    const t = (document.body && document.body.innerText || "").slice(0, 20000);
    const m = t.match(/[぀-ヿ㐀-鿿]/g);
    return !!m && m.length >= 20 && m.length / Math.max(t.length, 1) > 0.03;
  }

  // A site's own furigana written as plain text above the word (Satori Reader: <span class="wp"><span class="fg">げんき</span><span class="wpt">元気</span>).
  // It is a reading, not part of the sentence: never read it as words and never join it to the text around it.
  const isFuri = el => !!(el && el.classList && el.classList.contains("fg") && el.parentElement && el.parentElement.classList.contains("wp"));
  // Language Reactor's subtitles (already split into words) get their own subtitle mode below; the normal page mode never touches them
  const isLLN = el => (el.id && el.id.startsWith("lln-")) || (typeof el.className === "string" && /(^|\s)(lln-|player-timedtext)/.test(el.className));
  const seen = new WeakSet();   // text nodes this extension created, never processed again
  const hidden = el => !!(el && el.checkVisibility && !el.checkVisibility());   // display:none and the like (some sites keep a hidden copy of the furigana)
  function acceptText(n) {
    if (seen.has(n) || !JP.test(n.nodeValue)) return false;
    if (hidden(n.parentElement)) return false;
    for (let p = n.parentElement; p; p = p.parentElement) {
      if (SKIP.has(p.tagName.toUpperCase()) || isFuri(p) || isLLN(p) || p.isContentEditable || (p.classList && (p.classList.contains("jls-skip") || p.classList.contains("jls-w")))) return false;
    }
    return inArticle(n);
  }
  // ---- Article only (settings.scope "article"): Mozilla's Readability (lib/readability.js, Apache 2.0, the code behind
  // Firefox Reader View) picks the article out of a copy of the page. Text outside it (menus, sidebars, related links,
  // footers) is not highlighted, underlined or counted. No article found: the whole page, as before.
  let artIn = null, artSeen = null, artRep = null, artState = "page";   // artState: "article" | "page" (chosen) | "none" (no article found)
  function findArticle() {
    artIn = artSeen = artRep = null; artState = settings.scope === "page" ? "page" : "none";
    if (settings.scope === "page" || typeof Readability !== "function" || !document.body) return;
    try {
      if (typeof isProbablyReaderable === "function" && !isProbablyReaderable(document, { minContentLength: 60, minScore: 12 })) return;
      const doc = document.cloneNode(true), live = document.getElementsByTagName("*"), copy = doc.getElementsByTagName("*");
      if (live.length !== copy.length) return;
      for (let i = 0; i < copy.length; i++) copy[i].setAttribute("data-jls-i", i);
      const r = new Readability(doc, { charThreshold: 100 }).parse();
      if (!r || !r.content || (r.textContent.match(/[\u3040-\u30ff\u3400-\u9fff]/g) || []).length < 60) return;
      const box = new DOMParser().parseFromString(r.content, "text/html"), inSet = new WeakSet(), seenSet = new WeakSet();
      for (const el of live) seenSet.add(el);
      let n = 0;
      const kept = [];
      for (const e of box.querySelectorAll("[data-jls-i]")) { const el = live[+e.getAttribute("data-jls-i")]; if (el) { inSet.add(el); kept.push(el); n++; if (!artRep) artRep = el; } }
      if (!n) return;
      // Readability rebuilds some boxes as new <p>s with no number (watanoc: each sentence's <div>), so the box itself looks
      // left out and the text written straight into it was skipped. A box between two kept elements was kept too.
      for (const el of kept) { const path = []; let q = el.parentElement; while (q && !inSet.has(q)) { path.push(q); q = q.parentElement; } if (q) for (const x of path) inSet.add(x); }
      // Readability keeps the headline apart as the title: count it too
      const t = (r.title || "").replace(/\s+/g, "");
      if (t) for (const h of document.querySelectorAll("h1, h2")) { const x = h.textContent.replace(/\s+/g, ""); if (x && (t.includes(x) || x.includes(t))) { inSet.add(h); for (const d of h.getElementsByTagName("*")) inSet.add(d); break; } }
      artIn = inSet; artSeen = seenSet; artState = "article";
    } catch (e) { artIn = null; artState = "none"; }
  }
  // An element that was on the page when the article was found is in or out as Readability decided; one added later
  // (lazy-loaded text, a site's own re-render) goes by the nearest element that was there.
  function inArticle(n) {
    if (!artIn) return true;
    for (let p = n.parentElement; p; p = p.parentElement) if (artSeen.has(p)) return artIn.has(p);
    return false;
  }
  // The few characters just before / after a text node in the same line of text, so a word split across elements is still read as one word.
  const INLINE = new Set(["A", "SPAN", "B", "I", "EM", "STRONG", "U", "MARK", "SMALL", "FONT", "SUB", "SUP", "ABBR", "CITE", "Q", "S", "BDI", "BDO", "TIME", "LABEL", "RUBY", "RB", "WBR", "DEL", "INS", "KBD", "SAMP", "VAR", "DFN"]);
  function visText(el) {   // an element's text without furigana (<rt>, <rp>) and scripts
    let s = ""; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => { for (let p = n.parentElement; p && p !== el.parentElement; p = p.parentElement) { const t = p.tagName; if (t === "RT" || t === "RP" || t === "SCRIPT" || t === "STYLE" || isFuri(p)) return NodeFilter.FILTER_REJECT; } return hidden(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    for (let n = w.nextNode(); n; n = w.nextNode()) s += n.nodeValue;
    return s;
  }
  function sideText(node, dir) {
    let out = "", cur = node;
    for (let g = 0; g < 40 && out.length < 8; g++) {
      const sib = dir < 0 ? cur.previousSibling : cur.nextSibling;
      if (!sib) { const par = cur.parentElement; if (!par || !INLINE.has(par.tagName)) break; cur = par; continue; }
      cur = sib;
      if (sib.nodeType === 1 && (sib.tagName === "RT" || sib.tagName === "RP")) continue;   // a site's own furigana is not part of the text
      let t = "";
      if (sib.nodeType === 3) t = hidden(sib.parentElement) ? "" : sib.nodeValue; else if (sib.nodeType === 1) { if (isFuri(sib)) continue; if (!INLINE.has(sib.tagName)) break; t = hidden(sib) ? "" : visText(sib); } else continue;
      out = dir < 0 ? t + out : out + t;
      if (/\s/.test(t)) break;   // a space ends the word
    }
    out = dir < 0 ? out.slice(-8) : out.slice(0, 8);
    const m = dir < 0 ? /[^\s]*$/.exec(out) : /^[^\s]*/.exec(out);
    return m ? m[0] : "";
  }
  const inSiteRuby = n => { const r = n.parentElement && n.parentElement.closest("ruby"); return !!r && !r.classList.contains("jls-ruby"); };
  function collectNodes(root, out) {
    if (root.nodeType === 3) { if (acceptText(root)) out.push(root); return out; }
    if (root.nodeType !== 1) return out;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => acceptText(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    return out;
  }

  function render(node, segs, occs) {
    const frag = document.createDocumentFragment();
    const group = occs && occs.length ? { occs: occs.map(o => ({ id: o.id, segs: o.segs, alt: o.alt, rule: o.rule, spans: [] })), spans: [] } : null;
    let pos = 0;   // where we are in the node's text
    const covering = (a, b) => group ? group.occs.filter(o => o.segs.some(([x, y]) => x < b && y > a)) : [];
    const wrapG = (parent, el, list) => {   // a piece of text under one or more grammar points
      if (!list.length) { parent.appendChild(el); return; }
      const sp = document.createElement("span"); sp.className = "jls-g"; sp.appendChild(el); parent.appendChild(sp);
      gOf.set(sp, { g: group, occs: list }); group.spans.push(sp); for (const o of list) o.spans.push(sp);
    };
    const addParts = (parent, parts) => {
      for (const p of parts) {
        const a = pos, b = pos + p.t.length; pos = b;
        if (p.r) {
          const ru = document.createElement("ruby"); ru.className = "jls-ruby";
          { const tn = document.createTextNode(p.t); seen.add(tn); ru.appendChild(tn); }
          const rt = document.createElement("rt"); rt.textContent = p.r; ru.appendChild(rt);
          wrapG(parent, ru, covering(a, b));
        } else if (group) {   // plain text: split it where grammar points start and end
          const cuts = new Set([a, b]); for (const o of group.occs) for (const [x, y] of o.segs) { if (x > a && x < b) cuts.add(x); if (y > a && y < b) cuts.add(y); }
          const pts = [...cuts].sort((x, y) => x - y);
          for (let k = 0; k + 1 < pts.length; k++) { const tn = document.createTextNode(p.t.slice(pts[k] - a, pts[k + 1] - a)); seen.add(tn); wrapG(parent, tn, covering(pts[k], pts[k + 1])); }
        } else { const tn = document.createTextNode(p.t); seen.add(tn); parent.appendChild(tn); }
      }
    };
    let wpos = 0;
    for (const s of segs) {
      const wa = wpos; wpos += s.parts.reduce((n, p) => n + p.t.length, 0);
      if (s.k === "w" && casualAt(group && group.occs, wa, wpos)) { addParts(frag, s.parts); continue; }   // ス, えーと, じゃ: grammar, not a word to learn
      if (s.k === "w") { const sp = document.createElement("span"); sp.className = "jls-w"; if (s.st) sp.dataset.st = s.st; else if (s.jl) sp.dataset.jl = String(s.jl); if (s.lv) sp.dataset.lv = String(s.lv); if (queued.has(s.key)) sp.dataset.q = "1"; meta.set(sp, { key: s.key, rd: s.rd || "", sf: s.parts.map(p => p.t).join("") }); addParts(sp, s.parts); frag.appendChild(sp); }
      else addParts(frag, s.parts);
    }
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
    if (group && group.spans.length) { ggroups.push(group); gStyle(group); }
  }
  // a word whose letters all belong to casual speech the grammar list explains (ス for です, えーと, じゃ) is grammar, not vocabulary
  const casualAt = (occs, a, b) => !!occs && occs.some(o => (o.alt >= 0 || o.rule) && o.segs.some(([x, y]) => x <= a && y >= b));
  // Bars: each visible point gets a lane (overlapping points stack), drawn as a 4px bar under its letters, with its level chip at its start.
  const LANE = 10, BAR = 6;   // a bar is 6px thick; lanes 10px apart
  let gqueued = new Set();                   // grammar points you added in the extension and have not exported yet: no underline, like a queued word has no highlight
  const setGQueued = list => { gqueued = new Set((list || []).filter(a => a && !a.exported).map(a => a.id)); };
  function gLv(id) { const g = self.JLSG && JLSG.byId.get(id), m = g && /^N([1-5])$/.exec(g.lv || ""); return m ? m[1] : "x"; }   // "1".."5", or "x" for casual, Kansai, no level
  // "Process the whole page or just the article" (article or whole page) only takes effect on a fresh load: the dock and pill offer a reload
  let needReload = false;
  const RELOAD_BOX = `<div class="box rlb"><div><b>Reload to apply</b><div class="m">You changed “Process the whole page or just the article”.</div></div><button class="bt pri" data-act="reload">Reload</button></div>`;
  function gVisible(o) {
    if (!settings.gram || gqueued.has(o.id)) return false;
    if (settings.hlMode === "jlpt") return settings.glvhl[gLv(o.id)] !== false;
    const bd = gBand(o.id); if (settings.ghl[bd] === false) return false;
    if (bd === "none") { const l = gLv(o.id); return l !== "x" && +l >= settings.goalLevel; }   // not on your list: only N5 up to your JLPT goal, like words
    return true;
  }
  const GOAL_TXT = () => `Not on your list, within your JLPT goal of N${settings.goalLevel}`;
  function gColor(id) { if (settings.hlMode !== "jlpt") return G_COLOR[gBand(id)][0]; const l = gLv(id); return l === "x" ? "#7D8388" : GLV_COL(+l); }
  function gStyle(group) {
    const vis = group.occs.filter(gVisible).sort((a, b) => a.segs[0][0] - b.segs[0][0]), ends = [];
    for (const o of vis) { const a = o.segs[0][0], b = o.segs[o.segs.length - 1][1]; let L = ends.findIndex(e => e <= a); if (L < 0) { L = ends.length; ends.push(b); } else ends[L] = b; o.lane = L; }
    const pad = 3 + Math.max(1, ends.length) * LANE;
    for (const sp of group.spans) {
      const on = gOf.get(sp).occs.filter(o => vis.includes(o));
      if (!on.length) { sp.style.backgroundImage = ""; sp.style.backgroundClip = ""; sp.style.backgroundRepeat = ""; sp.style.paddingBottom = ""; sp.classList.remove("jls-gon"); continue; }
      sp.classList.add("jls-gon"); sp.style.setProperty("--gp", pad + "px"); sp.style.paddingBottom = pad + "px";
      // the bars, then one empty layer: the word's own highlight colour is clipped to the letters, so it never spreads over the bars
      // (a Language Reactor word carries both its highlight and the bars on one element)
      sp.style.backgroundImage = on.map(o => { const c = gColor(o.id); return `linear-gradient(${c},${c})`; }).concat("linear-gradient(transparent,transparent)").join(",");
      const st = o => o.spans[0] === sp;   // a point's first piece starts 2px in, so two points side by side stay apart
      sp.style.backgroundSize = on.map(o => st(o) ? `calc(100% - 2px) ${BAR}px` : `100% ${BAR}px`).concat("100% 100%").join(",");
      sp.style.backgroundPosition = on.map(o => `${st(o) ? 2 : 0}px calc(100% - ${pad + 2 - o.lane * LANE - BAR}px)`).concat("0 0").join(",");
      sp.style.backgroundClip = on.map(() => "border-box").concat("content-box").join(",");
      sp.style.backgroundRepeat = "no-repeat";   // a word highlight's `background` shorthand would turn repeating back on and fill the word with the bar colour
    }
  }
  function gRestyle() { for (let i = ggroups.length - 1; i >= 0; i--) { const g = ggroups[i]; if (!g.spans.some(sp => sp.isConnected)) { ggroups.splice(i, 1); continue; } gStyle(g); } }
  function gSummarize() {
    const ids = [...gstats.uniq.keys()]; if (!ids.length && !gstats.occ) return null;
    let ku = 0, ko = 0; const band = {}; for (const b of G_BANDS) band[b] = 0;
    for (const id of ids) { if (gKnown(id)) ku++; band[gBand(id)]++; }
    for (const id of gstats.all) if (gKnown(id)) ko++;
    const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : 0;
    return { knownUniq: ku, totalUniq: ids.length, pctUniq: pct(ku, ids.length), knownOcc: ko, totalOcc: gstats.occ, pctOcc: pct(ko, gstats.occ), band };
  }

  const tick = () => new Promise(r => setTimeout(r, 0));
  // ---- sentences you can read: every counted word and every grammar point in the sentence is known ----
  // A sentence ends at 。！？ or where the page starts a new block (a heading, a paragraph); each keeps the stages of its words and its grammar ids.
  let sents = [], sentCur = null, sentBlock = null;
  const sentClose = () => { if (sentCur && (sentCur.w.length || sentCur.g.length)) sents.push(sentCur); sentCur = null; };
  const blockOf = n => { let el = n.parentElement; while (el && !BLOCKY(el) && el.parentElement) el = el.parentElement; return el; };
  const SENT_END = /[。！？!?]/;
  function sentAdd(node, toks, counted, occs) {
    const blk = blockOf(node); if (blk !== sentBlock) { sentClose(); sentBlock = blk; }
    const start = [], piece = []; let off = 0, n = 0;
    toks.forEach((t, q) => { start[q] = off; off += t.s.length; piece[q] = n; if (SENT_END.test(t.s)) n++; });
    const parts = Array.from({ length: n + 1 }, () => ({ w: [], g: [] }));
    for (const c of counted) parts[piece[c.at] || 0].w.push(Number.isInteger(c.sg) ? c.sg : -1);
    for (const o of occs) { const a = o.segs[0][0]; let q = 0; while (q + 1 < toks.length && start[q + 1] <= a) q++; parts[piece[q] || 0].g.push(o.id); }
    parts.forEach((pc, k) => { if (!sentCur) sentCur = { w: [], g: [] }; sentCur.w.push(...pc.w); sentCur.g.push(...pc.g); if (k < n) sentClose(); });
  }
  function sSummarize() {
    const all = sentCur && (sentCur.w.length || sentCur.g.length) ? sents.concat([sentCur]) : sents; if (!all.length) return null;
    const kf = settings.knownFrom; let ok = 0;
    for (const x of all) if (x.w.every(g => g >= kf) && x.g.every(gKnown)) ok++;
    return { ok, total: all.length, pct: Math.round(1000 * ok / all.length) / 10 };
  }

  async function processNodes(nodes) {
    const kanjiKnown = ch => { const g = idx.kanji.get(ch); return g !== undefined && g >= settings.knownKanjiFrom; };
    phase = "working"; renderBadge();
    const BATCH = 40;
    for (let i = 0; i < nodes.length; i += BATCH) {
      const chunk = nodes.slice(i, i + BATCH).filter(n => n.isConnected && !seen.has(n));
      if (!chunk.length) continue;
      const ctx = chunk.map(n => { const v = n.nodeValue; return { v, pre: /^\s/.test(v) ? "" : sideText(n, -1), post: /\s$/.test(v) ? "" : sideText(n, 1) }; });
      const res = await B.runtime.sendMessage({ type: "tokenize", texts: ctx.map(c => c.pre + c.v + c.post) });
      if (!res || !res.ok) { phase = "error"; errorMsg = (res && res.error) || "tokenizer unavailable"; renderBadge(); return; }
      chunk.forEach((node, k) => {
        if (!node.isConnected) return;
        const c = ctx[k], toks = (c.pre || c.post) ? JLS.clipTokens(res.out[k], c.pre.length, c.pre.length + c.v.length) : res.out[k];
        const { segs, counted } = JLS.analyze(toks, idx, kanjiKnown, c.pre ? JLS.leadHead(res.out[k], c.pre.length) : null);
        if (inSiteRuby(node)) {   // the site already has furigana here: never add a second row
          // but if the site hides its own (bunko.ai's "Hide for N5 words" / "Off"), show it when your stages say you need it
          if (segs.some(sg => sg.parts.some(pt => pt.r))) { const rb = node.parentElement.closest("ruby"); for (const rt of rb.querySelectorAll(":scope > rt")) if (getComputedStyle(rt).visibility === "hidden" || getComputedStyle(rt).display === "none") rt.classList.add("jls-site-rt"); }
          for (const sg of segs) for (const pt of sg.parts) pt.r = "";
        }
        JLS.addCounted(stats, counted);
        let occs = [];
        if (self.JLSG) { let st = 0; const T = toks.map(t => { const o = { s: t.s, b: t.b, p: t.p, p1: t.d, p2: t.e, cf: t.c, r: t.r || "", st }; st += t.s.length; return o; }); try { occs = JLSG.find(T, toks.map(t => t.s).join("")); } catch (e) { occs = []; } }
        for (const o of occs) { gstats.occ++; gstats.all.push(o.id); if (!gstats.uniq.has(o.id)) gstats.uniq.set(o.id, 1); }
        try { sentAdd(node, toks, counted, occs); } catch (e) {}
        render(node, segs, occs);
      });
      summary = JLS.summarize(stats, settings.knownFrom); gsum = gSummarize();
      renderBadge();
      await tick();
    }
    phase = "done"; renderBadge();
  }

  // The page may fill in its text after it loads (news sites, single-page apps), so keep watching for new Japanese text.
  let active = false, queue = [], busy = false, timer = null, checks = 0, wantCheck = true;
  async function drain() {
    if (busy) return; busy = true;
    try {
      while (queue.length) {
        const roots = queue.splice(0), all = [], dup = new Set();
        for (const r of roots) if (r.isConnected) collectNodes(r, all);
        for (const n of all) dup.add(n);
        if (dup.size) await processNodes([...dup]);
      }
    } catch (e) { phase = "error"; errorMsg = String(e && e.message || e); renderBadge(); }
    finally { busy = false; }
  }
  function onTimer() {
    timer = null;
    if (!active) {
      if (!wantCheck || checks >= 80) return;
      wantCheck = false; checks++;
      if (!document.body || NFON || !isJapanesePage()) return;
      findArticle();
      active = true; applyClasses(); idx = JLS.buildIndex(data); stats = JLS.newStats(); sents = []; sentCur = null; sentBlock = null;
      queue.push(document.body);
    }
    drain();
  }
  function schedule(ms) { if (!timer) timer = setTimeout(onTimer, ms || 400); }
  function startWatching() {
    const mo = new MutationObserver(recs => {
      let any = false;
      for (const r of recs) {
        if (r.type === "characterData") { const n = r.target; if (n.nodeType === 3 && !seen.has(n) && JP.test(n.nodeValue)) { queue.push(n); any = true; } continue; }
        for (const n of r.addedNodes) {
          if (n.nodeType === 3) { if (seen.has(n) || !JP.test(n.nodeValue)) continue; }
          else if (n.nodeType === 1) { const cl = n.classList; if (cl && (cl.contains("jls-w") || cl.contains("jls-ruby") || cl.contains("jls-skip"))) continue; if (!JP.test(n.textContent || "")) continue; }
          else continue;
          queue.push(n); any = true;
        }
      }
      if (any) { wantCheck = true; schedule(500); }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // ---- the dock: one panel in the bottom-right corner, in the look of Hermes (Dev 0.00.03.033) ----
  // Closed it is a small 読 pill; open it has four tabs: Word (the card of the word or grammar point you clicked), Page (% known),
  // Settings (switches, turning the reader off on a site, Import) and Record. The toolbar button opens and closes it.
  // It replaces the old badge, dictionary popup and toolbar popup (e.03.000). Shadow DOM so page CSS cannot touch it.
  let host = null, shadow = null, pHost = null, pShadow = null;
  let forced = false;          // opened from the toolbar button: shown even on a page with no Japanese, or with the badge closed
  let peek = null;             // opened by a click on a word from the pill or from nothing: { tab } to go back to when the card closes
  let siteOff = false;         // the reader is turned off on this site: the dock only offers to turn it back on
  let tab = "page";
  const TABS = window.JSR_NF ? [["word", "Word"], ["subs", "Subtitles"], ["settings", "Settings"], ["record", "Record"]] : [["word", "Word"], ["page", "Page"], ["settings", "Settings"], ["record", "Record"]];
  const SC = { mastered: "#9B7FE0", learned: "#2DB57A", studying: "#F2A51B", discovered: "#19A7CE", "not-started": "#A47B57", none: "#7D8388" };   // the app's stage colours; brown = not started, grey = not on your list
  const CODES = ["NS", "D1", "D2", "D3", "S1", "S2", "S3", "L1", "L2", "L3", "M"];
  function loadFont() {   // Zen Kaku Gothic New (English letters only, bundled); Japanese falls through to the computer's own font
    if (document.getElementById("jls-font")) return;
    const st = document.createElement("style"); st.id = "jls-font";
    const face = w => `@font-face{font-family:"JLS Zen Kaku";font-style:normal;font-weight:${w};font-display:swap;src:url("${B.runtime.getURL("fonts/zkgn-" + w + ".woff2")}") format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215}`;
    st.textContent = face(400) + face(700);
    (document.head || document.documentElement).appendChild(st);
  }
  const DOCK_CSS = `
    :host{--ink:#F2F2EE;--muted:#A4AAB0;--line:#33373C;--line2:#4A4F55;--soft:#2A2E33;--panel:#101214;--cream:#F2DB8D;--tile:#F2F2EE;
      --f:"JLS Zen Kaku","Zen Kaku Gothic New","Hiragino Sans","Yu Gothic UI","Yu Gothic","Meiryo",system-ui,sans-serif}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    .dock,.pill{font:13px/1.45 var(--f);background:#000;color:var(--ink);border:1px solid var(--line2);box-shadow:0 10px 30px rgba(0,0,0,.5)}
    .dock{width:340px;max-height:min(78vh,640px);display:flex;flex-direction:column;border-radius:14px;padding:11px 12px}
    .body{overflow:auto;min-height:0;margin:0 -4px;padding:0 4px;scrollbar-width:thin;scrollbar-color:#4A4F55 transparent}
    button{font:inherit;color:inherit}
    .m{color:var(--muted);font-size:12.5px}.big{font-weight:700}
    .k{width:32px;height:32px;border-radius:8px;background:var(--tile);color:#08090A;font:700 19px/1 var(--f);display:grid;place-items:center;flex:none}
    .sign{display:flex;align-items:center;gap:10px;flex:none}.sign b{font-size:17px}
    .tools{margin-left:auto;display:flex;gap:2px}
    .ib{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;color:var(--muted);font-size:15px;background:none;border:0;cursor:pointer;padding:0}
    .ib:hover{background:var(--soft);color:var(--ink)}
    .pill{display:inline-flex;align-items:center;gap:8px;padding:5px 11px 5px 5px;border-radius:12px;cursor:pointer;white-space:nowrap}
    .pill .k{width:26px;height:26px;font-size:15px;border-radius:7px}.pill .pwr{width:24px;height:24px;margin:0 -5px 0 2px;border-radius:7px}.pill b{font-weight:700}.pill .rl{padding:3px 10px;margin-left:2px}.rlb{display:flex;align-items:center;gap:10px;border-color:var(--tile)}.rlb > div{flex:1}.pill .pt{display:flex;flex-direction:column;line-height:1.3}.pill .m2{color:var(--muted);font-size:11.5px}.pill .m2 b{color:var(--ink)}.pill:hover{background:#101214}
    .tabs{display:flex;gap:2px;margin:10px 0 2px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:3px;flex:none}
    .tab{flex:1;text-align:center;padding:5px 0;border-radius:7px;font-weight:700;font-size:12.5px;color:var(--muted);background:none;border:0;cursor:pointer}
    .tab:hover{background:var(--soft);color:var(--ink)}.tab.on,.tab.on:hover{background:var(--tile);color:#08090A}
    .box{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-top:8px}
    .stat{display:flex;align-items:baseline;gap:8px}.stat .n{font:700 22px/1 var(--f)}.stat .t{font-weight:700}.stat .m{margin-left:auto}
    .seg{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:8px 0 6px;background:var(--soft)}.seg i{display:block;height:100%}
    .keyrow{display:flex;flex-wrap:wrap;gap:3px 12px;font-size:12px;color:var(--muted)}.keyrow span::before{content:"";display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--c);margin-right:5px}
    .keyrow b{color:var(--ink);font-weight:700;margin-left:3px}
    .cols{display:grid;grid-template-columns:1fr 1fr;gap:8px}.cols .box{min-width:0}
    .ch{font-weight:700;font-size:13px;margin-bottom:4px}
    .st2{margin-top:6px}.st2 .l{font-size:11.5px;color:var(--muted)}.st2 .v{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}.st2 .v b{font:700 19px/1.1 var(--f)}.st2 .v .m{font-size:11.5px}
    .row{display:flex;align-items:center;gap:9px;padding:4px 0;font-size:13px;cursor:pointer}.row.sub{padding-left:24px}.row .end{margin-left:auto}
    .fold{background:none;border:0;padding:2px 4px;margin-left:auto;color:var(--muted);font-size:12px;cursor:pointer;border-radius:6px}.fold:hover{background:var(--soft);color:var(--ink)}
    .grp{border-top:1px solid var(--line);margin-top:6px;padding-top:6px}
    input.sw{-webkit-appearance:none;appearance:none;width:30px;height:18px;border-radius:9px;background:var(--soft);position:relative;flex:none;margin:0;cursor:pointer}
    input.sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--muted);transition:left .15s}
    input.sw:checked{background:#8A9199}input.sw:checked::after{left:14px;background:var(--cream)}input.sw:disabled{opacity:.4;cursor:default}
    :focus-visible{outline:2px solid var(--cream);outline-offset:2px}
    .dot{display:inline-block;width:9px;height:9px;border-radius:2px;flex:none}
    .bt{display:inline-flex;align-items:center;justify-content:center;gap:6px;font:700 12.5px/1.3 var(--f);border-radius:10px;padding:6px 10px;border:1px solid var(--line2);color:var(--ink);background:#000;cursor:pointer;margin:0}
    .bt:hover:not(:disabled){background:var(--soft)}.bt.pri{background:var(--tile);color:#08090A;border-color:var(--tile)}.bt.pri:hover:not(:disabled){background:#fff}
    .bt:disabled{opacity:.4;cursor:default}
    .sgs{display:flex;gap:2px;background:var(--soft);border-radius:9px;padding:3px;margin-top:5px}.sg{flex:1 1 0;min-width:0;border:0;background:none;color:var(--muted);font:700 12.5px/1.3 var(--f);padding:5px 4px;border-radius:7px;cursor:pointer;margin:0}.sg:hover{color:var(--ink)}.sg.on{background:var(--tile);color:#08090A}
    .two{display:flex;gap:6px;margin-top:8px}.two .bt{flex:1 1 0;min-width:0}
    .full{width:100%;margin-top:10px}
    .add .bt{border-color:var(--c)}.add .bt::before{content:"";width:8px;height:8px;border-radius:2px;background:var(--c);flex:none}
    .empty{padding:18px 4px;text-align:center}
    /* the word card: the standard nameplate, then audio, the level chip and the first meanings */
    .hd{display:flex;gap:11px;align-items:stretch;margin-top:10px}
    .meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
    .tl1{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    .np{min-width:92px;max-width:150px;min-height:90px;background:#000;border:1px solid var(--line);border-radius:10px;padding:6px 7px 5px;display:flex;flex-direction:column;flex:none}
    .np .w2{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font:700 21px/1.2 var(--f);color:var(--cream);overflow-wrap:anywhere}
    .np .w2.sm{font-size:16px}.np .w2.xs{font-size:13px}
    .np .w2 small{font-weight:400;font-size:11px;color:var(--muted);margin-top:2px}
    .np .bt2{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px;font-size:11.5px;font-weight:700;margin-top:4px}.np .bt2 > :first-child{justify-self:start}.np .bt2 > :last-child{justify-self:end}.np .bt2 .code{text-align:center;min-width:0}
    .ty{width:17px;height:17px;border-radius:4px;display:grid;place-items:center;font-size:11px;font-weight:700;color:#000;background:#E9DDB4;flex:none}.ty.g{background:#A06C44;color:#fff}
    .nl{min-width:20px;height:17px;padding:0 3px;border-radius:4px;background:#2E3237;color:#E8E9EA;font-size:10.5px;font-weight:700;display:grid;place-items:center}
    .spk{width:30px;height:30px;border:1px solid var(--line2);border-radius:50%;background:#000;color:var(--ink);display:inline-grid;place-items:center;cursor:pointer;padding:0;font-size:12px;flex:none}.spk:hover{background:var(--soft)}
    .chip{display:inline-block;font-size:11.5px;font-weight:700;border-radius:6px;padding:1px 8px;border:1px solid var(--line2);color:var(--muted)}.chip.ok{border-color:#2E3237;background:#2E3237;color:var(--ink)}
    .w{font-weight:700;font-size:18px}
    a{color:var(--cream);text-decoration:none}a:hover{text-decoration:underline}
    .lk{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
    .defs{margin-top:2px}.sense{margin:2px 0 0;font-size:13.5px}.pos{color:var(--muted);font-size:11px}
    .more{background:none;border:0;padding:0;margin-top:3px;color:var(--cream);font-weight:700;font-size:12px;cursor:pointer}.more:hover{text-decoration:underline}
    .ent{border-top:1px solid var(--line);margin-top:8px;padding-top:6px}
    .lbl{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12.5px}.lbl b{font-weight:700}
    .mv{display:flex;align-items:center;gap:8px;padding:5px 0;font-size:13px}.mv + .mv{border-top:1px solid var(--line)}
    .mv .lab{width:62px;color:var(--muted)}.mv .sp{flex:1;font-size:11.5px}
    .code{font-weight:700;font-size:12px;min-width:22px}.code.was{color:var(--muted);font-weight:400}
    .arr{width:28px;height:26px;border-radius:7px;border:1px solid var(--line2);background:#000;display:grid;place-items:center;font-size:16px;line-height:1;cursor:pointer;padding:0}
    .arr:hover:not(:disabled){background:var(--soft)}.arr:disabled{opacity:.3;cursor:default}
    .found{margin-top:4px;font-size:12.5px;color:var(--muted)}.found b{color:var(--ink)}
    .heard{margin-top:8px;padding:5px 8px;border-left:3px solid var(--cream);background:var(--panel);border-radius:4px;font-size:13px}.heard b{color:var(--cream);margin-right:4px}
    .tl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:13px}.tl .k2{color:var(--muted)}.tl span a + a{margin-left:10px}
    .sent{margin-top:5px;font-size:16px;line-height:1.7}
    [lang=ja]{font-family:"Hiragino Sans","Yu Gothic UI","Yu Gothic","Meiryo","Noto Sans JP",sans-serif}
    .np .w2[lang=ja]{font-family:var(--f)}
    table{border-collapse:collapse;margin-top:5px;width:100%}td{padding:1px 2px;font-size:12px}td:last-child{text-align:right}
    .recb{font-size:14px;padding:8px 16px}.rd{color:#E0605A}.recb.on{background:#A3203A;border-color:#A3203A;color:#fff}
    .take{display:flex;align-items:center;gap:10px;font-size:13px;padding:4px 0}.take .tn{flex:1}
    .pb{width:30px;height:30px;border-radius:50%;padding:0;font-size:13px}.pb.on{background:var(--soft)}
    .x{background:none;border:0;color:var(--muted);font-size:14px;padding:2px 6px;margin:0;cursor:pointer;border-radius:6px}.x:hover{background:var(--soft);color:var(--ink)}
    .rd{color:var(--muted);font-size:14px}.jlp{font-size:10.5px;font-weight:700;background:#2E3237;border-radius:4px;padding:0 4px;margin-left:6px}
    .host{color:var(--cream);font-weight:700;word-break:break-all}
    @media (prefers-reduced-motion:reduce){input.sw::after{transition:none}}`;
  const save = () => B.storage.local.set({ settings });
  function ensureDock() {
    if (host) return;
    loadFont();
    host = document.createElement("div"); host.className = "jls-skip"; host.style.cssText = "all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;";
    shadow = host.attachShadow({ mode: "closed" }); pHost = host; pShadow = shadow;
    shadow.innerHTML = `<style>${DOCK_CSS}</style><div class="pill" id="pill" data-act="restore" role="button" tabindex="0" title="Open the reader" hidden></div>
      <div class="dock" id="dock" role="dialog" aria-label="Japanese Study Reader" hidden><div class="sign"><span class="k" aria-hidden="true">読</span><b>Reader</b><span class="tools"><button class="ib" data-act="min" title="Minimize" aria-label="Minimize">–</button><button class="ib" data-act="close" title="Close" aria-label="Close">✕</button></span></div>
      <div class="tabs" id="tabs" role="tablist"></div><div class="body"><div id="c" role="tabpanel" hidden></div><div id="b" role="tabpanel"></div></div></div>`;
    shadow.addEventListener("change", onDockChange);
    shadow.addEventListener("click", onDockClick);
    shadow.getElementById("pill").addEventListener("keydown", e => { if (e.target.id === "pill" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openFromPill(); } });
    document.documentElement.appendChild(host); if (document.fullscreenElement) placeHosts();
  }
  function onDockChange(e) {
    if (!e.isTrusted) return;
    const k = e.target.dataset && e.target.dataset.k; if (!k) return;
    if (k === "site-off" || k === "site-always") { siteSwitch(k, e.target.checked); return; }
    if (k === "hlAll") { for (const h of HL_KEYS) settings.hl[h] = e.target.checked; settings.goalHl = e.target.checked; }
    else if (k.startsWith("hl.")) settings.hl[k.slice(3)] = e.target.checked;
    else if (k.startsWith("ghl.")) settings.ghl[k.slice(4)] = e.target.checked;
    else if (k.startsWith("glv.")) settings.glvhl[k.slice(4)] = e.target.checked;
    else if (k.startsWith("lv.")) settings.lvhl[k.slice(3)] = e.target.checked; else settings[k] = e.target.checked;
    settings.highlight = HL_KEYS.some(h => settings.hl[h]);
    applyClasses(); save(); nfApply(); if (k.startsWith("osb")) nfShowBtns();
    if (k === "gram" || k.startsWith("ghl.") || k.startsWith("glv.")) gRestyle();
  }
  function onDockClick(e) {
    if (!e.isTrusted) return;
    const actEl = e.target.closest && e.target.closest("[data-act],[data-tab]"); if (!actEl) return;
    if (actEl.dataset.tab) { setTab(actEl.dataset.tab); return; }
    const act = actEl.dataset.act, ai = Number(actEl.dataset.i);
    if (act === "min") { peek = null; settings.minimized = true; if (!settings.badge) forced = true; save(); renderBadge(); return; }
    if (act === "restore") { openFromPill(); return; }
    if (act === "site-off") { siteSwitch("site-off", true); return; }
    if (act === "reload") { location.reload(); return; }
    if (act === "close") { if (rec.st === "recording") recStop(); recStopPlay(); stopAudio(); peek = null; forced = false; if (!siteOff) { settings.badge = false; save(); } renderBadge(); return; }
    if (act === "fold") { const s = actEl.dataset.sec; settings.secOpen[s] = !settings.secOpen[s]; save(); renderBadge(); return; }
    if (act === "rec-toggle") { if (rec.st === "recording") recStop(); else recStart(); return; }
    if (act === "rec-play") { recPlay(ai); return; }
    if (act === "rec-del") { recDel(ai); return; }
    if (act === "opts") { B.runtime.sendMessage({ type: "openOptions" }); return; }
    if (act === "nfview") { settings.subView = actEl.dataset.v; save(); nfApply(); renderBadge(); return; }
    if (act === "nfspeed") { settings.subSpeed = Number(actEl.dataset.v); save(); nfApply(); renderBadge(); return; }
    if (act === "nfsave") { nfSave(); return; }
    if (act === "import") { B.runtime.sendMessage({ type: "openImport" }); return; }
    if (act === "play") playAudio();
    else if (act === "more") { const r = actEl.nextElementSibling; if (r) { r.hidden = !r.hidden; actEl.textContent = r.hidden ? "Show more ▾" : "Show less ▴"; } }
    else if (act.startsWith("addword-")) addWord(act.slice(8)); else if (act.startsWith("gadd-")) gAdd(act.slice(5));
    else if (act === "stg-up" || act === "stg-down") logStage(act === "stg-up" ? 1 : -1, actEl.dataset.card);
    else if (act === "sent-save" || act === "sent-break") queueSentence(curSent, act === "sent-save" ? "save" : "break");
  }
  function setTab(t) {
    // a card opened from the pill (or with the reader closed) is only a peek; choosing a tab keeps the dock open for real
    if (peek && !peek.open) { if (siteOff || !settings.badge) forced = true; settings.minimized = false; }
    tab = t; peek = null; if (t !== "word") settings.tab = t; save(); renderBadge();
  }
  function openFromPill() { settings.minimized = false; save(); renderBadge(); }
  // The toolbar button: open the dock, or close it to its pill
  function toggleDock() {
    if (view() === "panel") { peek = null; if (siteOff) forced = false; else { settings.minimized = true; save(); } }
    else { forced = true; if (!siteOff) { settings.badge = true; settings.minimized = false; save(); } }
    renderBadge();
  }
  function view() {
    if (peek) return "panel";
    if (siteOff) return forced ? "panel" : "hidden";
    if (!forced && !(settings.badge && (phase !== "idle" || subMode || nf.active))) return "hidden";
    return settings.minimized ? "pill" : "panel";
  }
  const dockShown = () => !!host && host.style.display !== "none" && !shadow.getElementById("dock").hidden;
  // A word or grammar point was clicked: show its card on the Word tab
  function showWord() {
    ensureDock();
    if (view() !== "panel") peek = { tab }; else if (!peek && tab !== "word") peek = { tab, open: true };
    tab = "word"; shadow.getElementById("c").scrollTop = 0; renderBadge();
    const body = shadow.querySelector(".body"); if (body) body.scrollTop = 0;
  }
  // A click elsewhere on the page or Escape: the card closes, and the dock goes back to how it was
  function closePopup() {
    stopAudio();
    if (!peek) return;
    const p = peek; peek = null; tab = p.tab === "word" ? (settings.tab || (NFON ? "subs" : "page")) : p.tab;
    renderBadge();
  }
  async function siteSwitch(k, on) {
    const h = location.hostname, list = settings.disabledHosts.filter(x => x !== h);
    if (k === "site-off") {
      if (on) { try { sessionStorage.setItem(OFF_KEY, "1"); } catch (e) {} }
      else { try { sessionStorage.removeItem(OFF_KEY); } catch (e) {} settings.disabledHosts = list; await save(); }
      location.reload(); return;
    }
    if (on) list.push(h);
    settings.disabledHosts = list; await save();
    if (on && !siteOff) { try { sessionStorage.setItem(OFF_KEY, "1"); } catch (e) {} location.reload(); return; }
    renderBadge();
  }
  function siteHtml() {
    const h = location.hostname; if (!h) return "";
    const always = settings.disabledHosts.includes(h);
    return `<div class="grp"><label class="row"><input type="checkbox" class="sw" data-k="site-off"${siteOff ? " checked" : ""}>Turn off on this site</label>
      ${siteOff ? `<label class="row sub"><input type="checkbox" class="sw" data-k="site-always"${always ? " checked" : ""}><span>Always keep it off on <span class="host">${esc(h)}</span></span></label>
      <div class="m" style="padding-left:24px">${always ? "Listed under “Sites turned off” in the options." : "Off until you close this tab."}</div>` : ""}</div>`;
  }
  const dot = (c) => `<span class="dot" style="background:${c}"></span>`;
  const sw = (k, on, dis) => `<input type="checkbox" class="sw" data-k="${k}"${on ? " checked" : ""}${dis ? " disabled" : ""}>`;
  const LV_COL = n => ["", "#B13BF0", "#7B4DFF", "#3D7BFF", "#4FC3F7", "#B4F0FF"][n];   // JLPT words, "ice": N1 purple … N5 pale cyan (content.css matches, at 50%)
  const GLV_COL = n => ["", "#E8541A", "#FF7F1F", "#FFAE2E", "#FFD84A", "#F6F48A"][n];  // JLPT grammar bars, "ember": N1 red-orange … N5 lemon
  const fold = (k, n) => `<button class="fold" data-act="fold" data-sec="${k}" aria-expanded="${!!settings.secOpen[k]}">${n} colours ${settings.secOpen[k] ? "▾" : "▸"}</button>`;
  // Page tab: sentences you can read on top, then Vocab and Grammar side by side, each with its total known (every occurrence)
  // over its unique known (each word or point once), and a bar of the unique ones by stage
  const pctOf = (a, b) => b ? Math.round(1000 * a / b) / 10 : 0;
  function pageHtml(episode) {
    if (phase === "error") return `<div class="box m">Reader error: ${esc(String(errorMsg))}</div>`;
    const s = summary, gs = gsum, ss = sSummarize();
    if (!s && !subMode) return phase === "idle" ? `<div class="m empty">No Japanese found on this page yet.</div>` : `<div class="m empty">Loading the dictionary…</div>`;
    const name = { mastered: "Mastered", learned: "Learning", studying: "Studying", discovered: "Discovering", "not-started": "Not started", none: "Not on your list" };
    const seg = (parts, tot) => `<div class="seg">${parts.map(([k, n]) => n ? `<i style="width:${100 * n / Math.max(1, tot)}%;background:${SC[k]}" title="${name[k]}: ${n}"></i>` : "").join("")}</div>`;
    const stat = (lab, a, b, unit) => `<div class="st2"><div class="l">${lab}</div><div class="v"><b>${pctOf(a, b)}%</b><span class="m">${a} / ${b}${unit ? " " + unit : ""}</span></div></div>`;
    let h = "";
    if (ss) h += `<div class="box"><div class="stat"><span class="n">${ss.pct}%</span><span class="t">sentences you can read</span><span class="m">${ss.ok} / ${ss.total}</span></div>
      <div class="m" style="margin-top:4px">Every word and grammar point in them is known.${phase === "working" ? " Still reading the page…" : ""}</div></div>`;
    else if (!s) h += `<div class="box"><div class="big">Subtitle mode</div><div class="m">${data ? "Right-click a subtitle word for its card." : "No words imported yet, so nothing is coloured. Open Settings and press Import."}</div></div>`;
    const used = new Set();
    let vCol = "", gCol = "";
    if (s) {
      const u = s.uniq, parts = [["mastered", u.mastered], ["learned", u.learned], ["studying", u.studying], ["discovered", u.discovered], ["not-started", u.notStarted || 0], ["none", u.unknown]];
      parts.forEach(([k, n]) => { if (n) used.add(k); });
      vCol = `<div class="box col"><div class="ch">Vocab</div>${stat("Total known", s.knownOcc, s.totalOcc, "")}${stat("Unique", s.knownUniq, s.totalUniq, "")}${seg(parts, s.totalUniq)}</div>`;
    }
    if (gs) {
      const parts = G_BANDS.map(bd => [bd, gs.band[bd]]); parts.forEach(([k, n]) => { if (n) used.add(k); });
      gCol = `<div class="box col"><div class="ch">Grammar</div>${stat("Total known", gs.knownOcc, gs.totalOcc, "")}${stat("Unique", gs.knownUniq, gs.totalUniq, "")}${seg(parts, gs.totalUniq)}</div>`;
    }
    if (vCol || gCol) h += `<div class="cols">${vCol}${gCol}</div><div class="keyrow" style="margin-top:8px">${["mastered", "learned", "studying", "discovered", "not-started", "none"].filter(k => used.has(k)).map(k => `<span style="--c:${SC[k]}">${name[k]}</span>`).join("")}</div>`;
    if (!episode) h += `<div class="m" style="margin-top:8px">${artState === "article" ? "Counting this article only. Menus, sidebars and links around it are left out." : artState === "none" ? "No article found, so this counts the whole page." : "Counting the whole page."} Change this in All options.</div>`;
    return h;
  }
  function settingsHtml() {
    const vAll = HL_KEYS.every(k => settings.hl[k]) && settings.goalHl, so = settings.secOpen;
    return `<div style="margin-top:6px"><label class="row">${sw("furigana", settings.furigana)}Furigana on unlearned kanji</label>
      <label class="row">${sw("dict", settings.dict)}Open the word card on click</label>
      <label class="row sub">${sw("autoplay", settings.autoplay, !settings.dict)}Play audio when a word is clicked</label>
      ${subMode ? `<label class="row">${sw("gloss", settings.gloss)}English under words you don't know</label>` : ""}
      ${settings.hlMode === "jlpt" ? `<div class="row"><label class="row" style="padding:0">${sw("lvOn", settings.lvOn)}<b>Highlight by JLPT level</b></label>${fold("lv", 5)}</div>
      ${so.lv ? [5, 4, 3, 2, 1].map(n => `<label class="row sub">${sw("lv." + n, settings.lvhl[n] !== false, !settings.lvOn)}${dot(LV_COL(n))}N${n}</label>`).join("") : ""}` : `<div class="row"><label class="row" style="padding:0">${sw("hlAll", vAll)}<b>Highlight vocab</b></label>${fold("hl", 5)}</div>
      ${so.hl ? HL_KEYS.map(k => `<label class="row sub">${sw("hl." + k, settings.hl[k])}${dot(SC[k])}${G_NAME[k]}</label>`).join("") + `<label class="row sub">${sw("goalHl", settings.goalHl)}${dot(SC.none)}${GOAL_TXT()}</label>` : ""}`}
      <div class="row"><label class="row" style="padding:0">${sw("gram", settings.gram)}<b>Underline grammar</b></label>${fold("gram", settings.hlMode === "jlpt" ? 6 : G_BANDS.length)}</div>
      ${so.gram ? (settings.hlMode === "jlpt" ? ["5", "4", "3", "2", "1", "x"].map(n => `<label class="row sub">${sw("glv." + n, settings.glvhl[n] !== false, !settings.gram)}${dot(n === "x" ? "#7D8388" : GLV_COL(+n))}${n === "x" ? "Casual, Kansai, no level" : "N" + n}</label>`).join("") : G_BANDS.map(bd => `<label class="row sub">${sw("ghl." + bd, settings.ghl[bd] !== false, !settings.gram)}${dot(SC[bd])}${bd === "none" ? GOAL_TXT() : G_NAME[bd]}</label>`).join("")) : ""}
      ${NFON ? `<div class="row"><b>Subtitles (Netflix)</b><button class="fold" data-act="fold" data-sec="subs" aria-expanded="${!!so.subs}">${so.subs ? "▾" : "▸"}</button></div>
      ${so.subs ? nfSettingsHtml() + `<div class="box"><div class="m">On-screen buttons</div><label class="row">${sw("osbArrows", settings.osbArrows !== false)}‹ › Previous and next line</label><label class="row">${sw("osbRepeat", settings.osbRepeat !== false)}↻ Repeat line, and repeat at 80%</label><div class="m">Bottom left of the video. They show when you move the mouse.</div></div>` : ""}` : ""}
      ${siteHtml()}</div>
      <div class="two"><button class="bt pri" data-act="import">Import</button><button class="bt" data-act="opts">All options</button></div>`;
  }
  function recordHtml() {
    const recing = rec.st === "recording";
    let h = `<button class="bt recb full${recing ? " on" : ""}" data-act="rec-toggle">${recing ? "■ Stop " + fmtT(Date.now() - rec.t0) : `<span class="rd">●</span> Record`}</button>`;
    if (rec.err) h += `<div class="m" style="margin-top:4px">${esc(rec.err)}</div>`;
    h += `<div style="margin-top:6px">` + rec.takes.map((t, i) => `<div class="take"><button class="bt pb${rec.playing === i ? " on" : ""}" data-act="rec-play" data-i="${i}" title="${rec.playing === i ? "Stop" : "Play"}">${rec.playing === i ? "■" : "▶"}</button><span class="tn">Take ${t.n}</span><span class="m">${fmtT(t.dur)}</span><button class="x" data-act="rec-del" data-i="${i}" title="Delete">✕</button></div>`).join("") + `</div>`;
    return h + `<div class="m" style="margin-top:4px">Record yourself and compare with the page's audio. Takes are not saved.</div>`;
  }
  function renderBadge() {
    const v = view();
    if (v === "hidden") { if (host) host.style.display = "none"; return; }
    ensureDock(); host.style.display = "";
    const pill = shadow.getElementById("pill"), dock = shadow.getElementById("dock"), b = shadow.getElementById("b"), c = shadow.getElementById("c"), tabs = shadow.getElementById("tabs");
    pill.hidden = v !== "pill"; dock.hidden = v !== "panel";
    if (v === "pill") {
      const s = summary, gs = gsum;
      const ss = sSummarize();
      pill.innerHTML = `<span class="k" aria-hidden="true">読</span>${rec.st === "recording" ? `<span class="rd">●</span> ${fmtT(Date.now() - rec.t0)}` : ""}`
        + (ss ? `<span class="pt"><span><b>${ss.pct}%</b> <span class="m">sentences you can read</span></span>${s || gs ? `<span class="m2">${s ? `Vocab <b>${pctOf(s.knownOcc, s.totalOcc)}%</b>` : ""}${s && gs ? " · " : ""}${gs ? `Grammar <b>${pctOf(gs.knownOcc, gs.totalOcc)}%</b>` : ""} known</span>` : ""}</span>` : `<span class="m">${subMode ? "字幕" : "Reader"}</span>`)
        + (needReload ? `<button class="bt pri rl" data-act="reload" title="Reload the page to apply your new setting">Reload</button>` : "")
        + (location.hostname ? `<button class="ib pwr" data-act="site-off" title="Turn off on this site (the page reloads)" aria-label="Turn off on this site"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.5v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M4.6 3.9a5.2 5.2 0 1 0 6.8 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg></button>` : "");
      return;
    }
    if (siteOff) { tabs.hidden = true; c.hidden = true; b.hidden = false; b.innerHTML = `<div class="box"><b>The reader is off on this site.</b><div class="m">Switch it back on here. The page reloads.</div></div>${siteHtml()}<button class="bt full" data-act="opts">All options</button>`; return; }
    tabs.hidden = false;
    tabs.innerHTML = TABS.map(([k, n]) => `<button role="tab" class="tab${tab === k ? " on" : ""}" aria-selected="${tab === k}" data-tab="${k}">${n}</button>`).join("");
    c.hidden = tab !== "word"; b.hidden = tab === "word";
    if (tab === "word") { if (!c.innerHTML) c.innerHTML = `<div class="m empty">Click a word on the page${settings.gram ? " (or the grammar bar under it)" : ""} to see its card here.${subMode ? " On subtitles, right-click a word." : ""}</div>`; return; }
    b.innerHTML = (needReload ? RELOAD_BOX : "") + (tab === "subs" ? subsHtml() : tab === "page" ? pageHtml() : tab === "settings" ? settingsHtml() : recordHtml());
  }


  // ---- recorder (a few takes, kept only in memory so you can compare them with the site's audio) ----
  const rec = { st: "idle", takes: [], playing: -1, src: null, t0: 0, timer: 0, err: "", mr: null, stream: null, chunks: [], n: 0 };
  const REC_MAX_MS = 3 * 60 * 1000;   // a forgotten recording stops itself after 3 minutes
  const fmtT = (ms) => { const sec = Math.max(0, Math.round(ms / 1000)); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); };
  function recStopPlay() { try { if (rec.src) { rec.src.onended = null; rec.src.stop(); } } catch (e) {} rec.src = null; rec.playing = -1; }
  async function recStart() {
    if (rec.st !== "idle") return;   // a second click while the microphone prompt is open
    rec.st = "starting"; rec.err = ""; recStopPlay(); try { stopAudio(); } catch (e) {}
    try {
      if (!window.isSecureContext || !navigator.mediaDevices || !window.MediaRecorder) throw new Error("unsupported");
      rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      rec.st = "idle";
      rec.err = e && e.name === "NotAllowedError" ? "Microphone blocked. Allow it for this site in the address bar." : !window.isSecureContext ? "Recording only works on secure (https) pages." : "No microphone found, or recording isn't available here.";
      renderBadge(); return;
    }
    rec.chunks = []; const mr = new MediaRecorder(rec.stream); rec.mr = mr;
    mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
    mr.onstop = () => {
      try { rec.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      clearInterval(rec.timer); const dur = Date.now() - rec.t0;
      const blob = new Blob(rec.chunks, { type: mr.mimeType || "audio/webm" }); rec.st = "idle";
      if (blob.size) { rec.takes.push({ blob, dur, buf: null, n: ++rec.n }); while (rec.takes.length > 3) rec.takes.shift(); }
      renderBadge();
    };
    mr.start(); rec.t0 = Date.now(); rec.st = "recording";
    rec.timer = setInterval(() => { if (Date.now() - rec.t0 >= REC_MAX_MS) recStop(); renderBadge(); }, 250); renderBadge();
  }
  function recStop() { try { if (rec.mr && rec.mr.state !== "inactive") rec.mr.stop(); } catch (e) {} }
  window.addEventListener("pagehide", () => { recStop(); recStopPlay(); });   // never leave the microphone on after the page goes away
  async function recPlay(i) {
    if (rec.playing === i) { recStopPlay(); renderBadge(); return; }
    recStopPlay(); try { stopAudio(); } catch (e) {}
    const tk = rec.takes[i]; if (!tk) return;
    const ctx = getCtx(); if (!ctx) { rec.err = "Audio playback isn't available here."; renderBadge(); return; }
    try {
      if (!tk.buf) tk.buf = await ctx.decodeAudioData(await tk.blob.arrayBuffer());
      const src = ctx.createBufferSource(); src.buffer = tk.buf; src.connect(ctx.destination);
      src.onended = () => { if (rec.src === src) { rec.src = null; rec.playing = -1; renderBadge(); } };
      const now = rec.takes.indexOf(tk); if (now < 0) return;   // the take was deleted while it was being decoded
      rec.src = src; rec.playing = now; src.start(); rec.err = "";
    } catch (e) { rec.err = "Couldn't play that take."; }
    renderBadge();
  }
  function recDel(i) { if (rec.playing === i) recStopPlay(); else if (rec.playing > i) rec.playing--; rec.takes.splice(i, 1); renderBadge(); }

  // ---- audio ----
  let actx = null, curSrc = null, curAudio = null;
  function getCtx() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) { actx = null; } return actx; }
  function setAudStatus(t) { const el = pShadow && pShadow.getElementById("aud"); if (el) el.textContent = t || ""; }
  function stopAudio() { try { if (curSrc) curSrc.stop(); } catch (e) {} curSrc = null; try { speechSynthesis.cancel(); } catch (e) {} }
  function speak(text) {
    try {
      const voices = speechSynthesis.getVoices().filter(v => /^ja/i.test(v.lang));
      if (!voices.length) { setAudStatus("No recording found, and no Japanese voice is installed."); return; }
      const u = new SpeechSynthesisUtterance(text); u.lang = "ja-JP"; u.voice = voices[0]; u.rate = 0.9;
      speechSynthesis.cancel(); speechSynthesis.speak(u); setAudStatus("No recording found — using your computer's voice.");
    } catch (e) { setAudStatus("Audio unavailable."); }
  }
  // Recordings are fetched once per word and kept for this page; with autoplay on, the fetch starts as soon as the word is clicked,
  // alongside the dictionary lookup, instead of after it (the wait before the sound was the two one after the other).
  const audioCache = new Map();
  function audioFor(kanji, kana) {
    const k = kanji + "|" + kana; if (audioCache.has(k)) return audioCache.get(k);
    const p = B.runtime.sendMessage({ type: "audio", kanji, kana }).catch(() => null).then(r => { if (!r || !r.ok) audioCache.delete(k); return r; });
    audioCache.set(k, p); if (audioCache.size > 200) audioCache.delete(audioCache.keys().next().value);
    return p;
  }
  const kataHira = t => String(t || "").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  async function playAudio() {
    if (!curAudio) return;
    const ctx = getCtx(); stopAudio(); setAudStatus("…");
    const res = await audioFor(curAudio.kanji, curAudio.kana);
    if (res && res.ok && ctx) {
      try {
        const bin = atob(res.b64), arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const buf = await ctx.decodeAudioData(arr.buffer);
        const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(); curSrc = src; setAudStatus("");
        return;
      } catch (e) {}
    }
    speak(curAudio.kana || curAudio.kanji);
  }


  // ---- flashcard stages (read from the export; up/down moves are logged and exported back to the app) ----
  let curTr = null, curKey = "", curEntry = null;
  const dayKey = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  // One move per card (meaning or reading) per direction per day. Moves from before e.03.000 have no card and moved both.
  const chgId = (srsId, dir, card) => srsId + "|" + (card ? card + "|" : "") + (dir > 0 ? "up" : "down") + "|" + dayKey();
  const KC = ["NS", "D1", "D2", "D3", "S1", "S2", "S3", "L1", "L2", "L3", "M"];   // the Kanji flashcards' 10 steps (app 0.00.06.000 and later), as stations
  const kcol = n => n >= 10 ? SC.mastered : n >= 7 ? SC.learned : n >= 4 ? SC.studying : n >= 1 ? SC.discovered : SC["not-started"];
  function stgHtml(changes) {
    const tr = curTr; if (!tr || !tr.srsId || !tr.stages) return "";
    const lab = { m: "Meaning", r: "Reading" }, today = "|" + dayKey();
    const rows = ["m", "r"].filter(k => Number.isInteger(tr.stages[k])).map(k => {
      const mine = changes.filter(x => x.srsId === tr.srsId && !x.exported && (x.card || k) === k);
      const a = tr.stages[k], b = Math.max(1, Math.min(10, a + mine.reduce((t, x) => t + x.dir, 0)));
      const did = d => mine.some(x => x.dir === d && x.id.endsWith(today));
      return `<div class="mv"><span class="lab">${lab[k]}</span>${b !== a ? `<span class="code was">${KC[a]}</span><span class="m">→</span>` : ""}<span class="code" style="color:${kcol(b)}">${KC[b]}</span>`
        + `<span class="sp m">${b > a ? "moved forward" : b < a ? "moved back" : ""}</span>`
        + `<button class="arr" data-act="stg-down" data-card="${k}" title="Move the ${lab[k].toLowerCase()} card back" aria-label="Move the ${lab[k].toLowerCase()} card back"${did(-1) || b <= 1 ? " disabled" : ""}>‹</button>`
        + `<button class="arr" data-act="stg-up" data-card="${k}" title="Move the ${lab[k].toLowerCase()} card forward" aria-label="Move the ${lab[k].toLowerCase()} card forward"${did(1) || b >= 10 ? " disabled" : ""}>›</button></div>`;
    });
    return `<div class="box"><div class="lbl"><b>Kanji flashcards</b><span class="m">as of last import</span></div>${rows.join("")}<div class="m" id="stgmsg"></div></div>`;
  }
  // Your list row for a word: by the spelling on the page, or by another spelling of the same dictionary entry (ほんと on a 本当 card)
  function trackerRow(key, e, card) {
    if (!idx) return null;
    const r = idx.info.get(key) || (card && idx.info.get(card)); if (r) return r;
    if (e) { const f = (e.k.length ? e.k : e.r).find(x => idx.info.has(x)); if (f) return idx.info.get(f); }
    return null;
  }
  function inTracker(key, e) { return !!trackerRow(key, e); }
  // Words queued for export but not exported yet: no red "not on your list" highlight, and the card says so
  let queued = new Set();
  const setQueued = list => { queued = new Set((list || []).filter(a => a && !a.exported).map(a => a.key)); };
  function markQueued() { for (const el of document.querySelectorAll(".jls-w[data-jl], .jls-lw[data-jl], [data-q]")) { const m = meta.get(el); if (m) el.toggleAttribute("data-q", queued.has(m.key)); } }
  // How a word goes on your list: the spelling you saw when it's in kana and is a usual way to write it (ギター, ダメ, ある),
  // never a rare kanji for a word that's usually written in kana; kanji words keep their kanji with a hiragana reading.
  function addForms(e, seen) {
    const isK = t => /[\u3400-\u9fff々]/.test(t), kata = t => /[ァ-ヺ]/.test(t), lf = e.d || e.k[0] || e.r[0] || "", rd = e.r.find(x => !kata(x)) || e.r[0] || "";
    if (isK(seen) && e.k.includes(seen)) return { kanji: seen, hiragana: rd };
    if (seen && !isK(seen) && (kata(seen) || !isK(lf) || !e.k.length)) return { kanji: "", hiragana: e.r.includes(seen) ? seen : isK(lf) ? e.r[0] || seen : lf };
    return isK(lf) ? { kanji: lf, hiragana: rd } : { kanji: "", hiragana: lf || rd };
  }
  async function addWord(status) {
    if (!curEntry) return;
    const label = { learned: "Learning 1", studying: "Studying 1", discovered: "Discovering 1" }[status] || "Discovering 1";
    const st = await B.storage.local.get("added"); const added = st.added || [];
    const { kanji, hiragana } = addForms(curEntry, curKey), e = curEntry;
    const msg = pShadow.getElementById("addmsg"), btns = pShadow.querySelectorAll('[data-act="addword-discovered"],[data-act="addword-studying"],[data-act="addword-learned"]');
    if (inTracker(curKey, e)) { if (msg) msg.textContent = "Already on your Vocab list."; btns.forEach(b => { b.disabled = true; }); return; }
    const queuedItem = added.find(a => a.key === curKey && !a.exported);
    if (queuedItem) { queuedItem.status = status; }                      // not exported yet: just change which status it will be added with
    else {
      const meaning = e.s.slice(0, 2).map(x => x.g).join(" / ").slice(0, 100);
      added.push({ key: curKey, kanji, hiragana, meaning, level: e.l ? "N" + e.l : "", status, at: Date.now(), exported: false });
    }
    await B.storage.local.set({ added }); setQueued(added); markQueued();
    btns.forEach(b => { b.disabled = b.dataset.act === "addword-" + status; });
    if (msg) msg.textContent = `Queued as ${label}. Export your changes from the extension options, then import them in Hermes.`;
  }
  async function logStage(dir, card) {
    if (!curTr || !curTr.srsId || (card !== "m" && card !== "r")) return;
    const st = await B.storage.local.get("changes"); const changes = st.changes || [];
    const id = chgId(curTr.srsId, dir, card);
    if (!changes.some(x => x.id === id)) { changes.push({ id, srsId: curTr.srsId, card, dir, at: Date.now(), word: curKey, exported: false }); await B.storage.local.set({ changes }); }
    pShadow.getElementById("stg").innerHTML = stgHtml(changes);
    const msg = pShadow.getElementById("stgmsg"); if (msg) msg.textContent = (card === "m" ? "Meaning" : "Reading") + " card moved " + (dir > 0 ? "forward" : "back") + ". Export your changes from the reader's options, then import them in Hermes.";
  }


  // ---- dictionary popup ----
  const esc = (s) => String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const VNAMES = ["Not started", "Discovering 1", "Discovering 2", "Discovering 3", "Studying 1", "Studying 2", "Studying 3", "Learning 1", "Learning 2", "Learning 3", "Mastered"];
  const ST = { mastered: ["Mastered", SC.mastered], learned: ["Learning", SC.learned], studying: ["Studying", SC.studying], discovered: ["Discovering", SC.discovered], "not-started": ["Not started", SC["not-started"]] };
  // the standard word card of Hermes: gold word, type tag bottom-left, station code in the middle (the only coloured part), N level bottom-right
  const plate = (word, rd, g, code, col, lv) => { const n = [...String(word)].length; return `<div class="np"><div class="w2${n > 5 ? " xs" : n > 3 ? " sm" : ""}" lang="ja">${esc(word)}${rd && rd !== word ? `<small>${esc(rd)}</small>` : ""}</div><div class="bt2"><span class="ty${g ? " g" : ""}" title="${g ? "Grammar" : "Vocab"}">${g ? "G" : "V"}</span><span class="code" style="color:${col}">${esc(code)}</span><span class="nl">${esc(lv)}</span></div></div>`; };
  const SPK = `<button class="spk" data-act="play" title="Play audio" aria-label="Play audio">🔊</button>`;
  function ensurePopup() { ensureDock(); }
  const jlHtml = l => !l ? `<span class="chip" title="Not on the JLPT word lists: usually a rare word, though a few everyday words are missing from the lists">No JLPT level</span>` : l >= settings.goalLevel ? `<span class="chip ok">within your N${settings.goalLevel} goal</span>` : `<span class="chip">above your N${settings.goalLevel} goal</span>`;
  // ---- sentences: the one a word or grammar point sits in, kept for Saved Sentences or the Breakdown in Hermes ----
  let curSent = "";
  const BLOCKY = el => { if (!el || el.nodeType !== 1) return false; if (INLINE.has(el.tagName)) return false; const d = getComputedStyle(el).display; return !/^inline/.test(d) && d !== "contents"; };
  // Text that isn't part of the sentence: furigana (ruby, Language Reactor's .translit), Language Reactor's word cards (.tt: English, 話す + ます),
  // this extension's own English row and badge, and anything the page keeps hidden
  const NOT_SENT = ["jls-skip", "tt", "translit", "jls-gl", "jls-glossrow"];
  const TRANSLATION = /translation/i;   // Language Reactor's English line (#lln-translations and the like)
  const notSentence = q => { const t = q.tagName; return t === "RT" || t === "RP" || t === "SCRIPT" || t === "STYLE" || t === "TEMPLATE" || isFuri(q) || (q.classList && NOT_SENT.some(c => q.classList.contains(c))) || TRANSLATION.test(q.id || "") || TRANSLATION.test(typeof q.className === "string" ? q.className : "") || hidden(q); };
  const tidySent = t => t.replace(/\s+/g, " ").trim().replace(/^[.…・\s]+|[.…・\s]+$/g, "").trim().slice(0, 300);   // no stray "..." from subtitles
  function sentenceAround(node, off) {   // the sentence around a spot in the page: from the last 。！？ before it to the next one after it
    const el0 = node.nodeType === 1 ? node : node.parentElement, subs = el0 && el0.closest && el0.closest("#lln-subs");
    let blk = el0; if (subs) blk = subs; else while (blk && !BLOCKY(blk) && blk.parentElement) blk = blk.parentElement; if (!blk) return "";   // a Language Reactor subtitle: its Japanese line only
    let txt = "", at = -1;
    const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT, { acceptNode: n => { for (let q = n.parentElement; q && q !== blk.parentElement; q = q.parentElement) if (notSentence(q)) return NodeFilter.FILTER_REJECT; return NodeFilter.FILTER_ACCEPT; } });
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (at < 0 && (n === node || node.contains && node.contains(n))) at = txt.length + (n === node ? off : 0); txt += n.nodeValue; }
    if (at < 0) at = 0;
    const END = /[。！？!?\n]/; let a = at, b = at;
    while (a > 0 && !END.test(txt[a - 1])) a--;
    while (b < txt.length && !END.test(txt[b])) b++;
    if (b < txt.length) b++;   // keep the 。
    return tidySent(txt.slice(a, b));
  }
  const sentButtons = () => curSent ? `<div class="box"><div class="m">This sentence</div><div class="sent" lang="ja">${esc(curSent)}</div>
    <div class="two"><button class="bt" data-act="sent-save" title="Save it to Saved Sentences in Hermes">＋ Save sentence</button><button class="bt" data-act="sent-break" title="Copy it and open Hermes' Breakdown page">Break down ↗</button></div><div class="m" id="sentmsg"></div></div>` : "";
  async function queueSentence(ja, kind, fromMenu) {
    ja = String(ja || "").replace(/\s+/g, " ").trim().slice(0, 300); if (!ja || !JP.test(ja)) { toast("Select some Japanese text first."); return; }
    if (kind === "break") {   // straight to Hermes: the sentence is copied, and Hermes opens on the Breakdown page ready for it
      let r = null; try { r = await B.runtime.sendMessage({ type: "openHermes", text: ja }); } catch (e) {}
      sayDone(r && r.ok ? "Copied. Hermes is opening on the Breakdown page: paste the sentence there (Ctrl+V or ⌘V) and it breaks it down." : "Hermes is opening, but the sentence couldn't be copied. Copy it from here and paste it on the Breakdown page.");
      return;
    }
    const st = await B.storage.local.get("sents"); const list = st.sents || [];
    if (list.some(x => !x.exported && x.ja === ja && x.kind === kind)) { sayDone("Already waiting for Saved Sentences."); return; }
    list.push({ ja, kind, url: location.href.slice(0, 300), at: Date.now(), exported: false }); await B.storage.local.set({ sents: list });
    sayDone("Saved for Saved Sentences. Export your changes from the extension options, then import them in Hermes.");
    function sayDone(t) { const m = !fromMenu && dockShown() && tab === "word" && pShadow.getElementById("sentmsg"); if (m) m.textContent = t; else toast(t, ja); }
  }
  function toast(t, ja) {   // a short note in the popup's place, for the right-click menu
    ensurePopup(); const box = pShadow.getElementById("c");
    box.innerHTML = `<div class="box">${ja ? `<div class="sent" lang="ja">${esc(ja)}</div>` : ""}<div class="m" style="margin-top:6px">${esc(t)}</div></div>`;
    showWord(); clearTimeout(toast.t); toast.t = setTimeout(() => { if (box.querySelector(".sent") || !ja) closePopup(); }, 5000);
  }
  // Both popups use one order: the word or point with its speaker, its level, the first two meanings (more on request),
  // dictionary / explanation links, your list (add or stage buttons), then the sentence it sits in.
  const moreHtml = (shown, rest) => shown + (rest ? `<button class="more" data-act="more">Show more ▾</button><div class="rest" hidden>${rest}</div>` : "");
  const linkRows = rows => `<div class="box"><div class="tl">${rows.map(([k, links]) => `<span class="k2"${k === "日本語" ? ' lang="ja"' : ""}>${k}</span><span>${links.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join("")}</span>`).join("")}</div></div>`;
  function kanaRomaji(t) {   // Hepburn, as Hermes writes it for the Word Usage link; "" when the reading isn't plain kana
    const h = String(t || "").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
    if (!/^[ぁ-ゖー]+$/.test(h)) return "";
    const L = "あ a い i う u え e お o か ka き ki く ku け ke こ ko さ sa し shi す su せ se そ so た ta ち chi つ tsu て te と to な na に ni ぬ nu ね ne の no は ha ひ hi ふ fu へ he ほ ho ま ma み mi む mu め me も mo や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa ゐ i ゑ e を o ん n が ga ぎ gi ぐ gu げ ge ご go ざ za じ ji ず zu ぜ ze ぞ zo だ da ぢ ji づ zu で de ど do ば ba び bi ぶ bu べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ゔ vu ぁ a ぃ i ぅ u ぇ e ぉ o".split(" ");
    const M = {}; for (let i = 0; i < L.length; i += 2) M[L[i]] = L[i + 1];
    const Y = { "ゃ": "a", "ゅ": "u", "ょ": "o" };
    let out = "", dbl = false;
    for (let i = 0; i < h.length; i++) {
      const c = h[i], n = h[i + 1];
      if (c === "っ") { dbl = true; continue; }
      if (c === "ー") { out += out.slice(-1); continue; }
      let r = M[c] || "";
      if (n && Y[n] && r) { r = /^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) + Y[n] : r.slice(0, -1) + "y" + Y[n]; i++; }
      if (dbl && r) { r = (r.startsWith("ch") ? "t" : r[0]) + r; dbl = false; }
      out += r;
    }
    return out;
  }
  const ADDN = { learned: "Learning 1", studying: "Studying 1", discovered: "Discovering 1" };
  const addButtons = (pre, q) => `<div class="two add">${[["discovered", "Discovering"], ["studying", "Studying"], ["learned", "Learning"]].map(([k, n]) => `<button class="bt" style="--c:${SC[k]}" data-act="${pre}-${k}" title="Add at ${n} 1"${q === k ? " disabled" : ""}>${n}</button>`).join("")}</div>`;
  async function openPopup(el) {
    ensurePopup(); curGrammar = null;
    const mt = meta.get(el); if (!mt) return; const key = mt.key, rd = mt.rd;
    if (settings.autoplay && rd && JP.test(key)) audioFor(key, kataHira(rd));   // start the recording now; the card uses it if the dictionary agrees on the word
    curSent = sentenceAround(el, 0);
    const box = pShadow.getElementById("c");
    box.innerHTML = `<div class="hd">${plate(key, "", false, "…", SC.none, "—")}<div class="meta m">Looking up…</div></div>`;
    showWord();
    let res; try { res = await B.runtime.sendMessage({ type: "define", key, rd, sf: mt.sf || "" }); } catch (e) { res = { ok: false, error: String(e) }; }
    const tr = trackerRow(key, res && res.ok && res.entries.length ? res.entries[0] : null, mt.card);
    curTr = tr || null; curKey = key;
    let changes = [], addedList = []; try { const g = await B.storage.local.get(["changes", "added"]); changes = g.changes || []; addedList = g.added || []; } catch (e) {}
    curAudio = null; curEntry = null;
    const q = encodeURIComponent(key);
    const rom = kanaRomaji(res && res.ok && res.entries.length ? res.entries[0].r[0] : key);   // the same links, in the same order, as the Vocab list in Hermes
    const links = `<div class="box"><div class="lk">${[["https://takoboto.jp/?q=" + q, "Takoboto"], ["https://jisho.org/search/" + q, "Jisho"], ["https://jiten.moe/parse?text=" + q, "Jiten"], ...(rom ? [["https://www.japanesevocabmaker.com/usage/" + encodeURIComponent(rom), "Word Usage"]] : [])]
      .map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join("")}</div></div>`;
    let hdr = "", level = "", defs, top, rdOf = "";
    const sg0 = tr ? JLS.stageOf(tr) : -1, code = tr ? CODES[sg0] : "—", col = tr ? SC[JLS.bandOf(sg0)] : SC.none;
    const ok = res && res.ok && res.entries.length;
    if (ok) {
      curEntry = res.entries[0]; const e0 = res.entries[0]; curAudio = { kanji: e0.k.find(x => x === key) || e0.k[0] || e0.r[0], kana: e0.r[0] };
      const sense = (s, q) => `<div class="sense">${q + 1}. ${esc(s.g)} <span class="pos">${esc(s.p.join(", "))}</span></div>`;
      const head = res.from ? ([...e0.k, ...e0.r].includes(mt.sf) ? mt.sf : (e0.k[0] || e0.r[0])) : key;   // ください: its own entry, from くださる
      const pot = res.pot && !res.pot.also ? res.pot : null;   // 買える: shown with the 買う entry
      top = plate(head, pot ? pot.rd : res.hon && res.hon.rd ? res.hon.rd : e0.r.join("、"), false, code, col, e0.l ? "N" + e0.l : "—");
      hdr = `${res.from ? `<div class="m">From ${esc(res.from)}</div>` : ""}${res.hon ? (res.hon.text ? `<div class="m">${esc(res.hon.text)}</div>` : res.hon.sound ? `<div class="m">Short or stretched form of ${esc(res.hon.plain)}: ${esc(res.hon.gloss)}</div>` : `<div class="m">Polite form of ${esc(res.hon.plain)}: ${esc(res.hon.gloss)}</div>`) : ""}${pot ? `<div class="m">Potential form of ${esc(pot.plain)}${pot.casual ? " (casual, without ら)" : ""}: ${esc(pot.can)}</div>` : ""}`;
      level = jlHtml(e0.l);
      let rest = e0.s.slice(2).map((s, q) => sense(s, q + 2)).join("");
      if (e0.k.length > 1 || (e0.k.length && key !== e0.k[0])) rest += `<div class="m">Spellings: ${esc(e0.k.join("・"))}</div>`;
      if (e0.d && e0.d !== key) rest += `<div class="m">Usually written ${esc(e0.d)}</div>`;
      (e0.n || []).forEach(([lab, txt]) => { rest += `<div class="m">${esc(lab)}: ${esc(txt)}</div>`; });
      if (res.pot && res.pot.also) rest += `<div class="m">Can also be the potential form of ${esc(res.pot.plain)}: ${esc(res.pot.can)}</div>`;
      res.entries.slice(1).forEach(e => {
        const word = e.k.length ? e.k[0] : e.r[0];
        rest += `<div class="ent"><span class="w" style="font-size:17px">${esc(word)}</span> <span class="rd">${esc(e.r.join("、"))}</span>${e.l ? `<span class="jlp">N${e.l}</span>` : ""}${e.k.length > 1 ? `<div class="m">${esc(e.k.join("・"))}</div>` : ""}${e.s.map(sense).join("")}</div>`;
      });
      defs = `<div class="defs">${moreHtml(e0.s.slice(0, 2).map(sense).join(""), rest)}</div>`;
    } else {
      top = plate(key, "", false, code, col, "—");
      defs = `<div class="m defs">${res && res.ok === false ? "Dictionary error: " + esc(res.error) : (res && res.snd ? "Laughter or a sound effect (no dictionary entry)." : res && res.name ? (typeof res.name === "string" ? res.name + "." : "Proper noun (a name or place).") : res && res.frag ? "A leftover piece of a word (the splitter cut it)." : "No dictionary entry found.")}</div>`;
    }
    let list;
    if (tr) {
      const sg = JLS.stageOf(tr), col = (ST[JLS.bandOf(sg)] || ST["not-started"])[1];
      list = `<div class="box"><div class="lbl"><span><b style="color:${col}">${VNAMES[sg]}</b> <span class="m">on your Vocab list${tr.level ? " · " + esc(tr.level) : ""}</span></span></div>${tr.meaning ? `<div class="m">${esc(tr.meaning)}</div>` : ""}</div>` + `<div id="stg">${stgHtml(changes)}</div>`;
    } else {
      const known = inTracker(key, ok ? res.entries[0] : null), qi = addedList.find(a => a.key === key && !a.exported), qs = qi ? (qi.status || "discovered") : "";
      list = `<div class="box"><div class="lbl"><b>${known ? "On your Vocab list" : qi ? "Saved, waiting for export" : "Not on your Vocab list"}</b></div>`
        + (!known && ok ? addButtons("addword", qs) + `<div class="m" id="addmsg">${qs ? "Queued as " + (ADDN[qs] || ADDN.discovered) + "." : ""}</div>` : "") + `</div>`;
    }
    box.innerHTML = `<div class="hd">${top}<div class="meta"><div class="tl1">${curAudio ? SPK : ""}${level}</div>${defs}</div></div>` + hdr + `<div class="m" id="aud"></div>` + links + list + sentButtons();
  }
  // ---- grammar popup: the same order, with the coloured bar as its level ----
  let curGrammar = null, curFound = "";
  function gLinks(g) {
    const q = encodeURIComponent(g.q), nj = Array.isArray(g.nj) ? g.nj : [], NJ = "https://www2.ninjal.ac.jp/bunkeibank/";
    const njL = nj.length ? nj.slice(0, 3).map(x => [NJ + "headwords/" + encodeURIComponent(x) + ".html", "文型バンク" + (nj.length > 1 ? " " + ((/（(.+)）$/.exec(x) || [])[1] || "") : "")]) : [[NJ + "search.html", "文型バンク"]];
    return linkRows([["English", [["https://www.kanshudo.com/searchg?q=" + q, "Kanshudo"], ["https://bunpou.jepang.org/en/search?q=" + q, "Bunpou"], ["https://jlptsensei.com/?s=" + q, "JLPT Sensei"]]], ["日本語", [["https://www.edewakaru.com/search?q=" + q, "絵でわかる日本語"], ...njL]]]);
  }
  async function openGPopup(occ, span) {
    const g0 = JLSG.byId.get(occ.id); if (!g0) return;
    const ed = gedit.get(g0.id) || {}, g = { ...g0, m: ed.m || g0.m, cat: ed.cat || g0.cat };
    ensurePopup(); curGrammar = g; curTr = null; curEntry = null;
    const band = gBand(g.id);
    curSent = sentenceAround(span, 0);
    curFound = occ.text || occ.spans.map(sp => sp.textContent).join("").replace(/\s+/g, "");
    curAudio = { kanji: curFound, kana: curFound, grammar: true };
    let gadded = []; try { gadded = (await B.storage.local.get("gadded")).gadded || []; } catch (e) {}
    const q = gadded.find(x => x.id === g.id && !x.exported), qs = q ? q.status : "";
    const stName = gst.has(g.id) ? (VNAMES[gst.get(g.id)] || "Not started") : "";
    const list = gst.has(g.id)
      ? `<div class="box"><div class="lbl"><span><b style="color:${SC[band]}">${esc(stName)}</b> <span class="m">on your Grammar list</span></span></div></div>`
      : `<div class="box"><div class="lbl"><b>${q ? "Saved, waiting for export" : "Not on your Grammar list"}</b></div>${addButtons("gadd", qs)}<div class="m" id="gaddmsg">${qs ? "Queued as " + ADDN[qs] + "." : ""}</div></div>`;
    const parts = String(g.m || "").split(/;\s*/).filter(Boolean);
    const exp = x => `<div class="sense">${esc(x)}</div>`;
    const heard = occ.alt >= 0 && g.alt && g.alt[occ.alt] ? `<div class="heard"><b>Heard as</b> ${esc(g.alt[occ.alt].n)}</div>` : "";
    const defs = `<div class="defs">${moreHtml(parts.slice(0, 2).map(exp).join(""), parts.slice(2).map(exp).join(""))}<div class="found">In this sentence: <b lang="ja">${esc(curFound)}</b></div></div>`;
    // the same order as the word card and as Hermes' breakdown: the point (level chip, coloured by your stage) · audio · close, then stage and category, then what it means
    const top = plate(g.p, "", true, gst.has(g.id) ? CODES[gst.get(g.id)] || "NS" : "—", SC[band], lvShort(g.lv));
    pShadow.getElementById("c").innerHTML = `<div class="hd">${top}<div class="meta"><div class="tl1">${SPK}<span class="chip">${esc(g.cat)}</span></div>${defs}</div></div><div class="m" id="aud"></div>` + heard + gLinks(g) + list + sentButtons();
    showWord();
  }
  async function gAdd(status) {
    const g = curGrammar; if (!g || gst.has(g.id)) return;
    const st = await B.storage.local.get("gadded"); const list = st.gadded || [];
    const q = list.find(x => x.id === g.id && !x.exported);
    if (q) q.status = status; else list.push({ id: g.id, p: g.p, status, at: Date.now(), exported: false });
    await B.storage.local.set({ gadded: list }); setGQueued(list); gRestyle(); gsum = gSummarize(); renderBadge();
    pShadow.querySelectorAll('[data-act^="gadd-"]').forEach(b => { b.disabled = b.dataset.act === "gadd-" + status; });
    const m = pShadow.getElementById("gaddmsg"); if (m) m.textContent = `Queued as ${{ learned: "Learning 1", studying: "Studying 1", discovered: "Discovering 1" }[status]}. Export your changes from the extension options, then import them in Hermes.`;
  }
  // A click on a bar (below the letters) opens its grammar point; a click on the letters opens the dictionary as before.
  document.addEventListener("click", (e) => {
    if (!e.isTrusted || !settings.gram) return;
    const sp = e.target.closest && e.target.closest(".jls-g.jls-gon"); if (!sp) return;
    const info = gOf.get(sp); if (!info) return;
    const pad = parseFloat(sp.style.paddingBottom) || 0; if (!pad) return;
    const rect = [...sp.getClientRects()].find(r => e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left - 1 && e.clientX <= r.right + 1); if (!rect) return;
    const textBottom = rect.bottom - pad; if (e.clientY < textBottom) return;   // on the letters: the dictionary
    const lane = Math.max(0, Math.floor((e.clientY - textBottom - 0.5) / LANE));
    const on = info.occs.filter(gVisible); if (!on.length) return;
    const occ = on.find(o => o.lane === lane) || on.reduce((a, o) => Math.abs(o.lane - lane) < Math.abs(a.lane - lane) ? o : a);
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    openGPopup(occ, sp);
  }, true);
  // A click on the page (not on a word, a link or a control) shrinks the dock to its pill
  function pageClick(e) {
    if (host && (e.target === host || host.contains(e.target))) return;
    if (pHost && (e.target === pHost || pHost.contains(e.target))) return;
    if (peek) { const wasOpen = peek.open; closePopup(); if (!wasOpen) return; }
    if (subMode || view() !== "panel") return;   // on video pages a click is play/pause, not "close the reader"
    if (e.target.closest && e.target.closest("a,button,input,textarea,select,option,label,summary,video,iframe,[role=button],[role=link],[contenteditable=''],[contenteditable=true]")) return;
    const sel = window.getSelection(); if (sel && !sel.isCollapsed) return;   // selecting text, not clicking
    stopAudio(); if (siteOff) forced = false; else { settings.minimized = true; save(); } renderBadge();
  }
  document.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const w0 = e.target.closest && e.target.closest(".jls-w");
    if (!settings.dict) { if (!w0 || !w0.closest("a,button,[role=button],summary")) pageClick(e); return; }
    if (e.target === pHost || (pHost && pHost.contains(e.target))) return;
    const w = w0;
    if (!w || !meta.has(w)) { pageClick(e); return; }
    if (w.closest("a,button,[role=button],summary") && !e.altKey) return;   // keep links working; Alt+click for a word inside a link
    e.preventDefault(); e.stopPropagation();
    getCtx();
    openPopup(w).then(() => { if (settings.autoplay) playAudio(); });
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePopup(); });
  // Subtitle words: a normal click stays Language Reactor's; a right-click opens this extension's dictionary card
  document.addEventListener("contextmenu", (e) => {
    if (!e.isTrusted) return;
    const w = e.target.closest && e.target.closest(".jls-lw");
    if (!w || !meta.has(w)) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    getCtx();
    // a piece of grammar (で and も of でも, ね, ちゃ): its grammar card, not a dictionary entry
    const gi = w.dataset.gr && gOf.get(w);
    if (gi && gi.occs.length) { const occ = gi.occs.slice().sort((x, y) => x.segs.length - y.segs.length || (x.segs[x.segs.length - 1][1] - x.segs[0][0]) - (y.segs[y.segs.length - 1][1] - y.segs[0][0]))[0]; openGPopup(occ, w); return; }
    openPopup(w).then(() => { if (settings.autoplay) playAudio(); });
  }, true);
  // In full screen only the full-screen element is visible, so the badge and the card move into it
  const placeHosts = () => { const t = document.fullscreenElement || document.documentElement; for (const h of [host, pHost]) if (h && h.parentNode !== t) try { t.appendChild(h); } catch (e) {} };
  document.addEventListener("fullscreenchange", placeHosts);

  // ---- subtitle mode: Language Reactor (Netflix, YouTube). It has already split each line into words and tagged each one with its
  // dictionary form (data-word-key="WORD|時間|ja") and drawn its own furigana (<span class="translit">). Nothing is re-tokenized:
  // each new word is looked up in your Vocab list (instant) and, for words not known yet, in the dictionary (one message per line).
  let subMode = false, subQueued = false;
  const infoCache = new Map();
  function wordSurface(w) { let s = ""; for (const n of w.childNodes) { if (n.nodeType === 3) s += n.nodeValue; else if (n.nodeType === 1 && !n.classList.contains("tt") && !n.classList.contains("translit") && !n.classList.contains("jls-gl")) s += n.textContent; } return s.trim(); }
  const glossOf = new WeakMap();   // word span -> [dictionary form, short English]
  function applyInfo(w, inf, key) {
    if (!inf || w.dataset.gr) return;
    if (!w.dataset.st && Array.isArray(inf.k)) for (const f of inf.k) { const st = JLS.lookup(idx, f); if (st) { w.dataset.st = st; meta.get(w).card = f; break; } }   // ホント on a 本当 card
    if (inf.f) return;
    const known = w.dataset.st && (idx.stg.get(meta.get(w).card || meta.get(w).key) || 0) >= settings.knownFrom;
    if (w.dataset.pn) return;   // a name or label in （）: no English, no level colour
    if (!w.dataset.st && inf.l) w.dataset.jl = String(inf.l);
    if (inf.l) w.dataset.lv = String(inf.l);
    if (!known && inf.g) glossOf.set(w, [inf.x && meta.get(w).sf ? meta.get(w).sf : key, inf.g]);
  }
  // The English for unknown words sits on its own row under the Japanese line (one chip per word), so it never covers the subtitle.
  // One row per subtitle box, rebuilt from what is on screen now; a row whose subtitle is gone is removed, so old lines never pile up.
  function refreshGloss() {
    const rows = document.querySelectorAll(".jls-glossrow");
    const keep = new Set();
    for (const subs of document.querySelectorAll("#lln-subs")) {
      const items = [];
      for (const w of subs.querySelectorAll(".jls-lw")) { const g = glossOf.get(w); if (g && !items.some(x => x[0] === g[0])) items.push(g); }
      const nx = subs.nextElementSibling, row = nx && nx.classList.contains("jls-glossrow") ? nx : null;
      if (!items.length) continue;
      const sig = items.map(x => x[0] + "\u0001" + x[1]).join("\u0002");
      let r = row;
      if (!r) { r = document.createElement("div"); r.className = "jls-glossrow"; r.setAttribute("aria-hidden", "true"); subs.insertAdjacentElement("afterend", r); }
      keep.add(r);
      if (r.dataset.sig === sig) continue;
      r.dataset.sig = sig; r.textContent = "";
      for (const [k, g] of items) { const c = document.createElement("span"); c.className = "jls-gc"; const b = document.createElement("b"); b.lang = "ja"; b.textContent = k; c.append(b, " " + g); r.appendChild(c); }
    }
    for (const r of rows) if (!keep.has(r)) r.remove();
  }
  async function processSubs() {
    subQueued = false;
    const ws = document.querySelectorAll(".lln-word[data-word-key]:not([data-jls])");
    if (!ws.length) { if (subMode) refreshGloss(); return; }
    if (!idx) idx = JLS.buildIndex(data);
    if (!subMode) { subMode = true; applyClasses(); }
    const kanjiKnown = ch => { const g = idx.kanji.get(ch); return g !== undefined && g >= settings.knownKanjiFrom; };
    const ask = [];
    for (const w of ws) {
      w.dataset.jls = "1";
      const key = (w.dataset.wordKey.split("|")[1] || "").trim(); if (!key) continue;
      const surf = wordSurface(w), tl = w.querySelector(":scope > .translit"), rd = tl ? tl.textContent.trim() : "";
      let k = key, st = JLS.lookup(idx, key);
      if (!st && surf && surf !== key) { const s2 = JLS.lookup(idx, surf); if (s2) { st = s2; k = surf; } }
      w.classList.add("jls-lw"); meta.set(w, { key: k, rd: k === surf ? rd : "", sf: surf }); if (queued.has(k)) w.dataset.q = "1";
      if (st) w.dataset.st = st;
      if (tl) { const kj = [...surf].filter(c => JLS.KANJI_RE.test(c)); if (kj.length && kj.every(c => c === "々" || kanjiKnown(c))) tl.classList.add("jls-known"); }
      if (w.hasAttribute("data-part-token-index")) continue;          // the later parts of a word Language Reactor joined (それ|から): highlight only
      const ck = key + "|" + (k === surf ? rd : "") + "|" + surf;
      if (infoCache.has(ck)) applyInfo(w, infoCache.get(ck), key); else ask.push({ w, key, rd: k === surf ? rd : "", sf: surf, ck });
    }
    if (ask.length) {
      let res = null; try { res = await B.runtime.sendMessage({ type: "info", items: ask.map(a => ({ key: a.key, rd: a.rd, sf: a.sf })) }); } catch (e) {}
      if (res && res.ok) ask.forEach((a, i) => { infoCache.set(a.ck, res.out[i]); if (a.w.isConnected) applyInfo(a.w, res.out[i], a.key); });
    }
    refreshGloss();
    subGrammar();
  }
  // ---- subtitles, second pass: this extension parses each Japanese line itself (kuromoji), the same way as pages and Hermes.
  // Grammar bars go under Language Reactor's words; a word that the parse says is grammar (ちゃ, ス, ねえ, えーと) loses its vocabulary colour
  // and English, whatever Language Reactor's dictionary called it (茶, 酢); and names or labels in （） get no English.
  const subTok = new Map();   // line text -> tokens (the last 300 lines)
  const PAREN = /[（(【［\[〈《][^）)】］\]〉》]{0,30}[）)】］\]〉》]/g;
  let subBusy = false, subAgain = false;
  async function subGrammar() {
    if (subBusy) { subAgain = true; return; } subBusy = true;
    try {
      for (const subs of document.querySelectorAll("#lln-subs")) {
        const map = []; let text = "";
        const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) text += c.nodeValue; else if (c.nodeType === 1) { if (c.classList.contains("lln-word")) { const sf = wordSurface(c); map.push([c, text.length, text.length + sf.length]); text += sf; } else if (!notSentence(c)) walk(c); } } };
        walk(subs);
        if (!map.length || map.every(([w]) => w.dataset.jg)) continue;
        let toks = subTok.get(text);
        if (!toks) {
          let res = null; try { res = await B.runtime.sendMessage({ type: "tokenize", texts: [text] }); } catch (e) {}
          if (!res || !res.ok) continue;
          toks = res.out[0]; subTok.set(text, toks); if (subTok.size > 300) subTok.delete(subTok.keys().next().value);
        }
        if (!map[0][0].isConnected) continue;   // the line changed while it was parsed
        let st = 0; const T = toks.map(t => { const o = { s: t.s, b: t.b, p: t.p, p1: t.d, p2: t.e, cf: t.c, r: t.r || "", st }; st += t.s.length; return o; });
        const paren = [...text.matchAll(PAREN)].map(m => [m.index, m.index + m[0].length]), inParen = (a, b) => paren.some(([x, y]) => a >= x && b <= y);
        let occs = []; if (self.JLSG) { try { occs = JLSG.find(T, text).filter(o => !inParen(o.segs[0][0], o.segs[0][1])); } catch (e) { occs = []; } }
        const group = { occs: occs.map(o => ({ id: o.id, segs: o.segs, alt: o.alt, rule: o.rule, text: o.segs.map(([a, b]) => text.slice(a, b)).join("…"), spans: [] })), spans: [] };
        for (const [w, a, b] of map) {
          w.dataset.jg = "1";
          const list = group.occs.filter(o => o.segs.some(([x, y]) => x < b && y > a));
          if (list.length) { w.classList.add("jls-g"); gOf.set(w, { g: group, occs: list }); group.spans.push(w); for (const o of list) o.spans.push(w); }
          const tw = T.filter(t => t.st < b && t.st + t.s.length > a);
          // grammar, not a word: particles and endings; casual speech the list explains; and a piece of a grammar word that Language Reactor
          // cut in two (で + も of でも "but"), i.e. a word inside a grammar point with no content word under it
          const inPoint = group.occs.some(o => o.segs.some(([x, y]) => x <= a && y >= b));
          const gram = (tw.length && tw.every(t => /^(助詞|助動詞|記号)$/.test(t.p))) || casualAt(group.occs, a, b) || (inPoint && tw.length && tw.every(t => !/^(名詞|動詞|形容詞|副詞|連体詞)$/.test(t.p)));
          if (gram) { w.dataset.gr = "1"; delete w.dataset.st; delete w.dataset.jl; glossOf.delete(w); }
          else if (inParen(a, b)) { w.dataset.pn = "1"; delete w.dataset.jl; glossOf.delete(w); }
        }
        if (group.spans.length) { ggroups.push(group); gStyle(group); }
      }
      refreshGloss();
    } finally { subBusy = false; if (subAgain) { subAgain = false; subGrammar(); } }
  }
  function watchSubs() {
    const queue = () => { if (!subQueued) { subQueued = true; Promise.resolve().then(processSubs); } };
    new MutationObserver(recs => { for (const r of recs) { if (r.target.nodeType === 1 && r.target.closest && r.target.closest(".jls-glossrow")) continue; for (const n of r.addedNodes) if (n.nodeType === 1 && !(n.classList && n.classList.contains("jls-glossrow"))) { queue(); return; } if (subMode && r.removedNodes.length) { queue(); return; } } }).observe(document.body, { childList: true, subtree: true });
    queue();
  }


  // ---- own subtitles on Netflix (subtitles beta). netflix.js reads Netflix's own Japanese and English subtitle files;
  // each Japanese line is read here the same way as a page (kuromoji, furigana on unlearned kanji, stage colours, grammar bars),
  // ahead of time, so a line is ready the moment it is due. Netflix's own subtitles are hidden while ours show.
  // Modes: "ja" Japanese only, "jaen" Japanese + English line, "janew" Japanese + English for the words you don't know.
  // Hover a blurred line: it shows (never with English). Hover a word longer on an unblurred line: just that word's English.
  // Click a word: its card in the dock, as on pages. On-screen buttons (bottom left, shown while the mouse moves): previous line,
  // repeat line, repeat line at 80%, next line.
  const NFON = !!window.JSR_NF;
  const NF_SLOW = 0.8, NF_SPEEDS = [1, 0.9, 0.8], NF_NOTE_MS = 30000, NF_TIP_MS = 700, NF_BTN_MS = 2000;
  const nf = { prep: new Map(), gl: new Map(), movieId: "", busy: false, cur: -2, sig: "", el: null, ja: null, en: null, chips: null, note: null, btns: null, tip: null,
    noteUntil: 0, noteText: "", seeking: false, wantPlay: false, seekTimer: null, slowEnd: -1, pausedAt: -1, btnTimer: null, tipTimer: null, active: false, total: 0 };
  const nfCues = () => (window.JSR_NF && window.JSR_NF.cues) || { ja: [], en: [] };
  const nfVideo = () => document.querySelector("video");
  // our subtitles belong to the player page only: Netflix's menu pages also have <video> previews, and the old episode's lines
  // must not draw on them or linger after the player closes
  const nfWatching = () => /^\/watch\//.test(location.pathname);
  function nfIndexAt(t) {   // the Japanese line showing at time t, or -1
    const a = nfCues().ja; let lo = 0, hi = a.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].end <= t) lo = m + 1; else if (a[m].start > t) hi = m - 1; else return m; }
    return -1;
  }
  function nfLastBefore(t) { const a = nfCues().ja; let r = -1; for (let i = 0; i < a.length && a[i].start <= t; i++) r = i; return r; }
  const nfCk = (key, rd, sf) => key + "|" + rd + "|" + sf;

  // where the names and labels in （） are, so they get no English and no level colour
  const nfParen = text => [...text.matchAll(PAREN)].map(m => [m.index, m.index + m[0].length]);
  // read a batch of lines: tokens, words, grammar, and the English of every word (for the chips and the hover label)
  async function nfPrepBatch(ids) {
    const cues = nfCues().ja, mid = nf.movieId, texts = [], at = [];
    for (const i of ids) cues[i].text.split("\n").forEach(r => { texts.push(r); at.push(i); });
    let res = null; try { res = await B.runtime.sendMessage({ type: "tokenize", texts }); } catch (e) {}
    if (!res || !res.ok || nf.movieId !== mid) return false;
    if (!idx) idx = JLS.buildIndex(data);
    const kanjiKnown = ch => { const g = idx.kanji.get(ch); return g !== undefined && g >= settings.knownKanjiFrom; };
    const rows = new Map(), ask = new Map(), lineSent = new Map();
    texts.forEach((text, k) => {
      const toks = res.out[k], { segs, counted } = JLS.analyze(toks, idx, kanjiKnown, null), paren = nfParen(text);
      let occs = [];
      if (self.JLSG) { let st = 0; const T = toks.map(t => { const o = { s: t.s, b: t.b, p: t.p, p1: t.d, p2: t.e, cf: t.c, r: t.r || "", st }; st += t.s.length; return o; }); try { occs = JLSG.find(T, text).filter(o => !paren.some(([x, y]) => o.segs[0][0] >= x && o.segs[0][1] <= y)); } catch (e) { occs = []; } }
      for (const s of segs) if (s.k === "w" && s.key) { const sf = s.parts.map(p => p.t).join(""), ck = nfCk(s.key, s.rd || "", sf); if (!nf.gl.has(ck)) ask.set(ck, { key: s.key, rd: s.rd || "", sf }); }
      if (!rows.has(at[k])) rows.set(at[k], []);
      rows.get(at[k]).push({ text, segs, occs, paren });
      // the episode's numbers, as for a page: words (names in （） left out) and grammar points; one subtitle line = one sentence
      let off = 0; const tst = toks.map(t => { const a = off; off += t.s.length; return a; });
      const cnt = counted.filter(c => !paren.some(([x, y]) => tst[c.at] >= x && tst[c.at] < y));
      JLS.addCounted(stats, cnt);
      for (const o of occs) { gstats.occ++; gstats.all.push(o.id); if (!gstats.uniq.has(o.id)) gstats.uniq.set(o.id, 1); }
      const sn = lineSent.get(at[k]) || { w: [], g: [] }; lineSent.set(at[k], sn);
      sn.w.push(...cnt.map(c => Number.isInteger(c.sg) ? c.sg : -1)); sn.g.push(...occs.map(o => o.id));
    });
    if (ask.size) {
      const items = [...ask.values()];
      let r2 = null; try { r2 = await B.runtime.sendMessage({ type: "info", items }); } catch (e) {}
      if (r2 && r2.ok) [...ask.keys()].forEach((ck, i) => nf.gl.set(ck, r2.out[i] || null));
    }
    if (nf.movieId !== mid) return false;
    for (const [i, r] of rows) nf.prep.set(i, r);
    for (const sn of lineSent.values()) if (sn.w.length || sn.g.length) sents.push(sn);
    summary = JLS.summarize(stats, settings.knownFrom); gsum = gSummarize();
    return true;
  }
  // read every line, starting from where the video is now, so the next lines are always ready first
  async function nfPrepare() {
    if (nf.busy) return; nf.busy = true;
    try {
      const cues = nfCues().ja;
      while (nf.prep.size < cues.length) {
        const v = nfVideo(), from = Math.max(0, v ? nfLastBefore(v.currentTime) : 0), ids = [];
        for (let i = from; i < cues.length && ids.length < 40; i++) if (!nf.prep.has(i)) ids.push(i);
        for (let i = 0; i < from && ids.length < 40; i++) if (!nf.prep.has(i)) ids.push(i);
        if (!ids.length) break;
        if (!await nfPrepBatch(ids)) break;
        nf.sig = ""; renderBadge();
        await tick();
      }
    } finally { nf.busy = false; }
  }

  function nfEnsure() {
    if (nf.el) return;
    const el = nf.el = document.createElement("div"); el.className = "jls-skip jsr-nf"; el.setAttribute("translate", "no");
    el.innerHTML = `<div class="jsr-subs"><div class="jsr-ja" lang="ja"></div><div class="jsr-chips"></div><div class="jsr-en"></div><div class="jsr-note" hidden></div></div>
      <div class="jsr-btns" hidden><button data-nf="prev" title="Previous line" aria-label="Previous line"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button data-nf="rep" title="Repeat line" aria-label="Repeat line"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/></svg></button><button data-nf="slow" class="slow" title="Repeat line at 80%" aria-label="Repeat line at 80% speed"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/></svg><b>80%</b></button><button data-nf="next" title="Next line" aria-label="Next line"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>
      <div class="jsr-tip" hidden></div>`;
    nf.ja = el.querySelector(".jsr-ja"); nf.en = el.querySelector(".jsr-en"); nf.chips = el.querySelector(".jsr-chips"); nf.note = el.querySelector(".jsr-note"); nf.btns = el.querySelector(".jsr-btns"); nf.tip = el.querySelector(".jsr-tip");
    // keep clicks on our subtitles and buttons away from Netflix's player (which would pause or play)
    for (const ev of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]) el.addEventListener(ev, e => e.stopPropagation());
    nf.btns.addEventListener("click", e => { const b = e.target.closest("[data-nf]"); if (!b) return; const a = b.dataset.nf; nfJump(a === "prev" ? -1 : a === "next" ? 1 : 0, a === "slow"); nfShowBtns(); });
    nf.ja.addEventListener("mouseover", e => {
      const w = e.target.closest && e.target.closest(".jls-w"); clearTimeout(nf.tipTimer); nf.tip.hidden = true;
      if (!w || settings.subBlurJa) return;              // a blurred line: hover only shows it, never with English
      nf.tipTimer = setTimeout(() => nfTip(w), NF_TIP_MS);
    });
    nf.ja.addEventListener("mouseleave", () => { clearTimeout(nf.tipTimer); nf.tip.hidden = true; });
    // clicking a word or a grammar bar opens its card: pause the video so the line stays while you read it
    nf.ja.addEventListener("pointerdown", e => { if (e.button !== 0 || !e.target.closest || !e.target.closest(".jls-w, .jls-g")) return; const v = nfVideo(); if (v && !v.paused) v.pause(); });
    nfPlace();
  }
  const nfPlace = () => { const t = document.fullscreenElement || document.documentElement; if (nf.el && nf.el.parentNode !== t) try { t.appendChild(nf.el); } catch (e) {} };
  function nfTip(w) {
    const m = meta.get(w); if (!m || !w.isConnected) return;
    const inf = nf.gl.get(nfCk(m.key, m.rd || "", m.sf || "")); if (!inf || !inf.g || w.dataset.pn) return;
    nf.tip.textContent = inf.g; nf.tip.hidden = false;
    const r = w.getBoundingClientRect(), tr = nf.tip.getBoundingClientRect();
    nf.tip.style.left = Math.max(6, Math.min(innerWidth - tr.width - 6, r.left + r.width / 2 - tr.width / 2)) + "px";
    nf.tip.style.top = Math.max(6, r.top - tr.height - 6) + "px";
  }
  function nfShowBtns() {
    if (!nf.btns) return;
    const arrows = settings.osbArrows !== false, rep = settings.osbRepeat !== false;
    nf.btns.querySelector('[data-nf="prev"]').hidden = nf.btns.querySelector('[data-nf="next"]').hidden = !arrows;
    nf.btns.querySelector('[data-nf="rep"]').hidden = nf.btns.querySelector('[data-nf="slow"]').hidden = !rep;
    nf.btns.hidden = !(arrows || rep) || !nfCues().ja.length;
    clearTimeout(nf.btnTimer); nf.btnTimer = setTimeout(() => { if (!nf.btns.matches(":hover")) nf.btns.hidden = true; else nfShowBtns(); }, NF_BTN_MS);
  }

  // draw one Japanese line from its prepared reading
  function nfDrawJa(i) {
    nf.ja.textContent = ""; nf.chips.textContent = ""; nf.tip.hidden = true;
    if (i < 0) return;
    const cue = nfCues().ja[i], rows = nf.prep.get(i);
    if (!rows) { for (const r of cue.text.split("\n")) { const d = document.createElement("div"); d.className = "jsr-row"; d.textContent = r; nf.ja.appendChild(d); } nfPrepare(); return; }
    const chips = [];
    for (const row of rows) {
      const d = document.createElement("div"); d.className = "jsr-row"; nf.ja.appendChild(d);
      const tn = document.createTextNode(row.text); seen.add(tn); d.appendChild(tn);
      render(tn, row.segs, row.occs);
      // offsets of each word in the row's text (furigana left out), for the （） names
      let pos = 0;
      const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) pos += c.nodeValue.length; else if (c.nodeType === 1 && c.tagName !== "RT" && c.tagName !== "RP") { const a = pos; walk(c); if (c.classList.contains("jls-w")) nfWord(c, a, pos, row, chips); } } };
      walk(d);
    }
    for (const [k, g] of chips) { const c = document.createElement("span"); c.className = "jsr-chip"; const b = document.createElement("b"); b.lang = "ja"; b.textContent = k; c.append(b, " " + g); nf.chips.appendChild(c); }
  }
  function nfWord(w, a, b, row, chips) {
    w.classList.add("jls-lw");                             // the subtitle colours (a lighter blue on video)
    const m = meta.get(w); if (!m) return;
    if (row.paren.some(([x, y]) => a >= x && b <= y)) { w.dataset.pn = "1"; delete w.dataset.jl; return; }
    const inf = nf.gl.get(nfCk(m.key, m.rd || "", m.sf || "")); if (!inf || inf.f || !inf.g) return;
    const known = w.dataset.st && (idx.stg.get(m.key) || 0) >= settings.knownFrom;
    const label = inf.x && m.sf ? m.sf : m.key;            // the dictionary form, as on Language Reactor subtitles
    if (!known && !chips.some(x => x[0] === label)) chips.push([label, inf.g]);
  }
  function nfDrawEn(i, t) {
    const en = nfCues().en; let txt = "";
    if (en.length) {
      if (i >= 0) { const c = nfCues().ja[i]; txt = en.filter(e => Math.min(e.end, c.end) - Math.max(e.start, c.start) > 0.15).map(e => e.text).join("\n"); }
      else { const e = en.find(e => e.start <= t && e.end > t); txt = e ? e.text : ""; }
    }
    if (nf.en.textContent !== txt) nf.en.textContent = txt;
  }
  function nfApply() {   // settings changed: classes, speed, redraw
    if (!nf.el) return;
    const mode = settings.subView, c = nf.el.classList;
    c.toggle("jsr-bj", !!settings.subBlurJa); c.toggle("jsr-be", !!settings.subBlurEn);
    c.toggle("jsr-m-en", mode === "jaen"); c.toggle("jsr-m-new", mode === "janew");
    nfRate(); nf.cur = -2;
  }
  function nfRate() { const v = nfVideo(); if (!v || !nfWatching()) return; const r = nf.slowEnd >= 0 ? NF_SLOW : settings.subSpeed; if (Math.abs(v.playbackRate - r) > 0.001) v.playbackRate = r; }
  // previous / repeat / next line (Netflix's own player seeks, through nf-hook.js)
  function nfJump(dir, slow) {
    const v = nfVideo(), a = nfCues().ja; if (!v || !a.length) return;
    const t = v.currentTime, i = nfIndexAt(t);
    let j;
    if (dir === 0) j = i >= 0 ? i : nfLastBefore(t);
    else if (dir < 0) j = i >= 0 ? i - 1 : nfLastBefore(t);
    else { j = a.findIndex(c => c.start > t + 0.05); }
    if (j < 0 || j >= a.length) return;
    nf.pausedAt = -1; nf.slowEnd = slow ? a[j].end : -1;
    nfSeeking(true, v.paused);
    window.JSR_NF.seek(Math.max(0, a[j].start - 0.05));
    nfRate();
  }
  // a jump is under way until the video reports it has moved (Netflix seeks asynchronously): no auto-pause or speed reset meanwhile
  function nfSeeking(on, play) {
    clearTimeout(nf.seekTimer);
    if (on) { nf.seeking = true; nf.wantPlay = !!play; nf.seekTimer = setTimeout(() => nfSeeking(false), 1500); return; }
    if (!nf.seeking) return;
    nf.seeking = false; nf.pausedAt = -1;
    const v = nfVideo(); if (nf.wantPlay && v && v.paused) { try { const r = v.play(); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
    nf.wantPlay = false;
  }
  // Netflix's control bar (progress line, buttons): while it shows, the subtitles, our buttons and the dock's pill sit just above it
  const NF_BAR = '[data-uia="controls-standard"] .watch-video--bottom-controls-container, .watch-video--bottom-controls-container, [data-uia="controls-standard"]';
  let nfLift = -1, nfLiftAt = 0;
  function nfAvoidBar() {
    const now = performance.now(); if (now - nfLiftAt < 200) return; nfLiftAt = now;
    let lift = 0;
    for (const b of document.querySelectorAll(NF_BAR)) {
      const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      if (r.height > 0 && r.top < innerHeight && cs.visibility !== "hidden" && +cs.opacity > 0.05) { lift = Math.max(lift, innerHeight - r.top); }
    }
    // the pill moves up too; the open dock stays in its corner
    if (host) { const hb = lift && view() === "pill" ? Math.round(lift + 10) + "px" : "12px"; if (host.style.bottom !== hb) host.style.bottom = hb; }
    if (lift === nfLift) return; nfLift = lift;
    const sub = nf.el.querySelector(".jsr-subs");
    sub.style.bottom = lift ? `calc(${Math.round(lift)}px + 3vh)` : "";
    nf.btns.style.bottom = lift ? `calc(${Math.round(lift)}px + 3vh)` : "";
  }
  function nfFrame() {
    requestAnimationFrame(nfFrame);
    const a = nfCues().ja, v = nfVideo();
    if (!nf.el) return;
    const watching = nfWatching() && !!v;
    document.documentElement.classList.toggle("jsr-nf-on", nf.active && watching);
    if (!watching) {   // menu page or player closed: show nothing
      if (nf.cur !== -1 || nf.sig !== "-1:false") { nf.cur = -1; nf.sig = "-1:false"; nfDrawJa(-1); nf.en.textContent = ""; }
      nf.note.hidden = true; nf.btns.hidden = true; nf.pausedAt = -1;
      return;
    }
    nfAvoidBar();
    const t = v.currentTime, i = a.length ? nfIndexAt(t) : -1;
    if (!nf.seeking && nf.slowEnd >= 0 && (t >= nf.slowEnd || t < nf.slowEnd - 60)) { nf.slowEnd = -1; nfRate(); }
    if (settings.subPause && !nf.seeking && i >= 0 && !v.paused && t >= a[i].end - 0.15 && nf.pausedAt !== i) { nf.pausedAt = i; v.pause(); }
    const sig = i + ":" + (i >= 0 && nf.prep.has(i));
    if (sig !== nf.sig || i !== nf.cur) { nf.sig = sig; nf.cur = i; nfDrawJa(i); }
    if (settings.subView === "jaen") nfDrawEn(i, t);
    const showNote = Date.now() < nf.noteUntil;
    if (nf.note.hidden === showNote) { nf.note.hidden = !showNote; nf.note.textContent = nf.noteText; }
  }
  function nfOnTracks() {
    const N = window.JSR_NF, a = N.cues.ja;
    if (!idx) idx = JLS.buildIndex(data);
    stats = JLS.newStats(); summary = null; gstats = { uniq: new Map(), occ: 0, all: [] }; gsum = null; sents = []; sentCur = null; sentBlock = null;
    nf.movieId = N.movieId; nf.prep = new Map(); nf.cur = -2; nf.sig = ""; nf.slowEnd = -1; nf.pausedAt = -1; nf.total = a.length;
    nfEnsure(); nfApply();
    nf.active = a.length > 0;
    document.documentElement.classList.toggle("jsr-nf-on", nf.active);   // hides Netflix's own subtitles
    const miss = !a.length ? "Japanese subtitles: none available" : (settings.subView !== "ja" && !N.cues.en.length) ? "English subtitles: none available" : "";
    nf.noteText = miss; nf.noteUntil = miss ? Date.now() + NF_NOTE_MS : 0;
    if (nf.active && !idx) idx = JLS.buildIndex(data);
    if (nf.active) { if (tab === "page") tab = "subs"; nfPrepare(); }
    renderBadge();
  }
  function nfSave() {
    const N = window.JSR_NF; if (!N) return;
    const t = document.querySelector('[data-uia="video-title"]'), name = ((t && t.textContent) || "netflix-" + N.movieId).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    for (const lang of ["ja", "en"]) {
      if (!N.cues[lang].length) continue;
      // a data: link, so the browser keeps the file name (a blob: link made here can lose it in Chrome)
      const a = document.createElement("a"); a.href = "data:application/x-subrip;charset=utf-8," + encodeURIComponent("\ufeff" + N.toSrt(lang)); a.download = `${name}.${lang}.srt`;
      document.documentElement.appendChild(a); a.click(); a.remove();
    }
  }
  function nfSettingsHtml() {   // subtitle settings, shown in a folding section of the Settings tab
    const segBtn = (act, v, cur, label) => `<button class="sg${cur ? " on" : ""}" data-act="${act}" data-v="${v}">${label}</button>`;
    return `<div class="box"><div class="m">Show</div><div class="sgs">${segBtn("nfview", "ja", settings.subView === "ja", "Japanese")}${segBtn("nfview", "jaen", settings.subView === "jaen", "+ English")}${segBtn("nfview", "janew", settings.subView === "janew", "+ new words")}</div></div>
      <div class="box"><div class="m">Blur until you hover</div><label class="row">${sw("subBlurJa", settings.subBlurJa)}Japanese</label><label class="row">${sw("subBlurEn", settings.subBlurEn)}English</label></div>
      <div class="box"><div class="m">Playing</div><label class="row">${sw("subPause", settings.subPause)}Pause at the end of each line</label>
      <div class="row">Speed<span class="sgs" style="margin-left:auto;width:160px">${NF_SPEEDS.map(s => segBtn("nfspeed", s, settings.subSpeed === s, Math.round(s * 100) + "%")).join("")}</span></div></div>`;
  }
  function subsHtml() {
    const N = window.JSR_NF, c = nfCues(), segBtn = (act, v, cur, label) => `<button class="sg${cur ? " on" : ""}" data-act="${act}" data-v="${v}">${label}</button>`;
    const tr = (lang, name) => { const t = N && N.chosen && N.chosen[lang]; return t ? `${name}: ${esc(t.label)} (${c[lang].length} lines)` : `${name}: none available`; };
    let h = (summary || gsum) ? pageHtml(true) + `<div class="m" style="margin-top:6px">Whole episode${nf.prep.size < c.ja.length ? `, still reading (${nf.prep.size} / ${c.ja.length} lines)` : ""}. Each subtitle line counts as one sentence.</div>` : "";
    if (!N || !N.movieId) return h + `<div class="box m">Start an episode to load its subtitles.</div>`;
    const ready = nf.prep.size, tot = c.ja.length;
    h += `<div class="box"><div class="m">This episode</div><div class="m">${tr("ja", "Japanese")} · ${tr("en", "English")}</div>${tot && ready < tot ? `<div class="m">Reading the lines… ${ready} / ${tot}</div>` : ""}
      ${tot || c.en.length ? `<button class="bt full" data-act="nfsave">⤓ Save subtitle file (.srt)</button>` : ""}</div>`;
    return h;
  }
  function nfStart() {
    window.addEventListener("jsr-nf", e => { if (e.detail && e.detail.what === "tracks") nfOnTracks(); });
    if (window.JSR_NF.cues.ja.length || window.JSR_NF.cues.en.length) nfOnTracks();
    document.addEventListener("mousemove", () => { if (nf.el && nf.active && nfWatching()) nfShowBtns(); }, true);
    document.addEventListener("fullscreenchange", nfPlace);
    const v0 = () => { const v = nfVideo(); if (v && !v.__jsrRate) { v.__jsrRate = true; for (const ev of ["playing", "seeked", "ratechange"]) v.addEventListener(ev, () => { if (ev === "seeked") nfSeeking(false); nfRate(); }); } };
    setInterval(v0, 1000);
    requestAnimationFrame(nfFrame);
  }

  let gedit = new Map();   // your edited meanings / structures from Hermes: id -> {m, cat}
  const setGst = d => { gst = new Map(); gedit = new Map(); for (const g of (d && Array.isArray(d.grammar) ? d.grammar : [])) if (g && typeof g.id === "string" && Number.isInteger(g.stage)) { gst.set(g.id, Math.max(0, Math.min(10, g.stage))); if (g.m || g.cat) gedit.set(g.id, { m: g.m, cat: g.cat }); }
    // a casual card folded into its core card (〜てる into 〜ている): its stage counts for the core card until that has its own
    if (self.JLSG) for (const [id, st] of [...gst]) { const c = JLSG.byId.get(id); if (c && c.id !== id && !gst.has(c.id)) gst.set(c.id, st); }
  };
  B.storage.onChanged.addListener((ch) => {
    if (ch.added) { setQueued(ch.added.newValue); markQueued(); }
    if (ch.gadded) { setGQueued(ch.gadded.newValue); gRestyle(); gsum = gSummarize(); renderBadge(); }
    if (ch.data) { data = ch.data.newValue || null; setGst(data); if (idx && data) idx = JLS.buildIndex(data); gRestyle(); gsum = gSummarize(); renderBadge(); }   // words already on the page update on reload
    if (ch.settings) { const oldScope = settings.scope; settings = merge(ch.settings.newValue); if (active && settings.scope !== oldScope) needReload = true; applyClasses(); nfApply(); gRestyle(); gsum = gSummarize(); if (summary && stats) { summary = JLS.summarize(stats, settings.knownFrom); } renderBadge(); }
  });

  // ---- the right-click menu (save / break down a sentence) and the toolbar popup's "Turn off on this site" ----
  let ctxPoint = null;
  document.addEventListener("contextmenu", e => { ctxPoint = { x: e.clientX, y: e.clientY, t: e.target }; }, true);
  function selectedSentence() {
    const sel = window.getSelection(); let txt = "";
    if (sel && sel.rangeCount && !sel.isCollapsed) {   // the selected text, without furigana, word cards or hidden copies
      const r = sel.getRangeAt(0), root = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => { if (!r.intersectsNode(n)) return NodeFilter.FILTER_REJECT; for (let q = n.parentElement; q && q !== root.parentElement; q = q.parentElement) if (notSentence(q)) return NodeFilter.FILTER_REJECT; return NodeFilter.FILTER_ACCEPT; } });
      for (let n = w.nextNode(); n; n = w.nextNode()) { let v = n.nodeValue; if (n === r.endContainer) v = v.slice(0, r.endOffset); if (n === r.startContainer) v = v.slice(r.startOffset); txt += v; }
    }
    txt = tidySent(txt);
    if (txt && JP.test(txt)) return txt;
    if (ctxPoint) {   // nothing selected: the sentence under the right-click
      let node = ctxPoint.t, off = 0;
      const cp = document.caretPositionFromPoint ? document.caretPositionFromPoint(ctxPoint.x, ctxPoint.y) : null;
      const cr = !cp && document.caretRangeFromPoint ? document.caretRangeFromPoint(ctxPoint.x, ctxPoint.y) : null;
      if (cp && cp.offsetNode) { node = cp.offsetNode; off = cp.offset; } else if (cr) { node = cr.startContainer; off = cr.startOffset; }
      if (node) return sentenceAround(node, node.nodeType === 3 ? off : 0);
    }
    return "";
  }
  const OFF_KEY = "jls-off";
  const tabOff = () => { try { return sessionStorage.getItem(OFF_KEY) === "1"; } catch (e) { return false; } };
  B.runtime.onMessage.addListener((msg, sender, send) => {   // answered at once with send(): works the same in Firefox and Chrome
    if (!msg || typeof msg !== "object" || (sender && sender.id && sender.id !== B.runtime.id)) return;
    if (msg.type === "ctxSentence") { queueSentence(selectedSentence(), msg.kind === "break" ? "break" : "save", true); return; }
    if (msg.type === "tabState") { send({ off: tabOff(), host: location.hostname }); return; }
    if (msg.type === "toggleDock") { toggleDock(); send({ ok: true }); return; }
    if (msg.type === "tabOff") { try { if (msg.off) sessionStorage.setItem(OFF_KEY, "1"); else sessionStorage.removeItem(OFF_KEY); } catch (e) {} send({ ok: true }); return; }
  });

  (async function init() {
    const st = await B.storage.local.get(["settings", "data", "added", "gadded"]);
    settings = merge(st.settings); data = st.data || null; setGst(data); setQueued(st.added); setGQueued(st.gadded);
    tab = ["page", "settings", "record"].includes(settings.tab) ? settings.tab : "page";
    if (NFON && tab === "page") tab = "subs"; else if (!NFON && settings.tab === "subs") tab = "page";
    if (settings.disabledHosts.includes(location.hostname) || tabOff()) { siteOff = true; return; }
    if (!document.body) return;
    startWatching();
    watchSubs();
    if (NFON) nfStart();
    schedule(50);
  })();
})();
