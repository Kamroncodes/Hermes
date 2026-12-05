// Loads the kuromoji dictionary once and tokenizes text for every tab.
let tok = null, loading = null;
function getTokenizer() {
  if (tok) return Promise.resolve(tok);
  if (!loading) {
    loading = new Promise((res, rej) => {
      // relative path on purpose: kuromoji's path.join mangles absolute moz-extension:// URLs
      kuromoji.builder({ dicPath: "dict/" }).build((err, t) => err ? (loading = null, rej(err)) : res(tok = t));
    });
  }
  return loading;
}
browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "openOptions") { browser.runtime.openOptionsPage(); return; }
  if (!msg || msg.type !== "tokenize") return;
  // each token also gets its JLPT level (l, 0 = none), found the same way the dictionary card finds it
  return Promise.all([getTokenizer(), getJM().catch(() => null)]).then(([t, j]) => ({
    ok: true,
    out: (Array.isArray(msg.texts) ? msg.texts.slice(0, 200) : []).map(x => t.tokenize(String(x).slice(0, 50000)).map(k => {
      const o = { s: k.surface_form, b: k.basic_form, r: k.reading, p: k.pos, d: k.pos_detail_1, e: k.pos_detail_2, c: k.conjugated_form };
      if (j && /[\u3040-\u30FF\u3400-\u9FFF]/.test(o.s)) { const key = o.b && o.b !== "*" ? o.b : o.s; o.l = levelOf(j, key, o.s === o.b ? o.r : ""); }
      return o;
    }))
  })).catch(e => ({ ok: false, error: String(e && e.message || e) }));
});

