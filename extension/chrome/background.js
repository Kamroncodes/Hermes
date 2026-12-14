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
  if (msg && msg.type === "openImport") { browser.tabs.create({ url: browser.runtime.getURL("options.html#import") }); return; }
  if (!msg || msg.type !== "tokenize") return;
  // each token also gets its JLPT level (l, 0 = none), found the same way the dictionary card finds it
  return Promise.all([getTokenizer(), getJM().catch(() => null)]).then(([t, j]) => ({
    ok: true,
    out: (Array.isArray(msg.texts) ? msg.texts.slice(0, 200) : []).map(x => t.tokenize(String(x).slice(0, 50000)).map(k => {
      const o = { s: k.surface_form, b: k.basic_form, r: k.reading, p: k.pos, d: k.pos_detail_1, e: k.pos_detail_2, c: k.conjugated_form };
      if (j && /[\u3040-\u30FF\u3400-\u9FFF]/.test(o.s)) { const key = o.b && o.b !== "*" ? o.b : o.s, e = findEntries(j, key, o.s === o.b ? o.r : "")[0] || (o.s !== key ? findEntries(j, o.s, "")[0] : undefined); o.l = e ? e[4] || 0 : 0; if (e) o.v = [...e[0], ...e[1]].filter(f => f !== key).slice(0, 8);
        if (o.p === "動詞") { const pt = potentialOf(j, key, o.s === o.b ? o.r : ""); if (pt && pt.use) { o.v = [...new Set([...(o.v || []), ...pt.e[0], ...pt.e[1]])].filter(f => f !== key).slice(0, 12); if (!e) o.l = pt.e[4] || 0; } }
        if (!e) { const cj = conjOf(j, key); if (cj) { o.v = [...cj.e[0], ...cj.e[1]].slice(0, 12); o.l = cj.e[4] || 0; } }
        if (o.p === "名詞" && !e) { const hn = honorificOf(j, key, o.r ? hira(o.r) : ""); if (hn) { o.v = [...hn.e[0], ...hn.e[1]].slice(0, 12); o.l = hn.e[4] || 0; } } }   // 買える: your 買う card's colour   // v: the word's other spellings (ホント → 本当)
      return o;
    }))
  })).catch(e => ({ ok: false, error: String(e && e.message || e) }));
});

