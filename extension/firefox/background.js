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
    out: (Array.isArray(msg.texts) ? msg.texts.slice(0, 200) : []).map(x => repairUnknown(t, j, t.tokenize(String(x).slice(0, 50000))).map(k => {
      const o = { s: k.surface_form, b: k.basic_form, r: k.reading, p: k.pos, d: k.pos_detail_1, e: k.pos_detail_2, c: k.conjugated_form };
      if (o.p === "名詞" && (o.d === "一般" || o.d === "非自立" || o.d === "副詞可能" || o.d === "接尾") && LONE_RD[o.s + o.r]) o.r = LONE_RD[o.s + o.r];
      if (j && o.p === "名詞" && /^[\u3400-\u9FFF]ろ$/.test(o.s)) { const vb = o.s.slice(0, -1) + "る", ve = findEntries(j, vb, "")[0]; if (ve && ve[2][0] && ve[2][0][0].some(x => (j.t[x] || x) === "Ichidan verb")) { o.p = "動詞"; o.d = "自立"; o.e = "*"; o.b = vb; o.c = "命令ろ"; o.r = hira(ve[1][0]).slice(0, -1).replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)) + "ロ"; } }   // 出ろ: kuromoji takes it for a noun (シュツロ)
      if (j && /[ヅヂ]/.test(o.r || "") && !/[づぢ]/.test(o.s)) { const alt = o.r.replace(/ヅ/g, "ズ").replace(/ヂ/g, "ジ"), key = o.b && o.b !== "*" ? o.b : o.s, es = findEntries(j, key, ""); if (es.length && !es.some(e => e[1].some(x => hira(x).startsWith(hira(o.r)))) && es.some(e => e[1].some(x => hira(x).startsWith(hira(alt))))) o.r = alt; }   // 預け: kuromoji reads アヅケ, the word is あずける
      if ((o.s === "日本" && o.r === "ニッポン") || (o.s === "日本人" && o.r === "ニッポンジン")) o.r = o.r.replace("ニッポン", "ニホン");   // kuromoji reads the name 日本 にっぽん; in running text it is にほん
      if (j && /[\u3040-\u30FF\u3400-\u9FFF]/.test(o.s)) { const key = o.b && o.b !== "*" ? o.b : o.s, e = findEntries(j, key, o.s === o.b ? o.r : "")[0] || (o.s !== key ? findEntries(j, o.s, "")[0] : undefined); o.l = e ? e[4] || 0 : 0; if (e) o.v = [...e[0], ...e[1]].filter(f => f !== key).slice(0, 8);
        if (o.p === "動詞") { const pt = potentialOf(j, key, o.s === o.b ? o.r : ""); if (pt && pt.use) { o.v = [...new Set([...(o.v || []), ...pt.e[0], ...pt.e[1]])].filter(f => f !== key).slice(0, 12); if (!e) o.l = pt.e[4] || 0; } }
        if (!e) { const cj = conjOf(j, key); if (cj) { o.v = [...cj.e[0], ...cj.e[1]].slice(0, 12); o.l = cj.e[4] || 0; } }
        if (o.p === "名詞" && !e) { const hn = honorificOf(j, key, o.r ? hira(o.r) : ""); if (hn) { o.v = [...hn.e[0], ...hn.e[1]].slice(0, 12); o.l = hn.e[4] || 0; } } }   // 買える: your 買う card's colour   // v: the word's other spellings (ホント → 本当)
      return o;
    })).map(toks => (j ? markCompounds(fixHomo(fixSounds(fixNames(fixIku(toks)), j), j), j) : toks))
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
    for (const [n, x] of extra.entries()) {
      if (x.from !== j.e.length) throw new Error("dictionary files out of step");
      if (j.rareFrom === undefined && /rare/.test(JM_EXTRA[n])) j.rareFrom = j.e.length;   // entries from here on are rare words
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
// A one-kanji noun standing alone that kuromoji reads the rare way (他 as た, 土 as ど, 後 as のち): the everyday reading
const LONE_RD = { 他タ: "ホカ", 土ド: "ツチ", 後ノチ: "アト", 後ゴ: "アト", 島トウ: "シマ", 門カド: "モン", 人ニン: "ヒト", 事ゴト: "コト", 犬ケン: "イヌ", 毛モウ: "ケ", 右腕ウワン: "ミギウデ", 左腕サワン: "ヒダリウデ" };
const hira = s => (s || "").replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
// A verb written in kana that several common verbs share: the one meant far more often (いる is 居る, not 要る; とる is 取る, not 撮る)
const KANA_PREF = { いる: "居る", とる: "取る", おく: "置く", うる: "売る", つける: "付ける", しめる: "閉める", つく: "付く" };
function findEntries(j, key, rd) {
  let ids = (j.i[key] || []).slice();
  if (!ids.length && /[\u30A1-\u30F6]/.test(key)) ids = (j.i[hira(key)] || []).slice();
  let list = ids.map(id => j.e[id]);
  if (rd) { const r = hira(rd); const f = list.filter(e => e[1].some(x => hira(x) === r)); if (f.length) list = f;
    // a unit in letters after a number (76ｍ): kuromoji gives its reading (メートル); the letter's own entry is "M"
    else if (/^[a-zA-Zａ-ｚＡ-Ｚ]+$/.test(key)) { const u = [...new Set([...(j.i[rd] || []), ...(j.i[r] || [])])].map(id => j.e[id]).filter(e => e[1].some(x => hira(x) === r)); if (u.length) list = u; } }
  // best first: the word is the entry's main spelling (or main reading for kana), then a common word, then an easier JLPT level
  const k = hira(key), main = e => (e[0][0] === key || (!/[\u3400-\u9FFF]/.test(key) && hira(e[1][0]) === k)) ? 1 : 0;
  const pref = e => KANA_PREF[key] && e[0][0] === KANA_PREF[key] ? 1 : 0;
  const intf = e => INT_FIRST.has(key) && e[2].some(s => s[0].includes("int")) ? 1 : 0;
  return list.map((e, n) => [e, n]).sort((x, y) => intf(y[0]) - intf(x[0]) || main(y[0]) - main(x[0]) || pref(y[0]) - pref(x[0]) || y[0][3] - x[0][3] || (y[0][4] || 0) - (x[0][4] || 0) || x[1] - y[1]).map(x => x[0]);
}
// Words kuromoji cuts into pieces that the dictionary has whole: kanji compounds (お風呂, 二人, 消費税, 確かに) and kana words
// cut into single letters (に+ん+ぎょ = 人魚, ふ+ね = 船, す+な = 砂). The first token gets mg = { n: tokens, s: surface, k: spelling,
// r: reading, l: JLPT level } and core.js shows the tokens as one word. The tokens stay as they are, so grammar matching doesn't change.
const FULLW = s => s.replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
const KANA_RUN = /^[\u3041-\u309Fー]+$/;   // hiragana only: katakana runs are names and loanwords kuromoji already knows
const nounish = t => (t.p === "名詞" && t.d !== "非自立") || t.p === "接頭詞" || (t.p === "助詞" && t.d === "副詞化");   // 確か+に: the に that makes an adverb
const isFunc = t => t.p === "助詞" || t.p === "助動詞";
// a letter kuromoji left over: one kana that is not a particle (ろ of うし+ろ, ぎょ, the ふ of ふ+ね before a sentence-end ね).
// A verb stem before its ending (し+て, い+まし, き+て) is a real verb, and ん before だ/です is the explaining ん, so neither counts.
function stray(t, next, prev) {
  if (t.p === "動詞" && t.d === "非自立" && t.s.length === 1 && !(prev && /^(て|で)$/.test(prev.s))) return true;   // み+み: a helper verb needs て before it, so this is 耳
  if (isFunc(t) || t.p === "接頭詞" || t.d === "接尾" || t.s.length > 2 || (t.s.length === 2 && !/^.[ゃゅょャュョ]$/.test(t.s))) return false;
  if (t.p === "動詞" || t.p === "形容詞") return !!next && next.d === "終助詞";
  if (t.s === "ん") return !!next && !isFunc(next) && next.s !== "ー";
  if (t.p === "名詞" && t.d === "非自立") return false;   // の, こ of そういうこと: real nouns kuromoji knows
  return true;
}
// Hiragana kuromoji doesn't know at all comes out as one long unknown chunk, often cut in a silly place
// (きょねんのけんか -> き + ょねんのけんか). Read it again: the longest common dictionary word in kana from its start
// (きょねん = 去年), then kuromoji again on the rest (の + けんか). A chunk that starts with a small kana takes the letter before it back.
const SMALL0 = /^[ぁぃぅぇぉゃゅょゎっ]/;
function repairUnknown(t, j, toks) {
  if (!j) return toks;
  const ok = id => j.rareFrom === undefined || id < j.rareFrom;
  const wordAt = s => { for (let n = Math.min(8, s.length); n >= 2; n--) { const w = s.slice(0, n); if ((j.i[w] || []).some(id => ok(id) && j.e[id][3] && j.e[id][1].includes(w))) return w; } return ""; };
  const mk = w => ({ surface_form: w, basic_form: w, reading: w.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)), pos: "名詞", pos_detail_1: "一般", pos_detail_2: "*", conjugated_form: "*", word_type: "KNOWN" });
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i];
    // 北海道新聞 is one name to kuromoji, but 北海道 and 新聞 both have cards: cut a kanji-only name that is not itself a word where both halves are
    if (k.pos === "名詞" && k.pos_detail_1 === "固有名詞" && /^[\u4E00-\u9FFF]{4,8}$/.test(k.surface_form)) {
      const kw = w => (j.i[w] || []).some(id => ok(id) && j.e[id][0].includes(w)), s0 = k.surface_form;
      let cut = 0;
      if (!kw(s0)) for (let n = s0.length - 2; n >= 2 && !cut; n--) if (kw(s0.slice(0, n)) && kw(s0.slice(n))) cut = n;
      if (cut) { out.push(...t.tokenize(s0.slice(0, cut)), ...t.tokenize(s0.slice(cut))); continue; }
    }
    if (k.word_type !== "UNKNOWN" || !/^[\u3041-\u309Fー]{2,}$/.test(k.surface_form)) { out.push(k); continue; }
    let s = k.surface_form, back = null;
    const prev = out[out.length - 1];
    if (SMALL0.test(s) && prev && /^[\u3041-\u309F]$/.test(prev.surface_form)) { back = out.pop(); s = back.surface_form + s; }
    const w = wordAt(s);
    if (!w) { if (back) out.push(back); out.push(k); continue; }
    out.push(mk(w));
    if (s.length > w.length) { const rest = t.tokenize(s.slice(w.length)); out.push(...rest); }
  }
  return out;
}
// Kana words with two common meanings: kuromoji always takes the first dictionary one (そば 蕎麦, たび 足袋). The reading (hr) keeps the card on the right word.
const FIX_JOIN = [["ゆふいん", "name"], ["さんふらわあ", "name"], ["保湿", "word"], ["あいよ", "word"], ["もしかしたら", "word"]];
function fixHomo(toks, j) {
  // Names and words kuromoji cuts wrongly in kana: ゆふいん (ゆ+ふい+ん), さんふらわあ (さん+ふら+わあ), 保湿 (保+湿る)
  for (let i = 0; i < toks.length; i++) for (const [w, kind] of FIX_JOIN) for (let n = 2; n <= 3 && i + n <= toks.length; n++) {
    if (toks.slice(i, i + n).map(x => x.s).join("") !== w) continue;
    const e = kind === "word" && j ? findEntries(j, w, "")[0] : null, t0 = toks[i];
    toks.splice(i, n, { ...t0, s: w, b: w, r: e ? (e[1][0] || "").replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)) : w.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)), p: "名詞", d: kind === "word" ? "一般" : "固有名詞", e: "*", c: "*", l: e ? e[4] || 0 : 0, v: e ? [...e[0], ...e[1]].filter(f => f !== w).slice(0, 8) : [] });
    break;
  }
  // ヨミコさーん: さ + ー + ん after a name is さん stretched (kuromoji reads さー as さあ)
  for (let i = 1; i + 2 < toks.length; i++) if (toks[i].s === "さ" && toks[i].d === "接尾" && toks[i + 1].s === "ー" && toks[i + 2].s === "ん" && toks[i - 1].d === "固有名詞") toks.splice(i, 3, { ...toks[i], s: "さーん", b: "さん", r: "サーン", p: "名詞", d: "接尾", l: 0, v: [], mg: undefined });
  // ほろ+よい is one word (ほろ酔い, and the drink): kuromoji reads it as 幌 + 良い
  for (let i = 0; i + 1 < toks.length; i++) if (toks[i].s === "ほろ" && toks[i + 1].s === "よい") { toks.splice(i, 2, { ...toks[i], s: "ほろよい", b: "ほろよい", r: "ホロヨイ", p: "名詞", d: "一般", e: "*", c: "*", hhomo: 1 }); }
  // 有名なものの　一つ: kuromoji reads なものの as the conjunction ものの ("although"); before a noun it is もの + の
  for (let i = 0; i + 1 < toks.length; i++) {
    const t = toks[i]; let q = i + 1; while (q < toks.length && toks[q].p === "記号" && toks[q].d === "空白") q++;
    if (t.s === "ものの" && t.p === "助詞" && t.d === "接続助詞" && i > 0 && /^(な|の|た|い)$/.test(toks[i - 1].s) && toks[q] && toks[q].p === "名詞" && toks[q].d !== "非自立") {
      const e = j ? findEntries(j, "もの", "モノ")[0] : null;
      toks.splice(i, 1, { ...t, s: "もの", b: "もの", r: "モノ", p: "名詞", d: "非自立", e: "一般", l: e ? e[4] || 0 : 0, v: [] }, { ...t, s: "の", b: "の", r: "ノ", p: "助詞", d: "連体化", e: "*", l: 0, v: [] });
    }
  }
  toks.forEach((t, i) => {
    let q = i - 1; while (q >= 0 && toks[q].p === "記号") q--; const pv = q >= 0 ? toks[q] : null;
    let key = "", hr = "";
    if (t.p === "名詞" && t.s === "そば" && pv && (pv.s === "の" || pv.s === "すぐ" || /^(この|その|あの)$/.test(pv.s))) { key = "側"; hr = "ソバ"; }   // すぐそば, 家のそば: beside, not buckwheat noodles
    else if (t.p === "名詞" && t.s === "たび" && t.d === "非自立" && pv && (pv.p === "動詞" || pv.p === "助動詞")) { key = "度"; hr = "タビ"; }   // 見るたび: every time, not tabi socks
    else if (t.s === "で" && t.p === "助詞" && t.d === "格助詞" && i > 1 && /^[)）]$/.test(toks[i - 1].s) && (() => { for (let q = i - 2; q >= Math.max(0, i - 6); q--) if (/^[(（]$/.test(toks[q].s)) return q > 0 && toks[q - 1].d === "形容動詞語幹"; return false; })()) { t.p = "助動詞"; t.d = "*"; t.b = "だ"; t.c = "連用形"; return; }   // 爽やか(fresh)で: the copula, the note in brackets does not change it
    else if (t.hhomo) { key = "ほろ酔い"; hr = "ホロヨイ"; }
    else if (t.p === "名詞" && t.s === "のぼり" && ((pv && pv.s === "という") || (toks[i + 1] && toks[i + 1].s === "が" && toks[i + 2] && /^(たつ|立つ)$/.test(toks[i + 2].b)))) { key = "幟"; hr = "ノボリ"; }   // 「古物市」というのぼり: a banner, not 上り (going up)
    else if (t.p === "名詞" && t.s === "もも") { key = "桃"; hr = "モモ"; }   // もも in kana is the peach far more often than the thigh
    else if (t.p === "形容詞" && t.s === "やさしい" && !toks.slice(Math.max(0, i - 3), i).some(x => /問題|日本語|説明|文|本|言葉|試験|テスト|質問|ルール|操作|もの/.test(x.s))) { key = "優しい"; hr = "ヤサシイ"; }   // 優しい香り; 易しい only beside things that are easy
    else if (t.p === "動詞" && t.b === "かく" && /^か/.test(t.s) && toks.slice(Math.max(0, i - 10), i).some(x => /写真|絵|イラスト|グラス|パステル|図|マンガ|漫画|デザイン/.test(x.s))) { key = "描く"; hr = "カク"; }   // 写真が かいてある: drawn, not written
    // a stammered start (こ… これ以上, ぼ ぼ…, お… 俺): the single kana before … is not a word, whatever kuromoji makes of it
    else if ((/^[\u3041-\u3096\u30A1-\u30F6]$/.test(t.s) || /^[\u3041-\u3096][ゃゅょ]$/.test(t.s)) && !isFunc(t) && (() => { const ns = toks.slice(i + 1).filter(x => !(x.p === "記号" && x.d === "空白")); if (!ns[0]) return false; if (ns[0].s === t.s && ns[1] && /^[…‥.・]+$/.test(ns[1].s)) return true; if (!/^[…‥.・]+$/.test(ns[0].s) && !/^[\s　]*$/.test(ns[0].s)) return false; const nx = ns.find((x, q) => q > 0 && !/^[…‥.・]+$/.test(x.s)); return !nx || nx.p === "記号" || hira(nx.s).startsWith(hira(t.s)) || hira(nx.r && nx.r !== "*" ? nx.r : nx.s).startsWith(hira(t.s)); })()) { t.p = "記号"; t.d = "一般"; t.l = 0; t.v = []; return; }
    // a lone clipped sound (うっ, ふっ, ひっ, はっ): a sound word like フッ, not 売る / 降る / 昼
    else if (/^[\u3041-\u3096\u30A1-\u30F6]{1,2}[っッ]$/.test(t.s) && !/^(もっ|いっ|あっ|さっ|やっ|とっ|ひっ越)$/.test("") && (!toks[i - 1] || toks[i - 1].p === "記号" || toks[i - 1].p === "感動詞") && (!toks[i + 1] || toks[i + 1].p === "記号" || (/^[\u3041-\u3096\u30A1-\u30F6]{1,2}[っッ]$/.test(toks[i + 1].s) && !(toks[i + 1].p === "動詞" && toks[i + 1].d === "非自立"))) && t.p !== "助詞" && t.p !== "助動詞") { t.p = "感動詞"; t.d = "*"; t.c = "*"; key = t.s; hr = hira(t.s).replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)); }
    else if (t.p === "形容詞" && t.s === "やすい" && pv && pv.p === "動詞" && pv.c === "連用形") { t.p = "助動詞"; t.l = 0; t.v = []; return; }   // 飲みやすい: the ending 〜やすい, not 安い
    else if (/^(こっち|そっち|あっち|どっち)$/.test(t.s) && t.p === "名詞") { key = { こっち: "此方", そっち: "其方", あっち: "彼方", どっち: "何方" }[t.s]; hr = { こっち: "コッチ", そっち: "ソッチ", あっち: "アッチ", どっち: "ドッチ" }[t.s]; }   // こっち is 此方, not 忽地
    else if (t.p === "動詞" && t.b === "つく" && toks[i - 1] && toks[i - 1].s === "が" && toks[i - 2] && /^(予想|見当|想像|区別|収拾|決着|気|目星|判断|整理|察し|折り合い|傷|火|味|色|名前|値段|疑問|予測|見分け)$/.test(toks[i - 2].s)) { key = "付く"; hr = "ツク"; }   // 予想がつかない: 付く, not 着く
    else if (t.p === "動詞" && t.b === "つく" && /^つ[いきくけこ]/.test(t.s) && (() => { const a = pv && pv.s === "を" ? toks[i - 2] : pv; return !!a && /^(ウソ|うそ|嘘)$/.test(a.s); })()) { key = "吐く"; hr = "ツク"; }   // ウソをついた: tell a lie (吐く), not 着く
    else if (t.p === "動詞" && t.b === "つく" && pv && pv.s === "が" && toks[i - 2] && toks[i - 2].s === "手当") { key = "付く"; hr = "ツク"; }   // 手当がつく: 付く, not 着く
    else if (t.p === "動詞" && t.b === "足る" && /^足り/.test(t.s)) { key = "足りる"; hr = "タリル"; }   // 足りてる: 足りる, not 足る
    else if (t.p === "動詞" && t.b === "熱る" && /^熱っ/.test(t.s)) { key = "熱い"; hr = "アツイ"; }   // 熱っ！: "hot!", not ほてる
    else if (t.p === "動詞" && t.s === "いい" && t.b === "いう" && toks[i + 1] && /^(じゃん|じゃ|でしょ|でしょう|です|だろ|だろう|よ|ね|の|ん|から|けど|か)$/.test(toks[i + 1].s)) { t.p = "形容詞"; t.b = "いい"; key = "いい"; hr = "イイ"; }   // いいじゃん: good, not 言う
    else if (t.s === "あんま" && t.p === "名詞") { key = "あまり"; hr = "アマリ"; }   // あんま使わない: あまり clipped, not あん摩
    else if (/^(ヤバ|やば)$/.test(t.s) && t.p === "名詞") { key = "やばい"; hr = "ヤバイ"; }   // ヤバ！: clipped やばい, not 矢場
    else if (t.b === "しれる" && t.p === "動詞" && pv && pv.s === "かも") { t.p = "助動詞"; t.l = 0; t.v = []; return; }   // かもしれない is one grammar point, not しれる 知れる
    else if (t.s === "わけ" && t.p === "動詞" && toks[i + 1] && /^(ない|ありません|ねえ|ねぇ)$/.test(toks[i + 1].s)) { t.p = "名詞"; t.d = "非自立"; t.b = "わけ"; t.l = 0; t.v = []; return; }   // わけない: わけ, not 分ける
    else if (t.s === "辺" && /^(この|その|あの|どの)$/.test((toks[i - 1] || {}).s || "") && !(toks[i + 1] && toks[i + 1].s === "り")) { key = "辺"; hr = "ヘン"; t.r = "ヘン"; }   // この辺 どんどん: へん
    else if (t.s === "日" && toks[i + 1] && toks[i + 1].s === "の" && toks[i + 2] && /^(光|当たり|出|入り|丸|陰|差し|影)/.test(toks[i + 2].s)) { key = "日"; hr = "ヒ"; t.r = "ヒ"; }   // 日の光: ひ, not にち
    else if (t.p === "動詞" && t.s === "やん" && toks[i + 1] && toks[i + 1].s === "の") { key = "やる"; hr = "ヤル"; }   // 俺がやんの: やる+の, not 止む
    else if (t.p === "動詞" && t.s === "いける" && !toks.some(x => /花|生け花|ブーケ|花瓶/.test(x.s))) { key = "行ける"; hr = "イケル"; }   // いけるで: can go / good enough, not 生ける (arrange flowers)
    else if (t.s === "ス" && toks[i - 1] && toks[i - 1].s === "ん") { t.p = "助動詞"; t.l = 0; t.v = []; return; }   // んスけど: the ending ッス, not 掏る
    else if (/^[ぁぃぅぇぉ]$/.test(t.s) && toks[i - 1] && toks[i - 1].p !== "記号") { t.p = "記号"; t.d = "一般"; t.l = 0; t.v = []; return; }   // 手ぇ, 気ぃ: the small kana stretches the word
    else if (t.s === "辺" && /^(この|その|あの|どの)$/.test((toks[i - 1] || {}).s || "") && toks[i + 1] && /^(ぐらい|り)$/.test(toks[i + 1].s)) { key = "辺"; hr = "ヘン"; t.r = "ヘン"; }   // この辺ぐらい: へん, not あたり
    else if (t.p === "動詞" && t.s === "開く" && t.b === "開く" && pv && pv.s === "が" && toks[i - 2] && /^(戸|ドア|扉|とびら|窓|蓋|ふた|口|店|幕|門|目|鍵|自動ドア|引き出し|ふすま|襖)$/.test(toks[i - 2].s)) { key = "開く"; hr = "アク"; t.r = "アク"; }   // 戸が開く: the door opens (あく), not ひらく
    else if (t.s === "さ" && t.p === "名詞" && t.d === "接尾" && pv && (pv.p === "形容詞" || pv.d === "形容動詞語幹")) { t.p = "助動詞"; t.l = 0; t.v = []; return; }   // 多さ: the noun ending 〜さ, not 差
    else if (t.s === "今" && t.p === "接頭詞" && toks[i + 1] && toks[i + 1].d === "数") { t.p = "名詞"; t.d = "副詞可能"; t.r = "イマ"; t.b = "今"; return; }   // 今230円: "now", not the prefix こん (今年度)
    // いや, いやあ as an answer ("no", "hey"): the word 否, not the adjective 嫌 (いやだ stays 嫌, the splitter tags that one differently)
    else if ((t.p === "感動詞" || t.p === "接続詞" || t.p === "フィラー") && /^いや[あー]*$/.test(t.s)) { key = "否"; hr = "イヤ"; }
    // 自信ありげ, 地味め: the endings 〜げ and 〜め, not 下 and 目
    else if (t.s === "げ" && t.p === "名詞" && pv && pv.p !== "記号") { t.p = "助動詞"; t.l = 0; t.v = []; return; }
    else if (t.s === "め" && t.p === "名詞" && pv && (pv.d === "形容動詞語幹" || pv.p === "形容詞") && (!toks[i + 1] || toks[i + 1].p === "記号" || /^(の|に|な|も|は|を|が)$/.test(toks[i + 1].s))) { t.p = "助動詞"; t.l = 0; t.v = []; return; }
    // さいは投げられた: 賽 (a die), not 歳
    else if (t.s === "さい" && t.p === "名詞" && toks[i + 1] && toks[i + 1].s === "は" && toks.slice(i + 2, i + 4).some(x => /^投げ/.test(x.s))) { key = "賽"; hr = "サイ"; }
    // 言われたからなんだ: the explaining んだ written なんだ, not 何
    else if (t.s === "なん" && t.p === "名詞" && pv && /^(から|ので|けど)$/.test(pv.s) && toks[i + 1] && /^(だ|です)/.test(toks[i + 1].s)) { t.p = "助動詞"; t.l = 0; t.v = []; return; }
    // ロスした分: する, not 下
    else if (t.s === "した" && t.p === "名詞" && pv && /^[ァ-ヺー]+$/.test(pv.s) && toks[i + 1] && toks[i + 1].p === "名詞") { t.p = "動詞"; t.d = "自立"; t.c = "連用タ接続"; t.b = "する"; key = "する"; hr = "シ"; }
    // 分けらんねえ: the contraction of られない, not 欄
    else if (t.s === "らん" && t.p === "名詞" && pv && pv.p === "動詞" && toks[i + 1] && /^(ねえ|ない|ねぇ)$/.test(toks[i + 1].s)) { t.p = "助動詞"; t.l = 0; t.v = []; return; }
    // 私のせいで: 所為 (the blame), not 姓 (surname)
    else if (t.s === "せい" && t.p === "名詞" && toks[i + 1] && /^(で|だ|か|に)$/.test(toks[i + 1].s)) { key = "所為"; hr = "セイ"; }
    // お勧め, お食べ: the polite prefix, not 尾 (tail)
    else if (t.s === "お" && t.p === "名詞" && toks[i + 1] && /^(名詞|動詞)$/.test(toks[i + 1].p) && toks[i + 1].d !== "非自立") { t.p = "接頭詞"; t.d = "名詞接続"; t.l = 0; t.v = []; return; }
    if (!key) return;
    t.b = key; t.hr = hr; const e = j ? findEntries(j, key, hr)[0] : null; t.l = e ? e[4] || 0 : 0; t.v = e ? [...e[0], ...e[1]].filter(f => f !== key).slice(0, 8) : [];
  });
  return toks;
}
// Kana words that are almost always the interjection in subtitles: おや is "oh?", not 親 (parent); よし is "okay!", not 由
const INT_FIRST = new Set(["おや", "よし", "ねえ"]);
// ---- Names from the show. Speaker labels（出久）and the lines name the same people all the time, and the splitter cuts them into pieces
// (出+久, オール+マイト, 雄+英) or reads them wrong (麗日 れいじつ). One token each, reading given, no vocab card; the word card says "Character name".
// To add a name, add a line here: spelling, reading in katakana.
const SHOW_NAMES = { "緑谷出久": "ミドリヤイズク", "麗日お茶子": "ウララカオチャコ", "緑谷": "ミドリヤ", "出久": "イズク", "麗日": "ウララカ", "お茶子": "オチャコ", "爆豪": "バクゴウ", "雄英高校": "ユウエイコウコウ", "雄英高": "ユウエイコウ", "雄英": "ユウエイ",
  "飯田": "イイダ", "青山": "アオヤマ", "相澤": "アイザワ", "根津": "ネズ", "オールマイト": "オールマイト", "デステゴロ": "デステゴロ", "エンデヴァー": "エンデヴァー", "リカバリーガール": "リカバリーガール", "プレゼント･マイク": "プレゼント･マイク", "プレゼント・マイク": "プレゼント・マイク", "かっちゃん": "カッチャン", "デク": "デク",
  // Kamigami (Tenka): 転花 / 霊花 are the show's own words (not in dictionaries); the names appear in every episode
  "転花院": "テンカイン", "転花": "テンカ", "霊花": "レイカ", "神谷": "カミヤ", "トーシロー": "トーシロー", "ヨミコ": "ヨミコ", "平岸": "ヒラギシ" };
