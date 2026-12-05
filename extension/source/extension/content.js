(function () {
  "use strict";
  if (window.top !== window || window.__jlsLoaded) return;
  window.__jlsLoaded = true;
  const B = typeof browser !== "undefined" ? browser : chrome;
  const DEFAULTS = {
    furigana: true, badge: true, minimized: false, secOpen: { vocab: false, grammar: false, settings: false, record: false }, highlight: false, goalHl: false, gloss: false, dict: true, autoplay: false,
    hl: { mastered: true, learned: true, studying: true, discovered: true },
    gram: true, ghl: { mastered: true, learned: true, studying: true, discovered: true, "not-started": true, none: true },
    knownFrom: 4,
    knownKanjiFrom: 5,
    goalLevel: 3,
    disabledHosts: []
  };
  const HL_KEYS = ["mastered", "learned", "studying", "discovered"];
  const merge = (s) => { const m = merge0(s); if (!m.highlight) for (const k of HL_KEYS) m.hl[k] = false; m.highlight = HL_KEYS.some(k => m.hl[k]); return m; };
  const merge0 = (s) => ({ ...DEFAULTS, ...(s || {}), hl: { ...DEFAULTS.hl, ...((s || {}).hl || {}) }, ghl: { ...DEFAULTS.ghl, ...((s || {}).ghl || {}) }, gram: (s || {}).gram !== false, secOpen: { ...DEFAULTS.secOpen, ...((s || {}).secOpen || {}) },
    knownFrom: Number.isInteger((s || {}).knownFrom) ? s.knownFrom : DEFAULTS.knownFrom, knownKanjiFrom: Number.isInteger((s || {}).knownKanjiFrom) ? s.knownKanjiFrom : DEFAULTS.knownKanjiFrom, goalLevel: [1, 2, 3, 4, 5].includes((s || {}).goalLevel) ? s.goalLevel : DEFAULTS.goalLevel,
    disabledHosts: Array.isArray((s || {}).disabledHosts) ? s.disabledHosts.filter(h => typeof h === "string") : [] });

  const meta = new WeakMap();   // word element -> {key, rd}; kept out of the page-visible DOM
  const JP = /[぀-ヿ㐀-鿿]/;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "RT", "RP", "CODE", "PRE", "SVG", "CANVAS"]);
  let settings = merge(), data = null, idx = null, stats = null, summary = null, badge = null, phase = "idle", errorMsg = "";
  // ---- grammar: the points of Hermes' grammar index found on the page, drawn as bars under the words (like the Sentence Breakdown) ----
  const G_BANDS = ["mastered", "learned", "studying", "discovered", "not-started", "none"];
  const G_COLOR = { mastered: ["#9A84C4", "#000"], learned: ["#6A9356", "#000"], studying: ["#C4A235", "#000"], discovered: ["#4F72A8", "#000"], "not-started": ["#3A2F26", "#DCC8B0"], none: ["#8A8A8A", "#000"] };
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
    c.toggle("jls-hl", !!settings.highlight);
    for (const k of ["mastered", "learned", "studying", "discovered"]) c.toggle("jls-hl-" + k, !!settings.hl[k]);
    c.toggle("jls-goal", !!settings.goalHl);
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
    return true;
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
    const group = occs && occs.length ? { occs: occs.map(o => ({ id: o.id, segs: o.segs, spans: [] })), spans: [] } : null;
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
    for (const s of segs) {
      if (s.k === "w") { const sp = document.createElement("span"); sp.className = "jls-w"; if (s.st) sp.dataset.st = s.st; else if (s.jl) sp.dataset.jl = String(s.jl); if (queued.has(s.key)) sp.dataset.q = "1"; meta.set(sp, { key: s.key, rd: s.rd || "" }); addParts(sp, s.parts); frag.appendChild(sp); }
      else addParts(frag, s.parts);
    }
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
    if (group && group.spans.length) { ggroups.push(group); gStyle(group); }
  }
  // Bars: each visible point gets a lane (overlapping points stack), drawn as a 4px bar under its letters, with its level chip at its start.
  const LANE = 7;
  function gVisible(o) { return settings.gram && settings.ghl[gBand(o.id)] !== false; }
  function gStyle(group) {
    const vis = group.occs.filter(gVisible).sort((a, b) => a.segs[0][0] - b.segs[0][0]), ends = [];
    for (const o of vis) { const a = o.segs[0][0], b = o.segs[o.segs.length - 1][1]; let L = ends.findIndex(e => e <= a); if (L < 0) { L = ends.length; ends.push(b); } else ends[L] = b; o.lane = L; }
    const pad = 3 + Math.max(1, ends.length) * LANE;
    for (const sp of group.spans) {
      const on = gOf.get(sp).occs.filter(o => vis.includes(o));
      if (!on.length) { sp.style.backgroundImage = ""; sp.style.paddingBottom = ""; sp.classList.remove("jls-gon"); continue; }
      sp.classList.add("jls-gon"); sp.style.setProperty("--gp", pad + "px"); sp.style.paddingBottom = pad + "px";
      sp.style.backgroundImage = on.map(o => { const c = G_COLOR[gBand(o.id)][0]; return `linear-gradient(${c},${c})`; }).join(",");
      const st = o => o.spans[0] === sp;   // a point's first piece starts 2px in, so two points side by side stay apart
      sp.style.backgroundSize = on.map(o => st(o) ? "calc(100% - 2px) 4px" : "100% 4px").join(",");
      sp.style.backgroundPosition = on.map(o => `${st(o) ? 2 : 0}px calc(100% - ${pad - 2 - o.lane * LANE}px)`).join(",");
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
        if (inSiteRuby(node)) for (const sg of segs) for (const pt of sg.parts) pt.r = "";   // the site already shows furigana here: never add a second row
        JLS.addCounted(stats, counted);
        let occs = [];
        if (self.JLSG) { let st = 0; const T = toks.map(t => { const o = { s: t.s, b: t.b, p: t.p, p1: t.d, p2: t.e, cf: t.c, r: t.r || "", st }; st += t.s.length; return o; }); try { occs = JLSG.find(T, toks.map(t => t.s).join("")); } catch (e) { occs = []; } }
        for (const o of occs) { gstats.occ++; gstats.all.push(o.id); if (!gstats.uniq.has(o.id)) gstats.uniq.set(o.id, 1); }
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
      if (!document.body || !isJapanesePage()) return;
      active = true; applyClasses(); idx = JLS.buildIndex(data); stats = JLS.newStats();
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

  // ---- badge (shadow DOM so page CSS cannot touch it) ----
  let host = null, shadow = null, open = false;
  function ensureBadge() {
    if (host) return;
    host = document.createElement("div"); host.className = "jls-skip"; host.style.cssText = "all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;";
    shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>
      .b,.c{font:13px/1.45 system-ui,"Hiragino Sans","Yu Gothic",sans-serif;background:#000;color:#FFF;border:2px solid #75825A;border-radius:14px;box-shadow:0 6px 22px rgba(0,0,0,.55)}
      .m{color:#9C9B99;font-size:12px}.big{font-size:13px;font-weight:700}
      .secT{font-weight:700;color:#F2DB8D;display:flex;align-items:center;gap:6px;cursor:pointer}.secT .arr{margin-left:auto;color:#F2DB8D;font-size:11px}.secT .m{font-weight:400}
      .sep{border-top:1.5px solid #464625;margin:9px 0 7px}
      input.sw{-webkit-appearance:none;appearance:none;width:30px;height:18px;border-radius:9px;background:#464625;position:relative;flex:none;margin:0;cursor:pointer}
      input.sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#9C9B99;transition:left .15s}
      input.sw:checked{background:#75825A}input.sw:checked::after{left:14px;background:#F2DB8D}input.sw:disabled{opacity:.4;cursor:default}
      input.sw:focus-visible,.bt:focus-visible{outline:2px solid #FFD84D;outline-offset:2px}
      .bt{font:700 12px system-ui,sans-serif;border-radius:9px;padding:4px 10px;background:transparent;color:#FFF;border:2px solid #9C9B99;cursor:pointer;margin:0}
      .bt:hover:not(:disabled){border-color:#F2DB8D}.bt.pri{background:#75825A;color:#000;border-color:#F2DB8D}.bt:disabled{opacity:.4;cursor:default}
      .dot{display:inline-block;width:10px;height:10px;border-radius:3px;flex:none}
      .chipn{display:inline-block;font:700 11px/17px system-ui,sans-serif;border-radius:8px;min-width:17px;padding:0 5px;text-align:center}
      .mbar{position:relative;display:inline-block;width:44px;height:17px;flex:none}.mbar::before{content:"";position:absolute;left:4px;right:0;top:7px;height:4px;border-radius:3px;background:var(--gc)}.mbar .chipn{position:absolute;left:0;top:0;background:var(--gc);color:var(--gt)}
      @media (prefers-reduced-motion:reduce){input.sw::after{transition:none}}
      .b{padding:10px 12px;min-width:250px;max-width:280px;cursor:default}
      .hb{float:right;margin-left:8px;font-size:16px;line-height:1}.hb span{cursor:pointer;color:#9C9B99;padding:0 4px}.hb span:hover{color:#fff}.pill{font-weight:700;font-size:13px;cursor:pointer}
      .stat{cursor:pointer}.stat + .stat{margin-top:5px}
      table{border-collapse:collapse;margin-top:5px;width:100%}td{padding:1px 2px;font-size:12px}td:last-child{text-align:right}td .dot{margin-right:6px;vertical-align:-1px}
      label{display:flex;align-items:center;gap:8px;font-size:12.5px;padding:3px 0;cursor:pointer}.sub{margin-left:22px}label .dot{width:9px;height:9px}
      .full{display:block;width:100%;text-align:center;padding:6px 10px}.recb{font-size:14px;padding:8px 16px;margin:6px 0 0}.rd{color:#FF6B5E}.recb.on{background:#A3203A;border-color:#A3203A;color:#fff}
      .take{display:flex;align-items:center;gap:10px;font-size:13px;padding:4px 0}.take .tn{flex:1}.pb{width:32px;height:32px;border-radius:50%;padding:0;font-size:14px;display:inline-flex;align-items:center;justify-content:center}.pb.on{background:#464625}.x{background:none;border:0;color:#9C9B99;font-size:15px;padding:0 2px;margin:0;cursor:pointer}.x:hover{color:#fff}
    </style><div class="b" id="b"></div>`;
    const bEl = shadow.getElementById("b");
    const save = () => B.storage.local.set({ settings });
    bEl.addEventListener("change", (e) => {
      if (!e.isTrusted) return;
      const k = e.target.dataset && e.target.dataset.k; if (!k) return;
      if (k === "hlAll") { for (const h of HL_KEYS) settings.hl[h] = e.target.checked; settings.goalHl = e.target.checked; }
      else if (k.startsWith("hl.")) settings.hl[k.slice(3)] = e.target.checked;
      else if (k.startsWith("ghl.")) settings.ghl[k.slice(4)] = e.target.checked; else settings[k] = e.target.checked;
      settings.highlight = HL_KEYS.some(h => settings.hl[h]);
      applyClasses(); save();
      if (k === "gram" || k.startsWith("ghl.")) gRestyle();
      if (k === "hlAll" || k.startsWith("hl.") || k === "goalHl" || k === "gram" || k.startsWith("ghl.") || k === "dict") renderBadge();
    });
    bEl.addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      const actEl = e.target.closest && e.target.closest("[data-act]"), act = actEl && actEl.dataset.act, ai = actEl ? Number(actEl.dataset.i) : -1;
      if (act === "min") { settings.minimized = true; save(); renderBadge(); return; }
      if (act === "restore") { settings.minimized = false; save(); renderBadge(); return; }
      if (act === "close") { if (rec.st === "recording") recStop(); recStopPlay(); settings.badge = false; save(); renderBadge(); return; }
      if (act === "rec-toggle") { if (rec.st === "recording") recStop(); else recStart(); return; }
      if (act === "rec-play") { recPlay(ai); return; }
      if (act === "rec-del") { recDel(ai); return; }
      if (act === "opts") { B.runtime.sendMessage({ type: "openOptions" }); return; }
      if (e.target.closest("label,button,input")) return;
      const sec = e.target.closest("[data-sec]");
      if (sec) { const k = sec.dataset.sec; settings.secOpen[k] = !settings.secOpen[k]; save(); renderBadge(); }
    });
    document.documentElement.appendChild(host); if (document.fullscreenElement) placeHosts();
  }
  function renderBadge() {
    if (!settings.badge || (phase === "idle" && !subMode)) { if (host) host.style.display = "none"; return; }
    ensureBadge(); host.style.display = "";
    const b = shadow.getElementById("b");
    if (phase === "error") { b.innerHTML = `<div class="m">Reader error: ${esc(String(errorMsg))}</div>`; return; }
    if (!summary && !subMode) { b.innerHTML = `<div class="m">Loading dictionary…</div>`; return; }
    const s = summary, gs = gsum;
    if (settings.minimized) { b.innerHTML = `<div class="pill" data-act="restore" title="Click to restore">${rec.st === "recording" ? `<span class="rd">●</span> ${fmtT(Date.now() - rec.t0)} · ` : ""}${s ? s.pctUniq + "% · " + s.pctOcc + "%" : "字幕"}${gs ? ` <span class="m">· grammar ${gs.pctUniq}%</span>` : ""}</div>`; return; }
    const so = settings.secOpen, arr = (k) => `<span class="arr">${so[k] ? "▾" : "▸"}</span>`;
    const dot = (c) => `<span class="dot" style="background:${c}"></span>`;
    const bar = (band) => `<span class="mbar" style="--gc:${G_COLOR[band][0]};--gt:${G_COLOR[band][1]}"><span class="chipn">N</span></span>`;
    const sw = (k, on, dis) => `<input type="checkbox" class="sw" data-k="${k}"${on ? " checked" : ""}${dis ? " disabled" : ""}>`;
    const VC = { mastered: "#9A84C4", learned: "#6A9356", studying: "#C4A235", discovered: "#4F72A8" };
    let h = `<span class="hb"><span data-act="min" title="Minimize">–</span><span data-act="close" title="Close">×</span></span>`;
    if (s) {
      h += `<div class="stat" data-sec="vocab"><div class="big">${s.pctUniq}% Known Vocab</div><div class="m">${s.knownUniq} / ${s.totalUniq} different words${phase === "working" ? " · analyzing…" : ""}</div></div>
        <div class="stat" data-sec="vocab"><div class="big">${s.pctOcc}% Known Text</div><div class="m">${s.knownOcc} / ${s.totalOcc} words</div></div>`;
      if (so.vocab) h += `<table>
        <tr><td>${dot(VC.mastered)}Mastered</td><td>${s.uniq.mastered}</td></tr><tr><td>${dot(VC.learned)}Learning</td><td>${s.uniq.learned}</td></tr>
        <tr><td>${dot(VC.studying)}Studying</td><td>${s.uniq.studying}</td></tr><tr><td>${dot(VC.discovered)}Discovering</td><td>${s.uniq.discovered}</td></tr>
        <tr><td>${dot("#8A8A8A")}Not on your list</td><td>${s.uniq.unknown}</td></tr></table>`;
    } else h += `<div class="big">Subtitle mode</div><div class="m">${data ? "Right-click a word for your dictionary." : "No words imported yet, so nothing is colored. Open the extension's toolbar menu and press Import."}</div>`;
    if (gs) {
      h += `<div class="sep"></div><div class="stat" data-sec="grammar"><div class="big">${gs.pctUniq}% Known Grammar</div><div class="m">${gs.knownUniq} / ${gs.totalUniq} different points</div></div>
        <div class="stat" data-sec="grammar"><div class="big">${gs.pctOcc}% Known Grammar Text</div><div class="m">${gs.knownOcc} / ${gs.totalOcc} grammar points</div></div>`;
      if (so.grammar) h += `<table>${G_BANDS.map(bd => `<tr><td>${dot(G_COLOR[bd][0])}${G_NAME[bd]}</td><td>${gs.band[bd]}</td></tr>`).join("")}</table>`;
    }
    h += `<div class="sep"></div><div class="secT" data-sec="settings">Settings${arr("settings")}</div>`;
    if (so.settings) {
      const vAll = HL_KEYS.every(k => settings.hl[k]) && settings.goalHl;
      h += `<label>${sw("furigana", settings.furigana)}Furigana on unlearned kanji</label>
        <label>${sw("dict", settings.dict)}Dictionary popup (hover / click)</label>
        <label class="sub">${sw("autoplay", settings.autoplay, !settings.dict)}Play audio when a word is clicked</label>
        <label>${sw("hlAll", vAll)}<b>Highlight vocab</b></label>
        ${HL_KEYS.map(k => `<label class="sub">${sw("hl." + k, settings.hl[k])}${dot(VC[k])}${ST[k][0]}</label>`).join("")}
        <label class="sub">${sw("goalHl", settings.goalHl)}${dot("#F44336")}Not on your list, ${settings.goalLevel === 5 ? "N5" : "N5–N" + settings.goalLevel}</label>
        ${subMode ? `<label>${sw("gloss", settings.gloss)}English under words you don't know</label>` : ""}
        <label>${sw("gram", settings.gram)}<b>Underline grammar</b></label>
        ${G_BANDS.map(bd => `<label class="sub">${sw("ghl." + bd, settings.ghl[bd] !== false, !settings.gram)}${bar(bd)}${G_NAME[bd]}</label>`).join("")}`;
    }
    h += `<div class="sep"></div><div class="secT" data-sec="record">Record${arr("record")}</div>`;
    if (so.record) {
      const recing = rec.st === "recording";
      h += `<button class="bt recb${recing ? " on" : ""}" data-act="rec-toggle">${recing ? "■ Stop " + fmtT(Date.now() - rec.t0) : `<span class="rd">●</span> Record`}</button>`;
      if (rec.err) h += `<div class="m" style="margin-top:4px">${esc(rec.err)}</div>`;
      h += `<div style="margin-top:4px">` + rec.takes.map((t, i) => `<div class="take"><button class="bt pb${rec.playing === i ? " on" : ""}" data-act="rec-play" data-i="${i}" title="${rec.playing === i ? "Stop" : "Play"}">${rec.playing === i ? "■" : "▶"}</button><span class="tn">Take ${t.n}</span><span class="m">${fmtT(t.dur)}</span><button class="x" data-act="rec-del" data-i="${i}" title="Delete">✕</button></div>`).join("") + `</div>`;
      h += `<div class="m" style="font-size:11px;margin-top:2px">Takes are not saved.</div>`;
    }
    h += `<div class="sep"></div><button class="bt full" data-act="opts">Import / options</button>`;
    b.innerHTML = h;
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
  async function playAudio() {
    if (!curAudio) return;
    const ctx = getCtx(); stopAudio(); setAudStatus("…");
    let res = null; try { res = await B.runtime.sendMessage({ type: "audio", kanji: curAudio.kanji, kana: curAudio.kana }); } catch (e) {}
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
  const chgId = (srsId, dir) => srsId + "|" + (dir > 0 ? "up" : "down") + "|" + dayKey();
  function stgHtml(changes) {
    const tr = curTr; if (!tr || !tr.srsId || !tr.stages) return "";
    const net = changes.filter(x => x.srsId === tr.srsId && !x.exported).reduce((a, x) => a + x.dir, 0);
    const lab = { m: "Meaning", r: "Reading" };
    const parts = ["m", "r"].filter(k => Number.isInteger(tr.stages[k])).map(k => { const a = tr.stages[k], b = Math.max(1, Math.min(9, a + net)); return `${lab[k]} stage ${a}${b !== a ? " → " + b : ""}`; });
    const did = d => changes.some(x => x.id === chgId(tr.srsId, d));
    return `<div class="box"><b>Flashcards</b> <span class="m">(as of last export)</span><div>${parts.join(" · ")}</div>
      <div class="addrow"><button class="bt" data-act="stg-up"${did(1) ? " disabled" : ""}>▲ Stage up</button><button class="bt" data-act="stg-down"${did(-1) ? " disabled" : ""}>▼ Stage down</button></div>
      <div class="m" id="stgmsg"></div></div>`;
  }
  function inTracker(key, e) {
    if (!idx) return false;
    if (idx.info.has(key)) return true;
    if (e) { const forms = e.k.length ? e.k : e.r; return forms.some(f => idx.info.has(f)); }
    return false;
  }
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
  async function logStage(dir) {
    if (!curTr || !curTr.srsId) return;
    const st = await B.storage.local.get("changes"); const changes = st.changes || [];
    const id = chgId(curTr.srsId, dir);
    const box = pShadow.getElementById("stg");
    if (!changes.some(x => x.id === id)) { changes.push({ id, srsId: curTr.srsId, dir, at: Date.now(), word: curKey, exported: false }); await B.storage.local.set({ changes }); }
    box.innerHTML = stgHtml(changes);
    const msg = pShadow.getElementById("stgmsg"); if (msg) msg.textContent = (dir > 0 ? "Stage up" : "Stage down") + " saved. Export your changes from the extension options, then import them in Hermes.";
  }

  // ---- dictionary popup ----
  let pHost = null, pShadow = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const VNAMES = ["Not started", "Discovering 1", "Discovering 2", "Discovering 3", "Studying 1", "Studying 2", "Studying 3", "Learning 1", "Learning 2", "Learning 3", "Mastered"];
  const ST = { mastered: ["Mastered", "#9A84C4"], learned: ["Learning", "#6A9356"], studying: ["Studying", "#C4A235"], discovered: ["Discovering", "#4F72A8"], "not-started": ["Not started", "#8A8A8A"] };
  function closePopup() { if (pHost) pHost.style.display = "none"; stopAudio(); }
  function ensurePopup() {
    if (pHost) return;
    pHost = document.createElement("div"); pHost.className = "jls-skip";
    pHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;right:12px;top:12px;";
    pShadow = pHost.attachShadow({ mode: "closed" });
    pShadow.innerHTML = `<style>
      .b,.c{font:13px/1.45 system-ui,"Hiragino Sans","Yu Gothic",sans-serif;background:#000;color:#FFF;border:2px solid #75825A;border-radius:14px;box-shadow:0 6px 22px rgba(0,0,0,.55)}
      .m{color:#9C9B99;font-size:12px}.big{font-size:13px;font-weight:700}
      .secT{font-weight:700;color:#F2DB8D;display:flex;align-items:center;gap:6px;cursor:pointer}.secT .arr{margin-left:auto;color:#F2DB8D;font-size:11px}.secT .m{font-weight:400}
      .sep{border-top:1.5px solid #464625;margin:9px 0 7px}
      input.sw{-webkit-appearance:none;appearance:none;width:30px;height:18px;border-radius:9px;background:#464625;position:relative;flex:none;margin:0;cursor:pointer}
      input.sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#9C9B99;transition:left .15s}
      input.sw:checked{background:#75825A}input.sw:checked::after{left:14px;background:#F2DB8D}input.sw:disabled{opacity:.4;cursor:default}
      input.sw:focus-visible,.bt:focus-visible{outline:2px solid #FFD84D;outline-offset:2px}
      .bt{font:700 12px system-ui,sans-serif;border-radius:9px;padding:4px 10px;background:transparent;color:#FFF;border:2px solid #9C9B99;cursor:pointer;margin:0}
      .bt:hover:not(:disabled){border-color:#F2DB8D}.bt.pri{background:#75825A;color:#000;border-color:#F2DB8D}.bt:disabled{opacity:.4;cursor:default}
      .dot{display:inline-block;width:10px;height:10px;border-radius:3px;flex:none}
      .chipn{display:inline-block;font:700 11px/17px system-ui,sans-serif;border-radius:8px;min-width:17px;padding:0 5px;text-align:center}
      .mbar{position:relative;display:inline-block;width:44px;height:17px;flex:none}.mbar::before{content:"";position:absolute;left:4px;right:0;top:7px;height:4px;border-radius:3px;background:var(--gc)}.mbar .chipn{position:absolute;left:0;top:0;background:var(--gc);color:var(--gt)}
      @media (prefers-reduced-motion:reduce){input.sw::after{transition:none}}
      .c{font-size:14px;padding:12px 14px;width:320px;max-height:70vh;overflow:auto}
      .w{font:700 24px "Hiragino Sans","Yu Gothic",system-ui,sans-serif}.rd{color:#9C9B99;font-size:15px}
      .x{float:right;cursor:pointer;color:#9C9B99;font-size:18px;line-height:1;margin-left:8px}.x:hover{color:#FFF}
      .hd{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .lk{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
      a{color:#F2DB8D;text-decoration:none}a:hover{text-decoration:underline}
      .jl{display:inline-block;font:700 12px system-ui,sans-serif;border-radius:999px;padding:2px 10px;margin-top:8px}.jl.ok{background:#6A9356;color:#0B1A08}.jl.hi{background:#C4A235;color:#241C00}.jl.no{border:1.5px solid #464625;color:#9C9B99;font-weight:600}.jlp{font-size:11px;color:#9C9B99;border:1px solid #464625;border-radius:999px;padding:0 6px;margin-left:6px}
      .box{margin-top:10px;padding:8px 10px;border:1.5px solid #464625;border-radius:10px;font-size:13px}
      .addrow{display:flex;gap:5px;margin-top:8px}.addrow .bt{flex:1 1 0;min-width:0;font-size:11px;padding:4px 3px;white-space:nowrap}
      .defs{margin-top:8px}.more{background:none;border:0;padding:0;margin-top:4px;color:#F2DB8D;font:700 12px system-ui,sans-serif;cursor:pointer}.more:hover{text-decoration:underline}
      .pos{color:#9C9B99;font-size:11px;font-style:italic}.sense{margin:3px 0 0}
      .ent{border-top:1.5px solid #464625;margin-top:8px;padding-top:6px}
      .spk{width:30px;height:30px;border:1.5px solid #FFF;border-radius:50%;background:transparent;color:#FFF;display:inline-grid;place-items:center;cursor:pointer;padding:0;font-size:13px}.spk:hover{background:rgba(255,255,255,.12)}
      .gbar{position:relative;height:17px;margin-top:8px}.gbar::before{content:"";position:absolute;left:0;right:0;top:7px;height:4px;border-radius:3px;background:var(--gc)}.gbar .chipn{position:absolute;left:0;top:0;background:var(--gc);color:var(--gt)}
      .gm{margin-top:6px;font-size:15px}.found{margin-top:6px;font-size:13px;color:#9C9B99}.found b{color:#FFF;font-family:"Hiragino Sans","Yu Gothic",system-ui,sans-serif}
      .gpill{display:inline-flex;align-items:center;gap:6px;font:700 12px system-ui,sans-serif;border-radius:999px;padding:2px 10px 2px 3px;border:1.5px solid var(--gc)}.gpill .chipn{background:var(--gc);color:var(--gt)}
      .tl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:13px}.tl .k{color:#9C9B99}.tl span a + a{margin-left:10px}
      .sent{margin-top:6px;font:16px/1.7 "Hiragino Sans","Yu Gothic",system-ui,sans-serif;padding:6px 8px;border:1.5px solid #464625;border-radius:8px}
    </style><div class="c" id="c"></div>`;
    pShadow.getElementById("c").addEventListener("click", (e) => {
      if (!e.isTrusted) return; const el = e.target.closest && e.target.closest("[data-act]"); const act = el && el.dataset.act; if (!act) return;
      if (act === "pclose") closePopup(); else if (act === "play") playAudio();
      else if (act === "more") { const r = el.nextElementSibling; if (r) { r.hidden = !r.hidden; el.textContent = r.hidden ? "Show more ▾" : "Show less ▴"; } }
      else if (act.startsWith("addword-")) addWord(act.slice(8)); else if (act.startsWith("gadd-")) gAdd(act.slice(5));
      else if (act === "stg-up") logStage(1); else if (act === "stg-down") logStage(-1);
      else if (act === "sent-save" || act === "sent-break") queueSentence(curSent, act === "sent-save" ? "save" : "break");
    });
    document.documentElement.appendChild(pHost); if (document.fullscreenElement) placeHosts();
  }
  const jlHtml = l => !l ? `<div><span class="jl no" title="Not on the JLPT word lists: usually a rare word, though a few everyday words are missing from the lists">No JLPT level</span></div>` : l >= settings.goalLevel ? `<div><span class="jl ok">JLPT N${l} · within your N${settings.goalLevel} goal</span></div>` : `<div><span class="jl hi">JLPT N${l} · above your N${settings.goalLevel} goal</span></div>`;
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
    <div class="addrow"><button class="bt" data-act="sent-save">＋ Save sentence</button><button class="bt" data-act="sent-break">Break down in Hermes ↗</button></div><div class="m" id="sentmsg"></div></div>` : "";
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
    function sayDone(t) { const m = !fromMenu && pShadow && pHost && pHost.style.display !== "none" && pShadow.getElementById("sentmsg"); if (m) m.textContent = t; else toast(t, ja); }
  }
  function toast(t, ja) {   // a short note in the popup's place, for the right-click menu
    ensurePopup(); const box = pShadow.getElementById("c");
    box.innerHTML = `<span class="x" data-act="pclose">×</span><b>Japanese Study Reader</b>${ja ? `<div class="sent" lang="ja">${esc(ja)}</div>` : ""}<div class="m" style="margin-top:6px">${esc(t)}</div>`;
    pHost.style.display = ""; clearTimeout(toast.t); toast.t = setTimeout(() => { if (box.querySelector(".sent") || !ja) closePopup(); }, 5000);
  }
  // Both popups use one order: the word or point with its speaker, its level, the first two meanings (more on request),
  // dictionary / explanation links, your list (add or stage buttons), then the sentence it sits in.
  const moreHtml = (shown, rest) => shown + (rest ? `<button class="more" data-act="more">Show more ▾</button><div class="rest" hidden>${rest}</div>` : "");
  const linkRows = rows => `<div class="box"><div class="tl">${rows.map(([k, links]) => `<span class="k"${k === "日本語" ? ' lang="ja"' : ""}>${k}</span><span>${links.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join("")}</span>`).join("")}</div></div>`;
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
  const addButtons = (pre, q) => `<div class="addrow"><button class="bt" data-act="${pre}-discovered"${q === "discovered" ? " disabled" : ""}>＋ Discovering</button><button class="bt" data-act="${pre}-studying"${q === "studying" ? " disabled" : ""}>＋ Studying</button><button class="bt" data-act="${pre}-learned"${q === "learned" ? " disabled" : ""}>＋ Learning</button></div>`;
  async function openPopup(el) {
    ensurePopup(); curGrammar = null;
    const mt = meta.get(el); if (!mt) return; const key = mt.key, rd = mt.rd;
    curSent = sentenceAround(el, 0);
    const box = pShadow.getElementById("c");
    box.innerHTML = `<span class="x" data-act="pclose">×</span><span class="w">${esc(key)}</span><div class="m">Looking up…</div>`;
    pHost.style.display = "";
    let res; try { res = await B.runtime.sendMessage({ type: "define", key, rd }); } catch (e) { res = { ok: false, error: String(e) }; }
    const tr = idx && idx.info.get(key);
    curTr = tr || null; curKey = key;
    let changes = [], addedList = []; try { const g = await B.storage.local.get(["changes", "added"]); changes = g.changes || []; addedList = g.added || []; } catch (e) {}
    curAudio = null; curEntry = null;
    const q = encodeURIComponent(key);
    const rom = kanaRomaji(res && res.ok && res.entries.length ? res.entries[0].r[0] : key);   // the same links, in the same order, as the Vocab list in Hermes
    const links = `<div class="box"><div class="lk">${[["https://takoboto.jp/?q=" + q, "Takoboto"], ["https://jisho.org/search/" + q, "Jisho"], ["https://jiten.moe/parse?text=" + q, "Jiten"], ...(rom ? [["https://www.japanesevocabmaker.com/usage/" + encodeURIComponent(rom), "Word Usage"]] : [])]
      .map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join("")}</div></div>`;
    let hdr, level = "", defs;
    const ok = res && res.ok && res.entries.length;
    if (ok) {
      curEntry = res.entries[0]; const e0 = res.entries[0]; curAudio = { kanji: e0.k.find(x => x === key) || e0.k[0] || e0.r[0], kana: e0.r[0] };
      const sense = (s, q) => `<div class="sense">${q + 1}. ${esc(s.g)} <span class="pos">${esc(s.p.join(", "))}</span></div>`;
      hdr = `<div class="hd"><span class="w">${esc(key)}</span><span class="rd">${esc(e0.r.join("、"))}</span><button class="spk" data-act="play" title="Play audio">🔊</button></div>`;
      level = jlHtml(e0.l);
      let rest = e0.s.slice(2).map((s, q) => sense(s, q + 2)).join("");
      if (e0.k.length > 1 || (e0.k.length && key !== e0.k[0])) rest += `<div class="m">Spellings: ${esc(e0.k.join("・"))}</div>`;
      if (e0.d && e0.d !== key) rest += `<div class="m">Usually written ${esc(e0.d)}</div>`;
      (e0.n || []).forEach(([lab, txt]) => { rest += `<div class="m">${esc(lab)}: ${esc(txt)}</div>`; });
      res.entries.slice(1).forEach(e => {
        const word = e.k.length ? e.k[0] : e.r[0];
        rest += `<div class="ent"><span class="w" style="font-size:17px">${esc(word)}</span> <span class="rd">${esc(e.r.join("、"))}</span>${e.l ? `<span class="jlp">N${e.l}</span>` : ""}${e.k.length > 1 ? `<div class="m">${esc(e.k.join("・"))}</div>` : ""}${e.s.map(sense).join("")}</div>`;
      });
      defs = `<div class="defs">${moreHtml(e0.s.slice(0, 2).map(sense).join(""), rest)}</div>`;
    } else {
      hdr = `<div class="hd"><span class="w">${esc(key)}</span></div>`;
      defs = `<div class="m defs">${res && res.ok === false ? "Dictionary error: " + esc(res.error) : "No dictionary entry found."}</div>`;
    }
    let list;
    if (tr) {
      const sg = JLS.stageOf(tr), col = (ST[JLS.bandOf(sg)] || ST["not-started"])[1];
      list = `<div class="box"><div class="hd" style="gap:6px"><span class="dot" style="background:${col}"></span><b>${VNAMES[sg]}</b><span class="m">on your Vocab list${tr.level ? " · " + esc(tr.level) : ""}</span></div>${tr.meaning ? `<div class="m">${esc(tr.meaning)}</div>` : ""}</div>` + `<div id="stg">${stgHtml(changes)}</div>`;
    } else {
      const known = inTracker(key, ok ? res.entries[0] : null), qi = addedList.find(a => a.key === key && !a.exported), qs = qi ? (qi.status || "discovered") : "";
      list = `<div class="box"><div>${known ? "On your Vocab list" : qi ? "<b>Already saved to export</b>" : "Not on your Vocab list"}</div>`
        + (!known && ok ? addButtons("addword", qs) + `<div class="m" id="addmsg">${qs ? "Queued as " + (ADDN[qs] || ADDN.discovered) + "." : ""}</div>` : "") + `</div>`;
    }
    box.innerHTML = `<span class="x" data-act="pclose">×</span>` + hdr + `<div class="m" id="aud"></div>` + level + defs + links + list + sentButtons();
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
    const band = gBand(g.id), [bg, fg] = G_COLOR[band], vars = `--gc:${bg};--gt:${fg}`;
    curSent = sentenceAround(span, 0);
    curFound = occ.spans.map(sp => sp.textContent).join("").replace(/\s+/g, "");
    curAudio = { kanji: curFound, kana: curFound, grammar: true };
    let gadded = []; try { gadded = (await B.storage.local.get("gadded")).gadded || []; } catch (e) {}
    const q = gadded.find(x => x.id === g.id && !x.exported), qs = q ? q.status : "";
    const list = gst.has(g.id)
      ? `<div class="box"><div class="hd" style="gap:8px"><span class="gpill" style="${vars}"><span class="chipn">${esc(lvShort(g.lv))}</span>${esc(VNAMES[gst.get(g.id)] || "Not started")}</span><span>on your Grammar list</span></div></div>`
      : `<div class="box"><div>${q ? "<b>Already saved to export</b>" : "Not on your Grammar list"}</div>${addButtons("gadd", qs)}<div class="m" id="gaddmsg">${qs ? "Queued as " + ADDN[qs] + "." : ""}</div></div>`;
    const parts = String(g.m || "").split(/;\s*/).filter(Boolean);
    const exp = x => `<div class="sense">${esc(x)}</div>`;
    const defs = `<div class="defs">${moreHtml(parts.slice(0, 2).map(exp).join(""), parts.slice(2).map(exp).join(""))}<div class="found">Found here: <b lang="ja">${esc(curFound)}</b> · ${esc(g.cat)}</div></div>`;
    pShadow.getElementById("c").innerHTML = `<span class="x" data-act="pclose">×</span><div class="hd"><span class="w">${esc(g.p)}</span><button class="spk" data-act="play" title="Play audio">🔊</button></div><div class="m" id="aud"></div>
      <div class="gbar" style="${vars}"><span class="chipn">${esc(lvShort(g.lv))}</span></div>` + defs + gLinks(g) + list + sentButtons();
    pHost.style.display = "";
  }
  async function gAdd(status) {
    const g = curGrammar; if (!g || gst.has(g.id)) return;
    const st = await B.storage.local.get("gadded"); const list = st.gadded || [];
    const q = list.find(x => x.id === g.id && !x.exported);
    if (q) q.status = status; else list.push({ id: g.id, p: g.p, status, at: Date.now(), exported: false });
    await B.storage.local.set({ gadded: list });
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
  document.addEventListener("click", (e) => {
    if (!e.isTrusted || !settings.dict) return;
    if (e.target === pHost || (pHost && pHost.contains(e.target))) return;
    const w = e.target.closest && e.target.closest(".jls-w");
    if (!w || !meta.has(w)) { closePopup(); return; }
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
    if (!inf || inf.f) return;
    const known = w.dataset.st && (idx.stg.get(meta.get(w).key) || 0) >= settings.knownFrom;
    if (!w.dataset.st && inf.l) w.dataset.jl = String(inf.l);
    if (!known && inf.g) glossOf.set(w, [key, inf.g]);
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
      w.classList.add("jls-lw"); meta.set(w, { key: k, rd: k === surf ? rd : "" }); if (queued.has(k)) w.dataset.q = "1";
      if (st) w.dataset.st = st;
      if (tl) { const kj = [...surf].filter(c => JLS.KANJI_RE.test(c)); if (kj.length && kj.every(c => c === "々" || kanjiKnown(c))) tl.classList.add("jls-known"); }
      if (w.hasAttribute("data-part-token-index")) continue;          // the later parts of a word Language Reactor joined (それ|から): highlight only
      const ck = key + "|" + (k === surf ? rd : "");
      if (infoCache.has(ck)) applyInfo(w, infoCache.get(ck), key); else ask.push({ w, key, rd: k === surf ? rd : "", ck });
    }
    if (ask.length) {
      let res = null; try { res = await B.runtime.sendMessage({ type: "info", items: ask.map(a => ({ key: a.key, rd: a.rd })) }); } catch (e) {}
      if (res && res.ok) ask.forEach((a, i) => { infoCache.set(a.ck, res.out[i]); if (a.w.isConnected) applyInfo(a.w, res.out[i], a.key); });
    }
    refreshGloss();
  }
  function watchSubs() {
    const queue = () => { if (!subQueued) { subQueued = true; Promise.resolve().then(processSubs); } };
    new MutationObserver(recs => { for (const r of recs) { if (r.target.nodeType === 1 && r.target.closest && r.target.closest(".jls-glossrow")) continue; for (const n of r.addedNodes) if (n.nodeType === 1 && !(n.classList && n.classList.contains("jls-glossrow"))) { queue(); return; } if (subMode && r.removedNodes.length) { queue(); return; } } }).observe(document.body, { childList: true, subtree: true });
    queue();
  }

  let gedit = new Map();   // your edited meanings / structures from Hermes: id -> {m, cat}
  const setGst = d => { gst = new Map(); gedit = new Map(); for (const g of (d && Array.isArray(d.grammar) ? d.grammar : [])) if (g && typeof g.id === "string" && Number.isInteger(g.stage)) { gst.set(g.id, Math.max(0, Math.min(10, g.stage))); if (g.m || g.cat) gedit.set(g.id, { m: g.m, cat: g.cat }); } };
  B.storage.onChanged.addListener((ch) => {
    if (ch.added) { setQueued(ch.added.newValue); markQueued(); }
    if (ch.data) { data = ch.data.newValue || null; setGst(data); if (idx && data) idx = JLS.buildIndex(data); gRestyle(); gsum = gSummarize(); renderBadge(); }   // words already on the page update on reload
    if (ch.settings) { settings = merge(ch.settings.newValue); applyClasses(); gRestyle(); gsum = gSummarize(); if (summary && stats) { summary = JLS.summarize(stats, settings.knownFrom); } renderBadge(); }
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
    if (msg.type === "tabOff") { try { if (msg.off) sessionStorage.setItem(OFF_KEY, "1"); else sessionStorage.removeItem(OFF_KEY); } catch (e) {} send({ ok: true }); return; }
  });

  (async function init() {
    const st = await B.storage.local.get(["settings", "data", "added"]);
    settings = merge(st.settings); data = st.data || null; setGst(data); setQueued(st.added);
    if (settings.disabledHosts.includes(location.hostname) || tabOff()) return;
    if (!document.body) return;
    startWatching();
    watchSubs();
    schedule(50);
  })();
})();