// ---- dictionary (JMdict, common words) ----
let jm = null, jmLoading = null;
function getJM() {
  if (jm) return Promise.resolve(jm);
  if (!jmLoading) jmLoading = fetch("jmdict.json").then(r => r.json()).then(async j => { j.base = j.e.map(e => e[4]); j.note = new Map(j.nt || []); await applyOverrides(j); return (jm = j); }).catch(e => { jmLoading = null; throw e; });
  return jmLoading;
}
// Your own JLPT levels (set in the study app, imported with the export file) replace the list's level for those words
async function applyOverrides(j) {
  let ov = [];
  try { const d = (await browser.storage.local.get("data")).data; if (d && Array.isArray(d.jlptOverrides)) ov = d.jlptOverrides; } catch (e) {}
  j.e.forEach((e, i) => { e[4] = j.base[i]; });
  for (const o of ov) {
    if (!o || typeof o.r !== "string" || !Number.isInteger(o.l) || o.l < 0 || o.l > 5) continue;
    const k = typeof o.k === "string" ? o.k : "", i = (j.i[k || o.r] || []).find(i => (j.e[i][0][0] || "") === k && j.e[i][1][0] === o.r);
    if (i !== undefined) j.e[i][4] = o.l;
  }
}
if (browser.storage && browser.storage.onChanged) browser.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch.data && jm) applyOverrides(jm); });
const hira = s => (s || "").replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
function findEntries(j, key, rd) {
  let ids = (j.i[key] || []).slice();
  if (!ids.length && /[\u30A1-\u30F6]/.test(key)) ids = (j.i[hira(key)] || []).slice();
  let list = ids.map(id => j.e[id]);
  if (rd) { const r = hira(rd); const f = list.filter(e => e[1].some(x => hira(x) === r)); if (f.length) list = f; }
  // best first: the word is the entry's main spelling (or main reading for kana), then a common word, then an easier JLPT level
  const k = hira(key), main = e => (e[0][0] === key || (!/[\u3400-\u9FFF]/.test(key) && hira(e[1][0]) === k)) ? 1 : 0;
  return list.map((e, n) => [e, n]).sort((x, y) => main(y[0]) - main(x[0]) || y[0][3] - x[0][3] || (y[0][4] || 0) - (x[0][4] || 0) || x[1] - y[1]).map(x => x[0]);
}
const levelOf = (j, key, rd) => { const e = findEntries(j, key, rd)[0]; return e ? e[4] || 0 : 0; };
// Subtitle words (already split into words by Language Reactor): JLPT level, a short English gloss, and whether it is grammar (particle, auxiliary…)
const FUNC_POS = new Set(["prt", "aux", "aux-v", "aux-adj", "cop", "conj", "suf", "pref", "n-suf", "ctr", "num", "pn", "int"]);
const isFuncEntry = e => !!(e && e[2][0] && e[2][0][0].some(t => FUNC_POS.has(t)));
function shortGloss(e) {
  const s = e && e[2][0] ? String(e[2][0][1]) : ""; let g = s.split(";")[0].replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  return g.length > 24 ? g.slice(0, 23).trim() + "…" : g;
}
function wordInfo(j, key, rd) {
  const list = findEntries(j, key, rd), e = list[0];
  const kana = /^[\u3040-\u309F]+$/.test(key);
  const func = kana ? list.some(isFuncEntry) : isFuncEntry(e);
  return { l: e ? e[4] || 0 : 0, g: e ? shortGloss(e) : "", f: func || /^[0-9０-９〇一二三四五六七八九十百千万]+$/.test(key) };
}
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "info") return;
  return getJM().then(j => ({ ok: true, out: (msg.items || []).slice(0, 200).map(x => wordInfo(j, String(x.key || "").slice(0, 100), String(x.rd || "").slice(0, 100))) }))
    .catch(e => ({ ok: false, error: String(e && e.message || e) }));
});
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "define") return;
  return getJM().then(j => {
    msg.key = String(msg.key || "").slice(0, 100); msg.rd = String(msg.rd || "").slice(0, 100);
    const list = findEntries(j, msg.key, msg.rd);
    return { ok: true, entries: list.slice(0, 3).map(e => ({
      k: e[0].slice(0, 3), r: e[1].slice(0, 3), l: e[4] || 0, d: e[5] || "",
      n: (j.note.get(j.e.indexOf(e)) || []).slice(0, 4).map(x => [String(x[0]), String(x[1])]),   // curated notes: other spellings, casual or polite forms
      s: e[2].slice(0, 4).map(s => ({ p: s[0].map(t => j.t[t] || t), g: s[1] }))
    })) };
  }).catch(e => ({ ok: false, error: String(e && e.message || e) }));
});

// ---- word audio (LanguagePod101 recordings; the page falls back to the computer's voice) ----
function toB64(buf) { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "audio") return;
  const url = "https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?kanji=" + encodeURIComponent(String(msg.kanji || "").slice(0, 100)) + "&kana=" + encodeURIComponent(String(msg.kana || "").slice(0, 100));
  return fetch(url).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); }).then(buf => {
    // the service answers with a fixed "no audio" clip (about 52 KB) when it has no recording
    if (buf.byteLength < 3000 || buf.byteLength === 52288) return { ok: false, reason: "none" };
    return { ok: true, b64: toB64(buf) };
  }).catch(e => ({ ok: false, reason: String(e && e.message || e) }));
});

// ---- "Break down in Hermes": copy the sentence, then open Hermes on its Breakdown page ----
const HERMES_URL = "https://claude.ai/artifact/CEpkqQfDXEJSsRCNnag7Az#breakdown";
async function jlsCopy(text) {
  text = String(text || "").slice(0, 300); if (!text) return false;
  try { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); if (ok) return true; } catch (e) {}
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { return false; }
}
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "copy") return;   // Chrome: the service worker asks this (offscreen) page to copy
  return jlsCopy(msg.text).then(ok => ({ ok }));
});
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "openHermes" || !browser.tabs) return;   // Firefox (Chrome's service worker answers this itself)
  return jlsCopy(msg.text).then(ok => browser.tabs.create({ url: HERMES_URL }).then(() => ({ ok })));
});