// ---- dictionary (JMdict): jmdict.json holds the common words, jmdict-more-1..4.json and jmdict-rare-1..2.json the rest
// (in parts because addons.mozilla.org won't sign an add-on with a text file over 5 MB).
// The extra files' entries are numbered after jmdict.json's and carry no lookup table; it is built here from the spellings.
let jm = null, jmLoading = null;
const JM_EXTRA = ["jmdict-more-1.json", "jmdict-more-2.json", "jmdict-more-3.json", "jmdict-more-4.json", "jmdict-rare-1.json", "jmdict-rare-2.json"];
function getJM() {
  if (jm) return Promise.resolve(jm);
  if (!jmLoading) jmLoading = Promise.all(["jmdict.json", ...JM_EXTRA].map(f => fetch(f).then(r => r.json()))).then(async ([j, ...extra]) => {
    for (const x of extra) {
      if (x.from !== j.e.length) throw new Error("dictionary files out of step");
      Object.assign(j.t, x.t || {});
      for (const e of x.e) { const i = j.e.length; j.e.push(e); for (const f of new Set([...e[0], ...e[1]])) (Object.prototype.hasOwnProperty.call(j.i, f) ? j.i[f] : (j.i[f] = [])).push(i); }
    }
    j.base = j.e.map(e => e[4]); j.note = new Map(j.nt || []); await applyOverrides(j); return (jm = j);
  }).catch(e => { jmLoading = null; throw e; });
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
  if (!g) g = s.split(";")[0].replace(/[()]/g, "").trim();   // はあ is only "(sigh)": keep the words in the brackets
  return g.length > 24 ? g.slice(0, 23).trim() + "…" : g;
}
// a conjugated form with its own dictionary entry as a set expression (ください, いらっしゃい, なさい): not a noun that happens to share the spelling (して 仕手)
const PHRASE_POS = new Set(["exp", "int", "aux", "aux-v"]);
const exactPhrase = (j, sf) => findEntries(j, sf, "").filter(e => (e[0].includes(sf) || e[1].includes(sf)) && e[2][0] && e[2][0][0].some(t => PHRASE_POS.has(t)));
// ---- Potential verbs: the word splitter reads 買える, 作れる, 泳げる (and the casual ら抜き 食べれる, 見れる, 来れる) as verbs of their own,
// and JMdict mostly lists them only under 買う, 作る, 泳ぐ. potentialOf finds that plain verb. When the form has an entry of its own,
// "use" says whether that entry is just "can …" (読める, 使える: use the plain verb) or a different word (売れる "to sell well": keep it).
const POT_U = { "え": "う", "け": "く", "げ": "ぐ", "せ": "す", "て": "つ", "ね": "ぬ", "べ": "ぶ", "め": "む", "れ": "る" };
const POT_GLOSS = /^(to be (able|possible) to\b|can\b|to be usable)/;
const E_ROW = { "う": "え", "く": "け", "ぐ": "げ", "す": "せ", "つ": "て", "ぬ": "ね", "ぶ": "べ", "む": "め", "る": "れ" };
function potentialOf(j, key, rd) {
  const m = key.match(/^(.*?)([えけげせてねべめれ])る$/); if (!m || !m[1]) return null;
  const r = rd ? hira(rd) : "", own = findEntries(j, key, rd).filter(x => (x[0].includes(key) || x[1].includes(key)) && (!r || x[1].some(y => hira(y) === r)));   // 入れる read はいれる has no entry of its own
  if (/^[ぁ-ゖ]+$/.test(key) && own.length) return null;   // a kana word with its own entry (かえる: 帰る, 変える…) is too ambiguous
  const tries = [[m[1] + POT_U[m[2]], /^v5/]];
  if (m[2] === "れ") tries.push([m[1] + "る", /^(v1|vk)$/]);   // ら抜き: 食べれる → 食べる, 見れる → 見る, 来れる → 来る
  for (const [plain, pos] of tries) {
    const e = findEntries(j, plain, "").find(e => (e[0].includes(plain) || e[1].includes(plain)) && e[2].some(s => s[0].some(t => pos.test(t))));
    if (!e) continue;
    // the form's own reading, from the plain verb's: かう → かえる, たべる → たべれる, くる → これる
    const pr = hira(e[1][0]), potRd = plain === "来る" ? "これる" : pos.source.includes("v1") ? pr.slice(0, -1) + "れる" : pr.slice(0, -1) + E_ROW[pr.slice(-1)] + "る";
    if (r && r !== potRd) continue;   // 入れる read いれる is not はいれる (can enter)
    return { plain, e, use: !own.length || POT_GLOSS.test(String(own[0][2][0][1])), own, rd: potRd, casual: pos.source.includes("v1") };
  }
  return null;
}
// ---- Polite お- forms: the splitter sometimes keeps お + a verb stem as one word (お待ち, おかけ, お受け取り, お送り) that JMdict does not list.
// honorificOf finds the plain verb (待つ, かける, 受け取る, 送る) the way potentialOf does; only when the form has no entry of its own.
const I_ROW = { "い": "う", "き": "く", "ぎ": "ぐ", "し": "す", "ち": "つ", "に": "ぬ", "び": "ぶ", "み": "む", "り": "る" }, I_ROW_R = { "う": "い", "く": "き", "ぐ": "ぎ", "す": "し", "つ": "ち", "ぬ": "に", "ぶ": "び", "む": "み", "る": "り" };
function honorificOf(j, key, rd) {
  const m = key.match(/^[おご](.{1,10})$/); if (!m || findEntries(j, key, rd).length) return null;
  const rest = m[1], last = rest.slice(-1), tries = []; let nounRes = null;
  if (!/^[ぁ-ゖ]$/.test(rest) && key[0] === "お" || key[0] === "ご") {   // お隣, ご近所: the polite prefix with a noun that has its own entry
    const ne = findEntries(j, rest, "").find(e => (e[0].includes(rest) || e[1].includes(rest)) && e[2].some(x => x[0].some(t => /^n($|-)|^n$|^adj-na$/.test(t))));
    if (ne && (!rd || hira(rd).slice(1) === hira(ne[1][0]) || ne[1].some(r => hira(r) === hira(rd).slice(1)))) nounRes = { plain: rest, e: ne, rd: key[0] + ne[1][0], noun: true, pre: key[0] };
  }
  if (key[0] === "ご") return nounRes;   // the verb stem comes first (お待ち is 待つ, not the noun 待ち)
  if (I_ROW[last]) tries.push([rest.slice(0, -1) + I_ROW[last], /^v5/]);   // 待ち → 待つ, 送り → 送る
  tries.push([rest + "る", /^v1$/]);   // かけ → かける, 受け → 受ける
  for (const [plain, pos] of tries) {
    const e = findEntries(j, plain, "").find(e => (e[0].includes(plain) || e[1].includes(plain)) && e[2].some(s => s[0].some(t => pos.test(t))));
    if (!e) continue;
    const pr = hira(e[1][0]), v1 = pos.source === "^v1$", stem = v1 ? pr.slice(0, -1) : pr.slice(0, -1) + (I_ROW_R[pr.slice(-1)] || "");
    if (rd && hira(rd) !== "お" + stem) continue;
    return { plain, e, rd: "お" + stem };
  }
  return nounRes;
}
// ---- Sound words in subtitles: ヤバッ (clipped ヤバい), ビシッ (ビシッと), ウワァ (うわあ), and laughter or groans (ハハハハ, ウウッ) that have no meaning to look up.
// soundOf returns the dictionary entry the clipped form comes from, or {snd: true} for laughter; only when the form has no entry of its own.
const SMALL = { "ァ": "ア", "ィ": "イ", "ゥ": "ウ", "ェ": "エ", "ォ": "オ", "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お" };
const LAUGH = /^([ハヒフヘホウアオエはひふへほううあおえ])\1+[ッっー]?$|^[ハヒフヘホはひふへほ]{2,}[ッっー]?$/;
function soundOf(j, key, rd) {
  if (!/^[\u3040-\u30FF]{2,8}$/.test(key) || findEntries(j, key, rd || "").length) return null;   // with the page's reading: ハァ read ハァ finds no entry, はあ does
  if (LAUGH.test(key)) return { snd: true };
  const base = key.replace(/[ッっー〜]+$/, ""), norm = k => k.replace(/[ァィゥェォぁぃぅぇぉ]$/, c => SMALL[c]);
  const tries = [[norm(key), null], ...(/[ァィゥェォぁぃぅぇぉ]$/.test(base) ? [[norm(base), null]] : []), [norm(base) + "い", /^adj-i$/], [key + "と", null], [norm(base) + "っと", null]];
  for (const [c, pos] of tries) {
    if (!c || c === key && !/[ァィゥェォぁぃぅぇぉ]$/.test(key)) continue;
    const e = findEntries(j, c, "").find(e => (e[0].includes(c) || e[1].includes(c) || e[1].some(r => hira(r) === hira(c))) && (!pos || e[2].some(x => x[0].some(t => pos.test(t)))));
    if (e) return { plain: c, e };
  }
  return null;
}
// ---- Katakana compounds (ヴィランポイント, ヒーローアカデミア): no entry as a whole, but every part is a word. soundOf-style lookup, parts ≥ 2 characters.
function compoundOf(j, key) {
  if (!/^[\u30A1-\u30FAー]{4,24}$/.test(key) || findEntries(j, key, "").length) return null;
  const memo = new Map();
  const part = w => { if (!memo.has(w)) { const e = /^ー/.test(w) ? null : findEntries(j, w, "").find(e => e[0].includes(w) || e[1].some(r => hira(r) === hira(w))); memo.set(w, e || null); } return memo.get(w); };
  const best = (i) => {   // fewest parts, then the longest first part
    if (i === key.length) return [];
    let out = null;
    for (let n = key.length - i; n >= 2; n--) { const w = key.slice(i, i + n), e = part(w); if (!e) continue; const r = best(i + n); if (r && (!out || r.length + 1 < out.length)) out = [[w, e], ...r]; }
    return out;
  };
  const r = best(0); return r && r.length >= 2 && r.length <= 4 ? r : null;
}
const isNameTokens = tk => tk.length > 0 && tk.every(t => t.pos === "名詞" && t.pos_detail_1 === "固有名詞");
// ---- Words the splitter glues together or cuts: 本当は and ここだ (a word + は / だ), 家の子 (家 + の + 子), 暴れ (the stem of 暴れる), and leftover pieces (ゃいけないしさ, ぷ).
const TAILS = ["です", "は", "も", "が", "だ", "を", "に", "で", "と", "へ"];
const hasWord = (j, w) => findEntries(j, w, "").find(e => e[0].includes(w) || e[1].includes(w));
function gluedOf(j, key) {
  if (key.length < 3 || findEntries(j, key, "").length) return null;
  for (const t of TAILS) if (key.endsWith(t) && key.length - t.length >= 2) { const b = key.slice(0, -t.length), e = hasWord(j, b); if (e) return { parts: [b, t], es: [e] }; }
  const m = key.match(/^(.+)の(.+)$/); if (m) { const a = hasWord(j, m[1]), b = hasWord(j, m[2]); if (a && b) return { parts: [m[1], "の", m[2]], es: [a, b] }; }
  return null;
}
function stemOf(j, key, rd) {   // 暴れ → 暴れる, 話し → 話す: the verb whose stem this is, when the word has no entry of its own
  if (key.length < 2 || !/[\u3040-\u9FFF]$/.test(key) || findEntries(j, key, rd).length) return null;
  const last = key.slice(-1), tries = [];
  if (I_ROW[last]) tries.push([key.slice(0, -1) + I_ROW[last], /^v5/]);
  tries.push([key + "る", /^v1$/]);
  for (const [plain, pos] of tries) {
    const e = findEntries(j, plain, "").find(e => (e[0].includes(plain) || e[1].includes(plain)) && e[2].some(x => x[0].some(t => pos.test(t))));
    if (!e) continue;
    const pr = hira(e[1][0]), v1 = pos.source === "^v1$", stem = v1 ? pr.slice(0, -1) : pr.slice(0, -1) + (I_ROW_R[pr.slice(-1)] || "");
    if (rd && hira(rd) !== stem) continue;
    return { plain, e, rd: stem };
  }
  return null;
}
const fragStart = k => /^[ゃゅょっぁぃぅぇぉャュョッァィゥェォ]/.test(k);   // a word cannot begin with a small kana: the splitter cut it
const fragShort = k => /^[\u3040-\u30FFー]{1,2}$/.test(k);
// ---- Verb forms the splitter reads wrongly: commands (出ろ, 食べろ, 行け), and passive / causative / causative-passive (買われる, 買わせる, 買わされて, 食べさせられる).
// conjOf finds the plain verb; only when the form has no entry of its own.
const A_ROW = { "わ": "う", "か": "く", "が": "ぐ", "さ": "す", "た": "つ", "な": "ぬ", "ば": "ぶ", "ま": "む", "ら": "る" };
const E_CMD = { "え": "う", "け": "く", "げ": "ぐ", "せ": "す", "て": "つ", "ね": "ぬ", "べ": "ぶ", "め": "む", "れ": "る" };
const FORM_TEXT = { cmd: "Command form", pass: "Passive form", caus: "Causative form", cp: "Causative-passive form" };
function conjOf(j, key) {
  if (key.length < 2 || (/^[\u3040-\u309F]+$/.test(key) && key.length < 3) || findEntries(j, key, "").length) return null;
  const verb = (plain, pos) => findEntries(j, plain, "").find(e => (e[0].includes(plain) || e[1].includes(plain)) && e[2].some(x => x[0].some(t => pos.test(t))));
  let base = key.replace(/(なかった|ません|ない|ます|ず|て|た|で|だ)$/, "");   // 買わされて → 買わされ
  const cands = new Set([key, base]); if (/[れせ]$/.test(base)) cands.add(base + "る"); if (/さ$/.test(base)) cands.add(base + "れる").add(base + "す");
  for (const c of cands) {
    let m;
    for (const suf of ["させられる", "させる", "られる"]) { if (c.length > suf.length && c.endsWith(suf)) { const pl = c.slice(0, -suf.length) + "る", e = verb(pl, /^v1$/); if (e) return { plain: pl, e, kind: suf === "させられる" ? "cp" : suf === "させる" ? "caus" : "pass" }; } }
    for (let i = c.length - 2; i >= 1; i--) {   // every split: 買わされる is 買わ+される (買わす?) and 買+わ+される (買う): the one with a verb wins
      const ch = c[i], tail = c.slice(i + 1); if (!A_ROW[ch] || !/^(せられる|される|せる|れる|す)$/.test(tail)) continue;
      const pl = c.slice(0, i) + A_ROW[ch], e = verb(pl, /^v5/); if (e) return { plain: pl, e, kind: /^(せられる|される)$/.test(tail) ? "cp" : /^(せる|す)$/.test(tail) ? "caus" : "pass" };
    }
  }
  let m;
  if (key === base && (m = key.match(/^(.+)ろ$/))) { const e = verb(m[1] + "る", /^v1$/); if (e) return { plain: m[1] + "る", e, kind: "cmd" }; }   // 出ろ → 出る
  if (key === base && (m = key.match(/^(.+)([えけげせてねべめれ])$/)) && E_CMD[m[2]]) { const pl = m[1] + E_CMD[m[2]], e = verb(pl, /^v5/); if (e) return { plain: pl, e, kind: "cmd" }; }   // 行け → 行く
  return null;
}
// ---- Names (JMnedict): surnames, given names, places, companies. jmnames-1.json and -2.json hold one line per written form ("九条\tps"); looked up only for words with no normal entry.
let NAMES = null, namesLoading = null;
function getNames() {
  if (NAMES !== null) return Promise.resolve(NAMES);
  if (!namesLoading) namesLoading = Promise.all(["jmnames-1.json", "jmnames-2.json"].map(f => fetch(f).then(r => r.json()))).then(ds => (NAMES = ds.map(d => String(d.t || "")).join(""))).catch(() => { namesLoading = null; NAMES = ""; return ""; });
  return namesLoading;
}
const NAME_WORDS = [["p", "place name"], ["s", "surname"], ["g", "given name"], ["f", "person's name"], ["o", "organisation or product name"], ["c", "character name"]];
function nameLabel(key) {
  if (!NAMES || key.length > 8 || !/[\u3400-\u9FFF々〆ヶ]/.test(key)) return "";
  const i = NAMES.indexOf("\n" + key + "\t"); if (i < 0) return "";
  const codes = NAMES.slice(i + key.length + 2, NAMES.indexOf("\n", i + 1)), w = NAME_WORDS.filter(([c]) => codes.includes(c)).map(x => x[1]).slice(0, 3);
  const t = w.length ? w.join(" or ") : "name"; return t[0].toUpperCase() + t.slice(1);
}
const canGloss = e => shortGloss(e).replace(/^to /, "can ");
function wordInfo(j, key, rd, sf) {
  let list = findEntries(j, key, rd);
  let x = 0; if (sf && sf !== key) { const ex = exactPhrase(j, sf); if (ex.length) { list = ex; x = 1; } }   // ください has its own entry: not くださる "to give"
  if (!list.length && sf && sf !== key) { const alt = findEntries(j, sf, ""); if (alt.length) { list = alt; x = 1; } }   // いち早い (the base form) is not listed, いち早く (as written) is
  const pt = !x && potentialOf(j, key, rd);
  if (pt && pt.use) return { l: pt.e[4] || 0, g: canGloss(pt.e), f: false, k: [...pt.e[0], ...pt.e[1], ...(list[0] ? [...list[0][0], ...list[0][1]] : [key])].slice(0, 12), x: 0, pot: pt.plain };   // 買える: your 買う card, "can buy"
  const hn = !x && !list.length && honorificOf(j, key, rd);
  if (hn) return { l: hn.e[4] || 0, g: shortGloss(hn.e), f: false, k: [...hn.e[0], ...hn.e[1]].slice(0, 12), x: 0, hon: hn.plain };   // お待ち: your 待つ card
  const sn = !x && !list.length && !hn && soundOf(j, key, rd);
  if (sn && sn.snd) return { l: 0, g: "", f: true, k: [], x: 0 };   // ハハハハ: laughter, not an unknown word
  if (sn) return { l: sn.e[4] || 0, g: shortGloss(sn.e), f: false, k: [...sn.e[0], ...sn.e[1]].slice(0, 12), x: 0 };   // ヤバッ: ヤバい
  const nl = !x && !list.length && !hn && !sn && nameLabel(key);
  if (nl) return { l: 0, g: "", f: true, k: [], x: 0, name: 1, nm: nl };   // 九条: Surname or place name
  const gl = !x && !list.length && !hn && !sn && gluedOf(j, key);
  if (gl) return { l: gl.es[0][4] || 0, g: gl.es.map(shortGloss).join(" + "), f: false, k: [], x: 0, cmp: gl.parts.join(" + ") };   // 本当は: 本当 + は
  const cj = !x && !list.length && !hn && !sn && conjOf(j, key);
  if (cj) return { l: cj.e[4] || 0, g: shortGloss(cj.e), f: false, k: [...cj.e[0], ...cj.e[1]].slice(0, 12), x: 0, form: cj.plain };   // 買わされて: your 買う card
  const st = !x && !list.length && !hn && !sn && stemOf(j, key, rd);
  if (st) return { l: st.e[4] || 0, g: shortGloss(st.e), f: false, k: [...st.e[0], ...st.e[1]].slice(0, 12), x: 0, stem: st.plain };   // 暴れ: the stem of 暴れる
  if (!x && !list.length && fragStart(key)) return { l: 0, g: "", f: true, k: [], x: 0, frag: 1 };   // ゃいけないしさ: a piece the splitter cut off
  const cp = !x && !list.length && !hn && !sn && compoundOf(j, key);
  if (cp) return { l: 0, g: cp.map(([, e]) => shortGloss(e)).join(" + "), f: false, k: [], x: 0, cmp: cp.map(c => c[0]).join(" + ") };   // ヴィランポイント: villain + point
  const e = list[0];
  const kana = /^[\u3040-\u309F]+$/.test(key);
  const func = kana ? list.some(isFuncEntry) : isFuncEntry(e);
  return { l: e ? e[4] || 0 : 0, g: e ? shortGloss(e) : "", f: func || /^[0-9０-９〇一二三四五六七八九十百千万]+$/.test(key), k: e ? [...e[0], ...e[1]].slice(0, 10) : [], x };   // k: every spelling, so ホント finds a 本当 card
}
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "info") return;
  return getJM().then(async j => {
    await getNames();
    const out = (msg.items || []).slice(0, 200).map(x => wordInfo(j, String(x.key || "").slice(0, 100), String(x.rd || "").slice(0, 100), String(x.sf || "").slice(0, 100)));
    // a word with no entry that the splitter reads as a name or place (桑野, 箱根): not an unknown word
    const todo = out.map((o, i) => (!o.g && !o.f && !o.k.length) ? i : -1).filter(i => i >= 0);
    if (todo.length) { try { const tk = await getTokenizer(); for (const i of todo) { const k = String((msg.items[i] || {}).key || "").slice(0, 100); if (/[\u3040-\u30FF\u3400-\u9FFF]/.test(k) && isNameTokens(tk.tokenize(k))) { out[i].f = true; out[i].name = 1; } else if (fragShort(k)) { out[i].f = true; out[i].frag = 1; } } } catch (e) {} }
    return { ok: true, out };
  })
    .catch(e => ({ ok: false, error: String(e && e.message || e) }));
});
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "define") return;
  return getJM().then(async j => {
    await getNames();
    msg.key = String(msg.key || "").slice(0, 100); msg.rd = String(msg.rd || "").slice(0, 100);
    let list = findEntries(j, msg.key, msg.rd), from = "";
    { const sf0 = String(msg.sf || "").slice(0, 100); if (!list.length && sf0 && sf0 !== msg.key) { const alt = findEntries(j, sf0, ""); if (alt.length) list = alt; } }
    // the form on the page has its own entry (ください, いらっしゃい): show that first, with the dictionary form it comes from
    const sf = String(msg.sf || "").slice(0, 100);
    if (sf && sf !== msg.key) { const ex = exactPhrase(j, sf); if (ex.length) { list = [...ex, ...list.filter(e => !ex.includes(e))]; from = msg.key; } }
    // 買える: the 買う entry, labelled as its potential form; 売れる ("to sell well") keeps its own entry, with a note that it can also mean "can sell"
    let pot = null; const pt = !from && potentialOf(j, msg.key, msg.rd);
    if (pt) { pot = { plain: pt.plain, can: canGloss(pt.e), rd: pt.rd, casual: pt.casual, also: !pt.use }; if (pt.use) list = [pt.e, ...list.filter(e => e !== pt.e && !pt.own.includes(e))]; }
    let hon = null; const hn = !from && !pot && !list.length && honorificOf(j, msg.key, msg.rd);
    if (hn) { hon = { plain: hn.plain, rd: hn.rd, gloss: shortGloss(hn.e) }; if (hn.noun) hon.text = "Polite " + hn.pre + " + " + hn.plain + ": " + hon.gloss; list = [hn.e]; }
    let snd = false; const sn = !from && !pot && !hon && !list.length && soundOf(j, msg.key, msg.rd);
    if (sn && sn.snd) snd = true; else if (sn) { hon = { sound: true, plain: sn.plain, rd: "", gloss: shortGloss(sn.e) }; list = [sn.e]; }
    const cp = !from && !pot && !hon && !snd && !list.length && compoundOf(j, msg.key);
    if (cp) { hon = { plain: "", rd: hira(cp.map(c => c[1][1][0]).join("")), gloss: "", text: "Compound of " + cp.map(c => c[0]).join(" + ") }; list = cp.map(c => c[1]); }
    const nameLbl = !from && !pot && !hon && !snd && !list.length && !cp && nameLabel(msg.key);
    const gl = !from && !pot && !hon && !snd && !list.length && !nameLbl && gluedOf(j, msg.key);
    if (gl) { hon = { plain: "", rd: "", gloss: "", text: "Made of " + gl.parts.join(" + ") }; list = gl.es; }
    const cj = !from && !pot && !hon && !snd && !list.length && !nameLbl && conjOf(j, msg.key);
    if (cj) { hon = { plain: cj.plain, rd: "", gloss: shortGloss(cj.e), text: FORM_TEXT[cj.kind] + " of " + cj.plain + ": " + shortGloss(cj.e) }; list = [cj.e]; }
    const st = !from && !pot && !hon && !snd && !list.length && !nameLbl && stemOf(j, msg.key, msg.rd);
    if (st) { hon = { plain: st.plain, rd: st.rd, gloss: shortGloss(st.e), text: "Stem of " + st.plain + ": " + shortGloss(st.e) }; list = [st.e]; }
    let frag = false; if (!list.length && !snd && (fragStart(msg.key))) frag = true;
    let name = false; if (!list.length && !snd && /[\u3040-\u30FF\u3400-\u9FFF]/.test(msg.key)) { try { const tk = (await getTokenizer()).tokenize(msg.key); name = isNameTokens(tk); } catch (e) {} }
    if (!list.length && !snd && !name && fragShort(msg.key)) frag = true;
    return { ok: true, from, pot, hon, snd, name: nameLbl || name, frag, entries: list.slice(0, 3).map(e => ({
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

// The toolbar button opens and closes the reader's dock on the page (e.03.000: no separate toolbar popup).
// Pages the reader can't run on (browser pages, add-on store) open the options instead.
// Chrome runs this file in its offscreen page, which has no toolbar button: sw.js does it there.
if (browser.browserAction) browser.browserAction.onClicked.addListener((tab) => {
  if (!tab || tab.id < 0) { browser.runtime.openOptionsPage(); return; }
  browser.tabs.sendMessage(tab.id, { type: "toggleDock" }, { frameId: 0 }).catch(() => browser.runtime.openOptionsPage());
});