const SHOW_TERMS = new Set(["転花院", "転花", "霊花"]);   // made-up words of a show, not people
const SHOW_KEYS = Object.keys(SHOW_NAMES).sort((a, b) => b.length - a.length);
function fixNames(toks) {
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].p === "記号" && !/^[･・]$/.test(toks[i].s)) continue;
    let done = false;
    for (let n = Math.min(6, toks.length - i); n >= 1 && !done; n--) {
      const S = toks.slice(i, i + n).map(t => t.s).join("");
      if (!SHOW_NAMES[S] || (n === 1 && toks[i].d === "固有名詞" && toks[i].r === SHOW_NAMES[S])) continue;
      toks.splice(i, n, { ...toks[i], s: S, b: S, r: SHOW_NAMES[S], p: "名詞", d: "固有名詞", e: "*", c: "*", l: 0, v: [], mg: undefined, nn: undefined });
      done = true;
    }
  }
  return toks;
}
// ---- Sound words: groans, gasps and cut-off cries (ぐうっ, くうーっ, ううっ, ぐわー, ええーっ, アッハハ). Kuromoji cuts them in pieces and each piece
// becomes a word (ぐう=偶 + っ=区, うう=憂い, おお=大). A run of these pieces between pauses is one sound word, no dictionary card.
// Real interjections that have their own entry (うわっ, ああ) are left alone unless they are stretched (ええーっ).
const SOUND_RE = /^(?:[ぐくうあおえわなひふはほんむ]{1,3}[ぅー～〜]*っ|[うぐくわ]{2,3}[ー～〜]*|ぐわ[ー～〜っ]*|(?:さい){2,}|とうっ|(?:ええ|ああ|おお)[ー～〜]+っ?|[おあ]{2}[～ー〜]+|あっ[はひふへほ]{2,}っ?)$/;
const REAL_INT = /^(うわ|ああ|ええ|おお|はあ|ほう|へえ|ふう|あ|え|う|お|は|ほ)$/;   // interjections with their own cards
const SOUND_PIECE = /^[ぁ-ゖァ-ヺー～〜っッ]+$/;
function fixSounds(toks, j) {
  const bound = x => !x || x.p === "記号" || /^[～〜!?！？…‥・\s　]+$/.test(x.s);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.p === "記号" || (i > 0 && !bound(toks[i - 1]))) continue;
    // お？ alone: a sound, not 尾
    if (t.s === "お" && toks[i + 1] && /^[？?！!]+$/.test(toks[i + 1].s)) { toks[i] = { ...t, p: "感動詞", d: "*", e: "*", c: "*", b: "お", l: 0, v: [] }; continue; }
    for (let n = Math.min(4, toks.length - i); n >= 1; n--) {
      const w = toks.slice(i, i + n); if (!w.every(x => SOUND_PIECE.test(x.s))) continue;
      const nx = toks[i + n]; if (nx && !bound(nx)) continue;
      const S = w.map(x => x.s).join(""), H = hira(S);
      // なっ ちゃって / なっ た: the first half of なっちゃって split over two lines, not a gasp
      const after = toks.slice(i + n).find(x => !/^[\s　]+$/.test(x.s));
      if (/っ$/.test(H) && after && /^(ちゃ|ちま|て|た|だ|じゃ)/.test(after.s)) continue;
      if (!SOUND_RE.test(H) || (!/[ー～〜]/.test(H) && REAL_INT.test(H.replace(/っ$/, "")))) continue;
      if (n === 1 && t.p === "感動詞" && t.b === t.s) break;
      toks.splice(i, n, { ...t, s: S, b: S, r: S.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)), p: "感動詞", d: "*", e: "*", c: "*", l: 0, v: [], mg: undefined, nn: undefined });
      break;
    }
  }
  return toks;
}
// 行っ (行った, 行って) is shared by 行く and 行う; kuromoji picks 行う. It is 行く unless something is being done (調査を行った).
function fixIku(toks) {
  toks.forEach((t, i) => {
    // ない+て / ない+たら written in kana is 泣いて / 泣いたら: the adjective ない would be なくて / なかったら
    const u = toks[i + 1];
    if (t.s === "ない" && t.p === "形容詞" && u && /^(て|た|たら|たり)$/.test(u.s)) { t.b = "泣く"; t.p = "動詞"; t.d = "自立"; t.c = "連用タ接続"; t.r = "ナイ"; t.l = 4; t.v = ["なく"]; }
    if (t.b !== "行う" || t.s !== "行っ") return;
    let q = i - 1; while (q >= 0 && toks[q].p === "記号") q--;
    if (!(q >= 0 && toks[q].s === "を")) { t.b = "行く"; t.r = "イッ"; }
  });
  return toks;
}
// A word written half in kana (道ろ = 道路, りょ行者 = 旅行者, 新せいひん = 新製品, もり上げる = 盛り上げる), as easy-Japanese sites
// do for kanji above the reader's level. A common dictionary word whose spelling has kanji where the text has kana, and
// whose reading has the text's kana in the same places.
const KJ = "\\u3400-\\u9FFF", KN = "\\u3041-\\u3096ー";
function mixedEntry(j, S, ok) {
  if (!new RegExp("[" + KJ + "]").test(S) || !new RegExp("[\\u3041-\\u3096]").test(S)) return null;
  if (!j.byKanji) { j.byKanji = new Map(); j.e.forEach((e, id) => { if (!e[3] || !ok(id)) return; for (const sp of e[0]) for (const c of new Set(sp)) if (/[\u3400-\u9FFF]/.test(c)) { let a = j.byKanji.get(c); if (!a) j.byKanji.set(c, a = []); a.push(id); } }); }
  const runs = S.match(new RegExp("[" + KJ + "]+|[" + KN + "]+", "g")); if (!runs || runs.join("") !== S) return null;
  const isK = r => new RegExp("^[" + KJ + "]").test(r);
  const spRe = new RegExp("^" + runs.map(r => isK(r) ? r : "(?:" + r + "|[" + KJ + "]+[" + KN + "]*?)").join("") + "$");
  const rdRe = new RegExp("^" + runs.map(r => isK(r) ? ".+" : hira(r)).join("") + "$");
  const c = runs.find(isK)[0], hits = [];
  for (const id of j.byKanji.get(c) || []) { const e = j.e[id]; if (e[0].some(sp => sp !== S && spRe.test(sp)) && e[1].some(r => rdRe.test(hira(r)))) hits.push(e); }
  hits.sort((x, y) => ((y[4] || 0) > 0) - ((x[4] || 0) > 0) || x[0][0].length - y[0][0].length);
  return hits[0] || null;
}
const MIX_STOP = /^(な|ん|た|だ|ない|ます|まし|ませ|です|でし|う|よう|たい|ず|ぬ|れる|られる|せる|させる)$/;
const KANA_FIXED = { すまない: ["済まない", "すまない"], つかえてる: ["支える", "つかえる"], もっさもさ: ["もさもさ", "もさもさ"], ちゃっちゃと: ["ちゃっちゃと", "ちゃっちゃと"], あざっす: ["あざっす", "あざっす"], えっと: ["えっと", "えっと", 1], てんびん: ["天秤", "てんびん"], お茶の子さいさい: ["お茶の子さいさい", "おちゃのこさいさい"], 早い者勝ち: ["早い者勝ち", "はやいものがち"], 目の前: ["目の前", "めのまえ"] };   // [spelling, reading, only before a pause]
function markCompounds(toks, j) {
  const ok = id => j.rareFrom === undefined || id < j.rareFrom;   // rare words never win over kuromoji's split
  const entriesOf = s => [...new Set([...(j.i[s] || []), ...(j.i[FULLW(s)] || [])])].filter(ok).map(id => j.e[id]);
  // kana words kuromoji reads as other words: すまない is 済まない (not 住む), つかえてる is 支える, もっさもさ / ちゃっちゃと / あざっす / えっと are words of their own
  for (let i = 0; i < toks.length; i++) {
    for (let n = Math.min(5, toks.length - i); n >= 2; n--) {
      const w = toks.slice(i, i + n), S = w.map(t => t.s).join(""), f = KANA_FIXED[S];
      if (!f || w.some(t => t.mg || t.p === "記号") || (f[2] && toks[i + n] && toks[i + n].p !== "記号")) continue;
      const e = findEntries(j, f[0], f[1])[0];
      toks[i].mg = { n, s: S, k: f[0], r: f[1], l: e ? e[4] || 0 : 0 }; i += n - 1; break;
    }
  }
  // a verb joined to a verb (食べ+始める = 食べ始める, ぶち+抜く): the dictionary has the compound, kuromoji cut it
  for (let i = 0; i + 1 < toks.length; i++) {
    const A = toks[i], B = toks[i + 1];
    if (A.mg || B.mg || B.p !== "動詞" || !B.b || B.b === "*" || A.p === "記号") continue;
    const kanaFirst = /^[\u3041-\u3096]{2,3}$/.test(A.s) && /^(名詞|接頭詞|副詞)$/.test(A.p) && A.d !== "非自立" && !isFunc(A);
    if (!(kanaFirst || A.s === "ぶっ" || (A.p === "動詞" && A.c === "連用形" && (/[\u3400-\u9FFF]/.test(A.s) || /^[\u3041-\u3096]{2,4}$/.test(A.s))))) continue;
    const pt = A.s === "ぶっ" ? potentialOf(j, B.b, "") : null;   // ぶっ飛べる: the compound is ぶっ飛ぶ
    const S = A.s + (pt ? pt.plain : B.b), e = entriesOf(S).find(x => x[0].includes(S) || x[1].includes(S));
    if (e) { A.mg = { n: 2, s: A.s + B.s, k: S, r: e[1][0], l: e[4] || 0 }; i++; }
  }
  // slang adjectives written in katakana (ヤバい, ムズい, キモい): kuromoji cuts off the い as 居る
  for (let i = 0; i + 1 < toks.length; i++) {
    const A = toks[i], B = toks[i + 1];
    if (A.mg || B.mg || B.s !== "い" || !/^[\u30A1-\u30FA\u30FC]{2,3}$/.test(A.s)) continue;
    const e = entriesOf(A.s + "い").filter(x => x[1].some(r => r === A.s + "い" || hira(r) === hira(A.s + "い")))[0];
    if (e) { A.mg = { n: 2, s: A.s + "い", k: A.s + "い", r: e[1][0], l: e[4] || 0 }; i++; }
  }
  // one katakana token the dictionary does not have whole but that is two or more real loanwords (パンチングヒーロー, ヴィランポイント): separate words, each with its own card
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.mg || t.p !== "名詞" || !/^[\u30A1-\u30FA\u30FC]{6,24}$/.test(t.s) || t.d === "固有名詞" && /人名|地域/.test(t.e || "")) continue;
    const r = compoundOf(j, t.s);
    if (!r || !r.every(([w, e]) => w.length >= 3 && (e[0].includes(w) || e[1].includes(w)))) continue;
    toks.splice(i, 1, ...r.map(([w]) => ({ ...t, s: w, b: w, r: w, d: "一般", mg: undefined })));
    i += r.length - 1;
  }
  // a run of katakana nouns with no space between them is one word only when a part is not in the dictionary (names, sound words)
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].mg || !/^[\u30A1-\u30FA\u30FC]{2,}$/.test(toks[i].s) || toks[i].p !== "名詞") continue;
    let n = 1; while (i + n < toks.length && !toks[i + n].mg && /^[\u30A1-\u30FA\u30FC]{2,}$/.test(toks[i + n].s) && toks[i + n].p === "名詞" && toks[i + n].d !== "接尾") n++;
    if (n < 2) continue;
    const S = toks.slice(i, i + n).map(t => t.s).join("");
    // every part is a dictionary word (パンチング + ヒーロー): leave them as separate words, each with its own card; join only when a part is an unknown name or sound
    const allKnown = toks.slice(i, i + n).every(t => entriesOf(t.s).length);
    if (S.length <= 14 && !allKnown) { toks[i].mg = { n, s: S, k: S, r: S, l: 0 }; i += n - 1; }
  }
  // a stretched or clipped spelling (もしもーし, いただきまーす, あっつい, いってらっしゃーい): the word with the ー and っ taken out is a real entry
  for (let i = 0; i < toks.length; i++) {
    for (let n = Math.min(6, toks.length - i); n >= 2; n--) {
      const w = toks.slice(i, i + n), S = w.map(t => t.s).join("");
      if (S.length < 3 || !/[ーっ〜～]/.test(S) || !/^[\u3041-\u309Fー〜～]+$/.test(S) || isFunc(w[0]) || w.some(t => t.mg)) continue;
      const N = S.replace(/[ー〜～]/g, ""), plainW = !w.some(t => isFunc(t) || t.d === "非自立") && w[0].p !== "動詞", cands = [N, plainW ? N.replace(/っ(?=[^ん])/g, "") : N].filter((c, q, a) => c.length >= 2 && a.indexOf(c) === q && c !== S);
      let hit = null;
      for (const c of cands) { const l = entriesOf(c).filter(x => x[3] && x[1].some(r => hira(r) === c)).sort((x, y) => (c !== N ? +x[0].some(k => /^(暑い|熱い)$/.test(k)) - +y[0].some(k => /^(暑い|熱い)$/.test(k)) * -1 : 0) * -1 || y[3] - x[3]); if (l[0]) { hit = l[0]; break; } }
      if (hit) { toks[i].mg = { n, s: S, k: hit[0][0] || hit[1][0], r: hit[1][0], l: hit[4] || 0 }; i += n - 1; break; }
    }
  }
  for (let i = 0; i < toks.length; i++) {
    for (let n = Math.min(4, toks.length - i); n >= 2; n--) {
      const w = toks.slice(i, i + n), S = w.map(t => t.s).join("");
      if (w.some(t => t.p === "記号")) continue;
      if (!entriesOf(S).length && !w.some(t => t.p === "助詞" || (t.p === "助動詞" && MIX_STOP.test(t.s)) || t.d === "数" || t.s === "ん" || (t.p === "動詞" && t.s.length === 1))) {
        const m = mixedEntry(j, S, ok);
        if (m) {
          const sp = m[0].find(x => new RegExp("^" + S.replace(/[\u3041-\u3096ー]+/g, "(?:$&|.+?)") + "$").test(x)) || m[0][0];
          const rdRe = new RegExp("^" + S.replace(/[\u3400-\u9FFF]+/g, ".+") + "$"), rd = m[1].find(r => rdRe.test(hira(r))) || m[1][0];
          toks[i].mg = { n, s: S, k: sp, r: rd, l: m[4] || 0 }; i += n - 1; break;
        }
      }
      let e = null;
      if (/[\u3400-\u9FFF]/.test(S)) {
        // an adjective stem + さ / み makes a noun (長+さ = 長さ, 高+さ, 楽し+み)
        const adjNoun = n === 2 && w[0].p === "形容詞" && w[1].d === "接尾" && /^[さみ]$/.test(w[1].s);
        if (!adjNoun && (!w.every(nounish) || isFunc(w[0]))) continue;
        const list = entriesOf(S).filter(x => x[0].includes(S) || x[0].includes(FULLW(S))).sort((x, y) => y[3] - x[3]);
        // the reading kuromoji gives the pieces picks between same-spelled words (真逆: まぎゃく, not まさか), then the entry's main reading is shown,
        // except with numbers, where the pieces' readings are often wrong (二人 is ふたり, not に+にん)
        const R = hira(w.map(t => t.r && t.r !== "*" ? t.r : t.s).join(""));
        const byR = !w.some(t => t.d === "数") && list.find(x => x[1].some(r => hira(r) === R));
        e = byR || list[0];
        if (e) { toks[i].mg = { n, s: S, k: e[0].includes(S) ? S : FULLW(S), r: e[1][0], l: e[4] || 0 }; i += n - 1; break; }
      } else if (KANA_RUN.test(S)) {
        // only when kuromoji left a stray letter (ん, ぎょ, ろ, ふ): a run of real particles (か+な) is never merged into a word (仮名)
        // a helper verb can't open a phrase: ぬ+の after a space is 布, not "not" + の
        const paren = i > 0 && /^[(（]$/.test(toks[i - 1].s) && !!toks[i + n] && /^[)）]$/.test(toks[i + n].s);   // 香り(におい): a reading in brackets is one word
        const lead = paren || (w[0].p === "助動詞" && !/^(だ|で|じゃ|な)/.test(w[0].s) && (i === 0 || toks[i - 1].p === "記号"));
        // or the pieces spell an everyday JLPT word in its usual kana (じん+じゃ = 神社, けっきょ+く = 結局), starting with a noun
        const jw = S.length >= 3 && w[0].p === "名詞" && w[0].d !== "非自立" && !(w[n - 1].p === "助詞" && w[n - 1].s.length === 1) && entriesOf(S).some(x => x[3] && (x[4] || 0) > 0 && hira(x[1][0]) === S);
        // any common word in kana that kuromoji cut into small pieces (おせ+ち = おせち, もっ+ちり, へ+い): no particle or ending among them, the ending piece is no single particle
        const cw = !jw && S.length >= 3 && n <= 4 && /^(名詞|動詞|感動詞|接頭詞|副詞|フィラー|形容詞)$/.test(w[0].p) && w[0].d !== "非自立" && !w.some(t => t.p === "助詞" || t.p === "助動詞" || t.d === "接尾" || t.d === "非自立") && !(w[0].p === "動詞" && w[0].s.length >= 3) && w.every(t => t.s.length <= 3) && !(w[n - 1].p === "動詞" && toks[i + n] && (toks[i + n].p === "助動詞" || (toks[i + n].p === "助詞" && /^(て|で|たり)$/.test(toks[i + n].s)))) && entriesOf(S).some(x => x[3] && hira(x[1][0]) === S);
        if (isFunc(w[0]) && w[0].d !== "格助詞" && !lead || w[0].s === "ん" || !(lead || jw || cw || w.some((t, q) => stray(t, w[q + 1], q ? w[q - 1] : toks[i - 1])))) continue;
        const list = entriesOf(hira(S)).filter(x => x[1].some(r => hira(r) === hira(S))), first = x => hira(x[1][0]) === hira(S) ? 1 : 0;
        e = list.sort((x, y) => first(y) - first(x) || y[3] - x[3])[0];   // すな: 砂 (main reading) before すんな (すな only as a variant)
      }
      if (e) { toks[i].mg = { n, s: S, k: e[0].includes(S) ? S : (e[0][0] || e[1][0]), r: e[1][0], l: e[4] || 0 }; i += n - 1; break; }
    }
  }
  // a hiragana "verb" used like a noun (うみに, みせが, かえるが, そのかえりに): kuromoji read 海 as うむ, 店 as みせる, 蛙 as 帰る.
  // A verb can't come straight before が, を, は or の, and its stem only before に/へ to say where someone goes (かいに行く stays a verb).
  // (common helper verbs never: 訳ありの is still ある, not 蟻)
  const MOVE = /^(行く|来る|いく|くる|帰る|かえる|出かける|戻る|もどる|行ける)$/;
  for (let i = 0; i + 1 < toks.length; i++) {
    const t = toks[i], u = toks[i + 1];
    if (t.p !== "動詞" || t.mg || /^(ある|いる|する|なる|おる|くる|いく|できる)$/.test(t.b) || !/^[\u3041-\u3096]{2,}$/.test(t.s) || u.p !== "助詞") continue;
    const stemOk = t.c === "連用形" && /^(が|を|に|へ|は|も|の)$/.test(u.s), baseOk = t.c === "基本形" && /^(が|を|は|の)$/.test(u.s);
    if (!stemOk && !baseOk) continue;
    if (u.s === "に" || u.s === "へ") { const v = toks.slice(i + 2).find(x => x.p !== "記号"); if (v && MOVE.test(v.b || v.s)) continue; }
    const list = (j.i[t.s] || []).filter(ok).map(id => j.e[id]).filter(e => e[3] && e[1].includes(t.s) && e[2][0] && e[2][0][0].includes("n"));
    const e = list.sort((x, y) => (y[4] || 0) - (x[4] || 0))[0];
    if (e) t.nn = { k: e[0][0] || e[1][0], r: t.s, l: e[4] || 0 };
  }
  // a reading in brackets right after the word (自由が丘（じゆうがおか）, 焼きそば（やきそば）) is the site's furigana, not more words
  // the tokenizer sometimes glues a bracket to its neighbour (々( / )） / )！): pull them apart first
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].s.length < 2 || !/[()（）]/.test(toks[i].s) || /^[()（）]+$/.test(toks[i].s) && toks[i].s.length < 2) continue;
    const parts = toks[i].s.split(/([()（）])/).filter(Boolean), plain = parts.filter(x => !/^[()（）]$/.test(x));
    toks.splice(i, 1, ...parts.map(x => /^[()（）]$/.test(x) ? { ...toks[i], s: x, r: "*", b: x, p: "記号", d: /[（(]/.test(x) ? "括弧開" : "括弧閉" } : { ...toks[i], s: x, r: plain.length === 1 ? toks[i].r : "*" }));
    i += parts.length - 1;
  }
  for (let i = 1; i < toks.length; i++) {
    if (!/^[（(]$/.test(toks[i].s)) continue;
    let q = i + 1, kana = ""; while (q < toks.length && !/^[）)]$/.test(toks[q].s)) { kana += toks[q].s; q++; }
    if (q >= toks.length || !kana || !/^[\u3041-\u3096ー]+$/.test(kana)) continue;
    let p = i - 1, rd = ""; while (p >= 0 && toks[p].p !== "記号" && !/^[\u3041-\u3096]+$/.test(toks[p].s)) { rd = (toks[p].r && toks[p].r !== "*" ? toks[p].r : toks[p].s) + rd; if (hira(rd).length >= kana.length) break; p--; }
    const pm = toks.slice(0, i).reverse().find(t => t.mg); if (hira(rd) === kana || (pm && hira(pm.mg.r) === kana)) { for (let x = i + 1; x < q; x++) { toks[x].gl = 1; delete toks[x].mg; delete toks[x].nn; } continue; }
    // a name or word whose dictionary reading differs from the one in brackets (忠(ちゅう), 野口(のぐち), 小寿々(こすず)): the brackets still hold its reading, so use it
    const KJ = /[\u4E00-\u9FFF々〆]/;
    if (kana.length > 8 || !KJ.test(toks[i - 1].s)) continue;
    let p0 = i - 1; while (p0 > 0 && KJ.test(toks[p0 - 1].s) && toks[p0 - 1].p !== "記号") p0--;
    const run = toks.slice(p0, i); if (run.some(t => t.mg || t.gl)) continue;
    const kat = kana.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
    for (let x = i + 1; x < q; x++) { toks[x].gl = 1; delete toks[x].mg; delete toks[x].nn; }
    if (run.length > 1) { toks.splice(p0, run.length, { ...run[run.length - 1], s: run.map(t => t.s).join(""), b: run.map(t => t.s).join(""), p: "名詞", d: "固有名詞" }); i -= run.length - 1; q -= run.length - 1; }
    toks[p0].r = kat; delete toks[p0].nn;
  }
  // an all-kana slang word rebuilt from verb-like pieces (うる+せ+え = うるせえ): the pieces are no grammar (not 〜る on うる)
  for (let i = 0; i < toks.length; i++) { const m = toks[i].mg; if (m && m.n >= 3 && /^[\u3041-\u3096ー]+$/.test(m.s) && /^(フィラー|感動詞)$/.test(toks[i + m.n - 1].p) && toks[i].p === "動詞") for (let q = i; q < i + m.n; q++) { toks[q].p = "名詞"; toks[q].d = "一般"; toks[q].c = "*"; } }
  return toks;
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
const exactPhrase = (j, sf) => findEntries(j, sf, "").filter(e => (e[0].includes(sf) || e[1].includes(sf)) && e[2][0] && e[2][0][0].some(t => PHRASE_POS.has(t)) && !(/^[\u3041-\u3096]{1,2}$/.test(sf) && e[2][0][0].includes("int") && !e[2][0][0].includes("exp")));   // a verb form of two kana (いた, いえ) is not the interjection 痛, いいえ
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
// ひっ, なっ, ぐっ: a cry that happens to spell a prefix or a verb piece; only when no real interjection entry has that spelling
const isSoundKey = (j, key) => SOUND_RE.test(hira(key)) && !REAL_INT.test(hira(key).replace(/っ$/, "")) && !findEntries(j, key, "").some(e => e[2].some(s => s[0].includes("int")));
function soundOf0(j, key, rd) {
  if (!/^[\u3040-\u30FF]{2,8}$/.test(key) || (findEntries(j, key, rd || "").length && !isSoundKey(j, key))) return null;   // with the page's reading: ハァ read ハァ finds no entry, はあ does
  if (LAUGH.test(key) || SOUND_RE.test(hira(key))) return { snd: true };
  const base = key.replace(/[ッっー〜]+$/, ""), norm = k => k.replace(/[ァィゥェォぁぃぅぇぉ]$/, c => SMALL[c]);
  const tries = [[norm(key), null], ...(/[ァィゥェォぁぃぅぇぉ]$/.test(base) ? [[norm(base), null]] : []), [norm(base) + "い", /^adj-i$/], [key + "と", null], [norm(base) + "っと", null]];
  for (const [c, pos] of tries) {
    if (!c || c === key && !/[ァィゥェォぁぃぅぇぉ]$/.test(key)) continue;
    const e = findEntries(j, c, "").find(e => (e[0].includes(c) || e[1].includes(c) || e[1].some(r => hira(r) === hira(c))) && (!pos || e[2].some(x => x[0].some(t => pos.test(t)))));
    if (e) return { plain: c, e };
  }
  return null;
}
// the same sound written in hiragana or katakana gets the same treatment (ふっ = フッ, きゃー = キャー, ヒィ = ひぃ): try the katakana spelling's card first, and a kana + small ぃぅぇぉ is a cry, not a word
const kz = s => s.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
function soundOf(j, key, rd) {
  if (/^[\u3041-\u3096ー～〜っ]{2,6}$/.test(key) && (isSoundKey(j, key) || !findEntries(j, key, rd || "").length)) {
    const K = kz(key), e = findEntries(j, K, "").find(x => x[0].includes(K) || x[1].includes(K));
    if (e) return { plain: K, e };
    const r = soundOf0(j, K, rd); if (r && r.e) return r;
  }
  if (/^[ヒビピフヘホハバパキギクグシジひびぴふへほはばぱきぎくぐしじ][ぃぅぇぉィゥェォ]$/.test(key) && !findEntries(j, key, rd || "").length) return { snd: true };   // ヒィ / ひぃ: a cry, not 曾
  return soundOf0(j, key, rd);
}
// ---- Katakana compounds (ヴィランポイント, ヒーローアカデミア): no entry as a whole, but every part is a word. soundOf-style lookup, parts ≥ 2 characters.
function compoundOf(j, key) {
  if (key === "プーチン" || !/^[\u30A1-\u30FAー]{4,24}$/.test(key) || findEntries(j, key, "").length) return null;   // a name, not プー + チン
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
  if (SHOW_TERMS.has(key)) return "Word from the show (not in dictionaries)";
  if (SHOW_NAMES[key]) return "Character name";
  if (!NAMES || key.length > 8 || !/[\u3400-\u9FFF々〆ヶ]/.test(key)) return "";
  const i = NAMES.indexOf("\n" + key + "\t"); if (i < 0) return "";
  const codes = NAMES.slice(i + key.length + 2, NAMES.indexOf("\n", i + 1)), w = NAME_WORDS.filter(([c]) => codes.includes(c)).map(x => x[1]).slice(0, 3);
  const t = w.length ? w.join(" or ") : "name"; return t[0].toUpperCase() + t.slice(1);
}
const canGloss = e => shortGloss(e).replace(/^to /, "can ");
function wordInfo(j, key, rd, sf) {
  let list = isSoundKey(j, key) ? [] : findEntries(j, key, rd);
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
    let list = isSoundKey(j, msg.key) ? [] : findEntries(j, msg.key, msg.rd), from = "";
    { const sf0 = String(msg.sf || "").slice(0, 100); if (!list.length && sf0 && sf0 !== msg.key) { const alt = findEntries(j, sf0, ""); if (alt.length) list = alt; } }
    // a surname the splitter reads one way (烏丸 からすま) while the dictionary only has a different word with that spelling (烏丸 うがん, a medicine): it is the name
    if (msg.rd && list.length && /[\u3400-\u9FFF]/.test(msg.key) && !list.some(e => e[1].some(x => hira(x) === hira(msg.rd)))) { try { if (isNameTokens((await getTokenizer()).tokenize(msg.key))) list = []; } catch (e) {} }
    // the form on the page has its own entry (ください, いらっしゃい): show that first, with the dictionary form it comes from
    // (but すな written for 砂 is just that word's spelling, not another word)
    const sf = String(msg.sf || "").slice(0, 100);
    if (sf && sf !== msg.key && !(list[0] && list[0][1].some(r => hira(r) === hira(sf)))) { const ex = exactPhrase(j, sf); if (ex.length) { list = [...ex, ...list.filter(e => !ex.includes(e))]; from = msg.key; } }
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
