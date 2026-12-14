// Japanese Study Reader: Netflix subtitles (content script, netflix.com only, runs at document_start).
// Gets Netflix's own Japanese and English subtitle tracks through nf-hook.js, turns them into timed lines,
// and keeps track of which line is on screen. Drawing the lines is done by the subtitle display (built after the mockup);
// this file only supplies the data:   JSR_NF.cues.ja / JSR_NF.cues.en   arrays of { start, end, text } in seconds,
// JSR_NF.at(t, lang) the line at time t, JSR_NF.seek(seconds), JSR_NF.toSrt(lang) / toVtt(lang) for the file export,
// and a "jsr-nf" window event whenever the tracks or the current line change.
(() => {
  if (window.JSR_NF) return;
  const TAG = "jsrNf";
  const api = (typeof browser !== "undefined" && browser.runtime) ? browser : chrome;

  // ---- start the page hook as early as possible (before Netflix asks for its manifest)
  const s = document.createElement("script");
  s.src = api.runtime.getURL("nf-hook.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);

  // ---- parsing (also used by tests: see tests/subtitles/)
  const P = window.JSR_SUBPARSE = {
    // "00:01:02.345" / "01:02.345" / "1:02:03,456" -> seconds
    clock(s) {
      const m = String(s).trim().replace(",", ".").split(":").map(Number);
      return m.length === 3 ? m[0] * 3600 + m[1] * 60 + m[2] : m.length === 2 ? m[0] * 60 + m[1] : m[0];
    },
    entities(t) {
      return t.replace(/&lrm;|&rlm;|‎|‏/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
    },
    vtt(text) {
      const out = [];
      const blocks = String(text).replace(/\r/g, "").split(/\n{2,}/);
      for (const b of blocks) {
        const lines = b.split("\n");
        const i = lines.findIndex(l => l.includes("-->"));
        if (i < 0) continue;
        const [a, z] = lines[i].split("-->");
        const body = lines.slice(i + 1).join("\n")
          .replace(/<rt>[\s\S]*?<\/rt>|<rp>[\s\S]*?<\/rp>/g, "")   // furigana inside the file: we add our own
          .replace(/<[^>]+>/g, "");
        const t = P.entities(body).trim();
        if (t) out.push({ start: P.clock(a), end: P.clock(z.trim().split(/\s/)[0]), text: t });
      }
      return P.merge(out);
    },
    // TTML / DFXP / IMSC: times are "123456789t" ticks (ttp:tickRate) or clock times
    ttml(text) {
      const doc = new DOMParser().parseFromString(text, "text/xml");
      const root = doc.documentElement;
      const rate = +(root.getAttribute("ttp:tickRate") || root.getAttributeNS("http://www.w3.org/ns/ttml#parameter", "tickRate") || 10000000);
      const time = v => !v ? 0 : /t$/.test(v) ? parseInt(v) / rate : /ms$/.test(v) ? parseFloat(v) / 1000 : /s$/.test(v) ? parseFloat(v) : P.clock(v);
      // styles marking ruby text (furigana) so it can be dropped
      const rubyStyles = new Set();
      for (const st of doc.getElementsByTagName("*")) {
        if (st.localName !== "style") continue;
        const r = st.getAttribute("tts:ruby") || "";
        if (r === "text") rubyStyles.add(st.getAttribute("xml:id"));
      }
      const textOf = n => {
        let t = "";
        for (const c of n.childNodes) {
          if (c.nodeType === 3) t += c.nodeValue;
          else if (c.nodeType === 1) {
            if (c.localName === "br") t += "\n";
            else if ((c.getAttribute("tts:ruby") || "") === "text" || rubyStyles.has(c.getAttribute("style"))) continue;
            else t += textOf(c);
          }
        }
        return t;
      };
      const out = [];
      for (const p of doc.getElementsByTagName("*")) {
        if (p.localName !== "p") continue;
        const t = P.entities(textOf(p)).replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
        if (t) out.push({ start: time(p.getAttribute("begin")), end: time(p.getAttribute("end")), text: t });
      }
      return P.merge(out.sort((a, b) => a.start - b.start));
    },
    // Netflix sometimes splits one line into two cues with the same times (e.g. two speakers): join them
    merge(cues) {
      const out = [];
      for (const c of cues) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.start - c.start) < 0.01 && Math.abs(last.end - c.end) < 0.01) { if (last.text !== c.text) last.text += "\n" + c.text; }
        else out.push(c);
      }
      return out;
    },
    parse(text) { return /^\s*WEBVTT/.test(text) ? P.vtt(text) : /<tt[\s>]/.test(text) ? P.ttml(text) : []; },
    stamp(sec, sep) {
      const ms = Math.round(sec * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
      const p = (n, w = 2) => String(n).padStart(w, "0");
      return `${p(h)}:${p(m)}:${p(s)}${sep}${p(ms % 1000, 3)}`;
    },
    toSrt(cues) { return cues.map((c, i) => `${i + 1}\n${P.stamp(c.start, ",")} --> ${P.stamp(c.end, ",")}\n${c.text}\n`).join("\n"); },
    toVtt(cues) { return "WEBVTT\n\n" + cues.map(c => `${P.stamp(c.start, ".")} --> ${P.stamp(c.end, ".")}\n${c.text}\n`).join("\n"); }
  };

  // ---- choosing tracks: Japanese (plain before CC, never forced-only) and English
  const PROFILE_ORDER = ["webvtt-lssdh-ios8", "imsc1.1", "dfxp-ls-sdh", "simplesdh", "nflx-cmisc"];
  const pick = (tracks, lang, preferCC) => {
    const c = tracks.filter(t => !t.forced && (t.lang === lang || t.lang.startsWith(lang + "-")));
    c.sort((a, b) => (a.cc === preferCC ? 0 : 1) - (b.cc === preferCC ? 0 : 1));
    return c[0] || null;
  };
  const bestUrl = t => { for (const p of PROFILE_ORDER) if (t.urls[p]) return t.urls[p]; return Object.values(t.urls)[0]; };

  let reqN = 0;
  const waiting = new Map();
  const fetchPage = url => new Promise(res => { const req = ++reqN; waiting.set(req, res); window.postMessage({ [TAG]: "fetch", url, req }, location.origin); });

  const NF = window.JSR_NF = {
    movieId: "", tracks: [], chosen: { ja: null, en: null }, cues: { ja: [], en: [] },
    settings: { jaCC: false },                  // false: plain Japanese subtitles first (no sound notes); true: CC first
    at(t, lang = "ja") {                        // the line showing at time t (binary search), or null
      const a = NF.cues[lang]; let lo = 0, hi = a.length - 1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].end <= t) lo = m + 1; else if (a[m].start > t) hi = m - 1; else return a[m]; }
      return null;
    },
    indexAt(t, lang = "ja") { const a = NF.cues[lang]; let i = a.findIndex(c => c.end > t); return i < 0 ? a.length - 1 : i; },
    seek(sec) { window.postMessage({ [TAG]: "seek", ms: sec * 1000 }, location.origin); },
    toSrt(lang = "ja") { return P.toSrt(NF.cues[lang]); },
    toVtt(lang = "ja") { return P.toVtt(NF.cues[lang]); },
    video() { return document.querySelector("video"); },
    async load(tracks, movieId) {
      NF.movieId = movieId; NF.tracks = tracks;
      NF.chosen = { ja: pick(tracks, "ja", NF.settings.jaCC), en: pick(tracks, "en", false) };
      NF.cues = { ja: [], en: [] };
      for (const lang of ["ja", "en"]) {
        const t = NF.chosen[lang]; if (!t) continue;
        const r = await fetchPage(bestUrl(t));
        if (NF.movieId !== movieId) return;     // a newer title started while this one was loading
        NF.cues[lang] = r.ok ? P.parse(r.text) : [];
      }
      console.info(`[Japanese Study Reader] Netflix ${movieId}: Japanese ${NF.chosen.ja ? NF.cues.ja.length + " lines (" + NF.chosen.ja.label + ")" : "none"}, English ${NF.chosen.en ? NF.cues.en.length + " lines" : "none"}`);
      emit("tracks");
    }
  };
  let lastLine = null;
  const emit = what => window.dispatchEvent(new CustomEvent("jsr-nf", { detail: { what } }));

  window.addEventListener("message", ev => {
    if (ev.source !== window || !ev.data || typeof ev.data[TAG] !== "string") return;
    const d = ev.data;
    if (d[TAG] === "tracks") NF.load(d.tracks || [], d.movieId || "");
    else if (d[TAG] === "file") { const r = waiting.get(d.req); if (r) { waiting.delete(d.req); r(d); } }
  });

  // ---- follow the video: tell the display when the line changes (rAF while playing, so no lag)
  const tick = () => {
    const v = NF.video();
    if (v && NF.cues.ja.length) {
      const line = NF.at(v.currentTime, "ja");
      if (line !== lastLine) { lastLine = line; emit("line"); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();
