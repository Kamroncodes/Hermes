// Casual speech found by the words' tags rather than by spelling (ねえ for ない, 分からん, 見りゃ, fillers, じゃ, だって).
// Each rule takes tokens T and a start index F and returns {at: [[a, b]], i0, i} or null, like the CUSTOM rules.
const CSPAN = (T, a, b) => [T[a].st, T[b].st + T[b].s.length];
const FILLER_WORDS = new Set(['えーと', 'ええと', 'えっと', 'あの', 'あのー', 'あのう', 'その', 'そのー', 'まあ', 'まぁ', 'なんか', 'うーん', 'うーむ']);
const CASUAL_RULES = {
  'neg-nee': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && T[i].b === 'ない' && /^ね[えぇー]$/.test(T[i].s)) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'neg-n': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && T[i].s === 'ん' && (T[i].b === 'ん' || T[i].b === 'ぬ') && T[i - 1].p === '動詞' && T[i - 1].cf === '未然形') return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'neg-nnai': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && T[i].b === 'ない' && T[i - 1].cf === '未然特殊' && /ん$/.test(T[i - 1].s)) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'ba-rya': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (/^仮定縮約/.test(T[i].cf || '') && !(T[i].p === '助動詞' && T[i].b === 'ない')) { const s = T[i].s, n = /(けりゃ|りゃ|きゃ)$/.exec(s); if (!n) continue; return { at: [[T[i].st + s.length - n[1].length, T[i].st + s.length]], i0: i, i: i }; } return null; },
  'filler': (T, F = 0) => {
    for (let i = Math.max(0, F); i < T.length; i++) {
      const t = T[i], w = t.s, nx = T[i + 1];
      if (!FILLER_WORDS.has(w.replace(/(.)ー+$/, '$1ー')) && !FILLER_WORDS.has(w.replace(/ー+$/, ''))) continue;   // only the fillers on the card (not え, と, あ)
      const alone = !nx || nx.p === '記号' || (nx.p === '助詞' && nx.p1 === '終助詞');   // followed by a comma, a pause, the end, or さ / ね
      if (i > 0 && T[i - 1].s === w) continue;                                              // まあまあ: one word
      if (w === 'なんか' && nx && /^(動詞|助動詞)$/.test(nx.p)) continue;                   // なんか食べる: "something"
      if (w === 'なんか' && i > 0 && !/^(記号|フィラー|感動詞|接続詞)$/.test(T[i - 1].p)) continue;   // 私なんか "the likes of me" is its own point
      if ((w === 'あの' || w === 'その') && !alone) continue;                               // あの人, その本: "that"
      if ((w === 'まあ' || w === 'まぁ') && !alone && t.p !== 'フィラー' && t.p !== '感動詞') continue;
      if (t.p === 'フィラー' || t.p === '感動詞' || alone || w === 'なんか') return { at: [CSPAN(T, i, i)], i0: i, i: i };
    }
    return null;
  },
  'jaa': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '接続詞' && /^(それ)?(じゃ|じゃあ|では)$/.test(T[i].s)) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'demo': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '接続詞' && T[i].s === 'でも') return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'datte': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '接続詞' && T[i].s === 'だって') return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },

  // ---- words that do grammar work, found by their tags; `sp` is the card's own spellings (each counter or suffix is its own card)
  'conjw': (T, F = 0, sp) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '接続詞' && sp.has(T[i].s)) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'kosoado': (T, F = 0, sp) => { for (let i = Math.max(0, F); i < T.length; i++) { const nx = T[i + 1]; if (T[i].p === '連体詞' && sp.has(T[i].s) && nx && nx.p !== '記号' && !(nx.p === '助詞' && nx.p1 === '終助詞')) return { at: [CSPAN(T, i, i)], i0: i, i: i }; } return null; },   // あの、… is a filler
  'konna': (T, F = 0, sp) => { for (let i = Math.max(0, F); i < T.length; i++) { const t = T[i], nx = T[i + 1], st = t.s.replace(/に$/, ''); if (sp.has(st) && (t.p === '連体詞' || t.p === '副詞') && !(t.p === '連体詞' && (!nx || nx.p === '記号'))) return { at: [CSPAN(T, i, i)], i0: i, i: i }; } return null; },   // そんな！ alone is a reaction
  'prefix-o': (T, F = 0, sp) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '接頭詞' && sp.has(T[i].s) && T[i + 1]) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },   // お名前; お茶 is its own word
  'namesuf': (T, F = 0, sp) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p1 === '接尾' && sp.has(T[i].s)) return { at: [CSPAN(T, i, i)], i0: i, i: i }; return null; },
  'suffix': (T, F = 0, sp) => {   // たち, 屋, 者, 家 after a word, or the last letter of a word made with one (本屋, 医者, 作家)
    const RD = { '屋': /ヤ$/, '者': /シャ$/, '家': /カ$/ };
    for (let i = Math.max(0, F); i < T.length; i++) {
      const t = T[i];
      if (i > 0 && t.p1 === '接尾' && sp.has(t.s)) return { at: [CSPAN(T, i, i)], i0: i, i: i };
      const last = t.s.slice(-1);
      if (t.p === '名詞' && t.s.length >= 2 && sp.has(last) && RD[last] && RD[last].test(t.r || '')) return { at: [[t.st + t.s.length - 1, t.st + t.s.length]], i0: i, i: i };
    }
    return null;
  },
  'counter': (T, F = 0, sp) => {   // 三本, 二枚, 一人 …; 一つ comes as one word: its つ
    for (let i = Math.max(0, F); i < T.length; i++) {
      const t = T[i];
      if (i > 0 && t.p2 === '助数詞' && sp.has(t.s) && (T[i - 1].p2 === '数' || T[i - 1].p1 === '数' || /^[0-9０-９一二三四五六七八九十百千何]+$/.test(T[i - 1].s))) return { at: [CSPAN(T, i, i)], i0: i, i: i };
      if (sp.has('つ') && /^([一二三四五六七八九いくなん何]|ひと|ふた|みっ|よっ|いつ|むっ|なな|やっ|ここの)つ$/.test(t.s)) return { at: [[t.st + t.s.length - 1, t.st + t.s.length]], i0: i, i: i };
    }
    return null;
  },
  'ordinal': (T, F = 0, sp) => { for (let i = Math.max(1, F); i < T.length; i++) { const pv = T[i - 1]; if (T[i].p1 === '接尾' && sp.has(T[i].s) && (pv.p2 === '助数詞' || /つ$/.test(pv.s))) return { at: [CSPAN(T, i, i)], i0: i, i: i }; } return null; },
};
// which of a point's casual spellings a match is: the one whose spellings include what was matched (or the first with that rule)
const altPick = (alts, k, text) => { const plain = String(text).replace(/[〜\s]/g, ''); const same = alts.findIndex((a, j) => (alts[k].rule ? a.rule === alts[k].rule : j === k) && (a.s + (a.m ? ' / ' + a.m : '')).split(/[/／]/).map(x => x.replace(/[〜\s]/g, '')).some(x => x && plain.endsWith(x))); return same >= 0 ? same : k; };
// a casual spelling must really be written that way: kana only, starting on a word boundary (not the どく of 毒 or the どい of ひどい),
// not starting on a case particle (the で of 普段着でおいで), and the stretched ね / な are particles (知らねえ is ない)
const altOk = (T, m, text, pieces, cat) => {
  const t0 = T[m.i0], a = m.at[0][0], got = text.slice(a, m.at[m.at.length - 1][1]);
  const want = pieces.map(x => x.s).join(''), vs = [want, want.replace(/^て/, 'で'), want.replace(/^た/, 'だ')];
  if (!/^[ぁ-ゖァ-ヺー]+$/.test(got) || a !== t0.st || !vs.includes(got)) return false;
  if (t0.p === '助詞' && t0.p1 === '格助詞') return false;
  if (t0.p === '動詞' && t0.p1 === '自立') return false;                                            // どいて "move!" is its own verb
  if (pieces[0].att && !/^な/.test(pieces[0].s)) { const pv = T[m.i0 - 1]; if (!pv || /^(助詞|記号)$/.test(pv.p)) return false; }   // a casual ending hangs on a word
  if (!pieces[0].att && /^(Particle|Sentence ending)$/.test(cat) && t0.p !== '助詞') return false;
  return true;
};
// extra checks on points that a casual word could be mistaken for
const CASUAL_REQ = {
  'n4-063': (T, i) => T[i].p === '助詞' && T[i].p1 === '接続助詞',   // 〜ても after a verb or adjective (食べても, 高くても); not でも "but" or 雨でも "even"
  'n3-004': (T, i) => T[i].s !== 'なんか' || (i > 0 && !/^(記号|フィラー|感動詞)$/.test(T[i - 1].p) && !(T[i + 1] && /^(動詞|助動詞)$/.test(T[i + 1].p))),   // 私なんか "the likes of me"; not なんか食べる "something"
};
if (typeof module !== 'undefined' && module.exports) module.exports = { CASUAL_RULES, CASUAL_REQ, altPick, altOk, FILLER_WORDS };
