// Finds the grammar points of the index in a run of tokens (kuromoji), the same way Hermes found its example sentences.
(function (root) {
  "use strict";
const hira = s => String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const CONJ = new Set(['動詞', '形容詞', '助動詞']);

// kanji that grammar points usually write in kana: 後で / あとで, 事 / こと …
const ALIAS = { '後': 'あと', '前': 'まえ', '事': 'こと', '時': 'とき', '為': 'ため', '所': 'ところ', '物': 'もの', '方': 'ほう', '様': 'よう', '頃': 'ごろ', '内': 'うち', '中': 'なか', '通り': 'とおり', '筈': 'はず', '訳': 'わけ', '位': 'くらい', '程': 'ほど', '迄': 'まで', '毎': 'ごと', '度': 'たび', '間': 'あいだ', '上': 'うえ', '共': 'とも', '出来る': 'できる', '居る': 'いる', '有る': 'ある', '無い': 'ない', '良い': 'よい', '下さい': 'ください', '後で': 'あとで' };
const variants = s => { const v = [s]; if (s[0] === 'て') v.push('で' + s.slice(1)); if (s[0] === 'た') v.push('だ' + s.slice(1)); return v; };

// does piece P start exactly at token i (or, for attached pieces, partway into a conjugating word at i)? returns [startChar, endChar, lastToken] or null
function pieceAt(T, i, P, att, mustParticle) {
  const t0 = T[i];
  for (const v of variants(P)) {
    // where inside token i the piece may start
    const starts = [0];
    
    for (const k of starts) {
      if (k === 0 && mustParticle && t0.p !== '助詞') continue;
      let acc = '';
      for (let j = i; j < T.length && j < i + 8; j++) {
        const t = T[j], piece = j === i ? t.s.slice(k) : t.s, bpiece = j === i ? null : t.b;
        const reached = acc + piece;
        if (reached === v) return [t0.st + k, t.st + t.s.length, j];
        if (bpiece && CONJ.has(t.p) && acc + bpiece === v) return [t0.st + k, t.st + t.s.length, j];
        // kana piece vs a kanji-written word: compare readings (前に / まえに), or the usual kana spelling (後で / あとで)
        const alt = [t.p === '名詞' ? hira(t.r) : '', ALIAS[t.s], ALIAS[t.b]].filter(x => x && /[一-鿿]/.test(t.s) && !/[一-鿿]/.test(v));
        if (alt.some(a => acc + a === v)) return [t0.st + k, t.st + t.s.length, j];
        const go = alt.find(a => v.startsWith(acc + a));
        if (!v.startsWith(reached) && !go) break;
        acc = v.startsWith(reached) ? reached : acc + go;
      }
    }
  }
  return null;
}
function matchForm(T, pieces, isParticle, F = 0) {   // all pieces, in order, close together; returns [[a,b],...] and the token index of the first piece
  for (let i = F; i < T.length; i++) {
    const first = pieceAt(T, i, pieces[0].s, pieces[0].att, isParticle);
    if (!first) continue;
    const at = [[first[0], first[1]]]; let next = first[2] + 1, ok = true;
    for (const pc of pieces.slice(1)) {
      let hit = null;
      for (let j = next; j < T.length && j < next + 14; j++) { hit = pieceAt(T, j, pc.s, pc.att || true, false); if (hit) break; }
      if (!hit) { ok = false; break; }
      at.push([hit[0], hit[1]]); next = hit[2] + 1;
    }
    if (ok) return { at, i: first[2] - (0), i0: i };
  }
  return null;
}

// Rules for points that share a form but differ in meaning. Each returns the id of the meaning a sentence clearly has, or null when unclear.
// Generous: a sentence is only dropped from a meaning when a rule clearly puts it in another one.
const MOVE = new Set(['行く','来る','帰る','着く','入る','戻る','出かける','向かう','乗る','上がる','登る','出る','到着','移る','引っ越す','通う','寄る','届く','近づく','逃げる','飛ぶ','走る','歩く','送る','運ぶ','入れる','置く','かける','座る','泊まる']);
const EXIST = new Set(['ある','いる','住む','残る','存在','並ぶ','いらっしゃる','おる','暮らす','勤める','泊まる']);
const TIME = /^(時|分|日|月|年|曜日|週|朝|昼|夜|晩|夕方|午前|午後|頃|ごろ|時間|秒|春|夏|秋|冬|今日|明日|昨日|毎日|毎朝|毎晩|週末|最初|最後|後|前|時代|間|うち)$/;
const MEANS = new Set(['バス','電車','車','自転車','飛行機','タクシー','地下鉄','船','新幹線','ペン','鉛筆','箸','はし','手','日本語','英語','言葉','電話','メール','ナイフ','はさみ','カード','現金','歩き','足','声','テレビ','ラジオ','インターネット','ネット','パソコン','コンピューター','機械','道具','方法','フランス語','中国語','ドイツ語','スペイン語','韓国語','ひらがな','漢字','手紙','木','紙','石','材料','円','ドル','クレジットカード']);
const SCOPE_N = /^(中|うち|世界|クラス|家族|町|全部|全員|みんな|国|日本|学校|会社|チーム|グループ|中学|高校|大学|村|市|県|東京|中で)$/;
const QUOTE = new Set(['言う','思う','聞く','書く','考える','呼ぶ','答える','話す','伝える','叫ぶ','信じる','感じる','約束','説明','頼む','決める','いう','申す','おっしゃる','言える','わかる','分かる','知る']);
const WITH = new Set(['話す','会う','結婚','遊ぶ','一緒','けんか','喧嘩','別れる','似る','比べる','戦う','踊る','違う','付き合う','相談','約束','話し合う','出会う','仲良く','友達','協力','競争','握手','交換']);
const KNOW = new Set(['分かる','わかる','知る','覚える','忘れる','聞く','調べる','考える','教える','尋ねる','決める','確かめる','気づく','言う','わからない','見る']);
const STATE = new Set(['結婚','知る','住む','持つ','着る','似る','死ぬ','来る','行く','帰る','起きる','止まる','開く','閉まる','太る','痩せる','やせる','疲れる','壊れる','覚える','座る','立つ','付く','つく','消える','終わる','始まる','残る','曲がる','入る','出る','乾く','濡れる','冷える','晴れる','曇る','混む','空く','かかる','掛かる','似合う','持っ','勤める','離れる','並ぶ','落ちる','割れる','汚れる','生きる','咲く']);
const nextVerb = (T, i, n = 6) => { for (let j = i + 1; j < T.length && j <= i + n; j++) { if (T[j].p === '動詞') return T[j]; if (T[j].p === '記号' && /[。！？!?、]/.test(T[j].s)) return null; } return null; };
const prevContent = (T, i) => { for (let j = i - 1; j >= 0; j--) if (T[j].p !== '記号') return T[j]; return null; };
const isEnd = (T, i) => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '記号') return !/^[、,，]$/.test(T[j].s); if (T[j].p === '助詞' && T[j].p1 === '終助詞') continue; return false; } return true; };
const R = {
  'に': (T, i) => {
    const pv = prevContent(T, i), nv = nextVerb(T, i, 8);
    if (pv && (TIME.test(pv.b) || TIME.test(pv.s) || /(末|初め|中旬|上旬|下旬|以前|以後|直前|直後|時期|季節|世紀|日曜|月曜|火曜|水曜|木曜|金曜|土曜)$/.test(pv.b))) return 'n5-005';
    if (nv && EXIST.has(nv.b)) return 'n5-006';
    if (nv && MOVE.has(nv.b)) return 'n5-004';
    if (nv && ['あげる','くれる','もらう','やる','会う','聞く','言う','教える','見せる','渡す','電話','頼む','話す','書く','貸す','借りる','答える','返す','質問','手紙','知らせる','伝える','売る','似る','頼る','勝つ','負ける','従う','反対','賛成','感謝','注意','説明','紹介','連絡'].includes(nv.b)) return 'n5-007';
    return null;
  },
  'で': (T, i) => {
    const pv = prevContent(T, i), rest = T.slice(i + 1, i + 6).map(x => x.b).join('');
    if (pv && SCOPE_N.test(pv.b) && /一番|いちばん|最も|もっとも|最高|最初/.test(rest)) return 'n5-011';
    if (pv && (MEANS.has(pv.b) || /語$/.test(pv.b))) return 'n5-010';
    if (pv && (pv.p1 === '固有名詞' || /^(家|部屋|学校|会社|駅|店|図書館|公園|病院|銀行|レストラン|食堂|教室|台所|庭|外|中|ここ|そこ|あそこ|どこ|町|海|川|山|空港|ホテル|大学|東京|日本|アメリカ|喫茶店|郵便局|デパート|映画館|スーパー|プール|道|前|後ろ|隣|近く|向こう)$/.test(pv.b))) return 'n5-009';
    return null;
  },
  'と': (T, i) => {
    const t = T[i];
    if (t.p1 === '並立助詞') return 'n5-012';
    if (t.p2 === '引用') return 'n4-001';
    if (t.p1 === '接続助詞') return 'cond';   // if/when と: not one of these three
    const nv = nextVerb(T, i, 6), rest = T.slice(i + 1, i + 5).map(x => x.b);
    if (rest.some(b => b === '一緒') || (nv && WITH.has(nv.b))) return 'n5-013';
    if (nv && QUOTE.has(nv.b)) return 'n4-001';
    return null;
  },
  'か': (T, i) => {
    const pv = prevContent(T, i), nx = T[i + 1];
    if (isEnd(T, i)) return 'n5-020';
    if (nx && nx.b === 'どう') return 'n4-004';
    if (pv && pv.p === '名詞' && nx && nx.p === '名詞') return 'n5-021';
    const nv = nextVerb(T, i, 5); if (nv && KNOW.has(nv.b)) return 'n4-004';
    if (pv && ['何','誰','どこ','いつ','なぜ','どう','どれ','どちら','どんな','いくら','いくつ'].includes(pv.b)) return null;
    return null;
  },
  'でも': (T, i) => {
    const rest = T.slice(i + 2, i + 10).map(x => x.s).join('');
    const pv = prevContent(T, i);
    if (pv && ['何','誰','どこ','いつ','どれ','どちら','どんな','いくら'].includes(pv.b)) return 'any';   // question word + でも is its own point
    if (/ませんか|ましょう|ようか|ようよ|たらどう|はどう|ない？|ないか/.test(rest)) return 'n5-031';
    if (/ても|でも/.test(T.slice(i - 1, i + 1).map(x => x.s).join('')) && pv && pv.p === '動詞') return 'other';
    return null;
  },
  'って': (T, i) => isEnd(T, i + 0) ? 'n3-095' : 'n4-104',
  'な': (T, i) => T[i].p === '助詞' && T[i].p1 === '終助詞' ? (prevContent(T, i) && prevContent(T, i).cf === '基本形' && prevContent(T, i).p === '動詞' ? 'n4-015' : 'other') : T[i].p === '助動詞' ? 'n5-073' : null,
  'そうだ': (T, i) => { const t = T[i]; if (t.p2 === '助動詞語幹') return t.p1 === '特殊' ? 'n4-080' : 'n4-079'; const pv = prevContent(T, i); return pv && (pv.cf === '基本形' || pv.s === 'た' || pv.s === 'だ') ? 'n4-080' : 'n4-079'; },
  'らしい': (T, i) => T[i].p === '助動詞' ? 'n4-083' : 'n3-016',
  'ために': (T, i) => { const pv = prevContent(T, i); if (!pv) return null; if (pv.s === 'た' || pv.s === 'だ' || pv.p === '形容詞' || (pv.p === '助動詞' && pv.b === 'ない') || pv.p1 === '形容動詞語幹') return 'n3-061'; if (pv.p === '動詞' && pv.cf === '基本形') return 'n4-054'; return null; },
  'のに': (T, i) => { const rest = T.slice(i + 1, i + 6).map(x => x.b).join(''); if (/使う|必要|便利|いい|良い|かかる|役立つ|役に立つ|十分|足りる|ちょうど|最適|適する|向く|不便/.test(rest)) return 'n3-064'; return isEnd(T, i + 1) ? 'n4-055' : null; },
  'ながら': (T, i) => { const pv = prevContent(T, i), nx = T[i + 1]; if (nx && nx.s === 'も') return 'n2-061'; if (pv && (pv.p1 === '形容動詞語幹' || pv.p === '名詞' || pv.p === '形容詞' || (pv.p === '動詞' && pv.b === 'いる'))) return 'n2-061'; if (pv && pv.p === '動詞') return 'n4-066'; return null; },
  'られる': (T, i) => { const before = T.slice(0, i).some(x => x.p === '助詞' && x.s === 'に' && x.p1 === '格助詞'), after = T.slice(i, i + 4).some(x => x.b === 'ない' || x.b === 'ぬ' || x.s === 'ん'); if (before && !after) return 'n4-029'; if (after && !before) return 'n4-021'; return null; },
  'ている': (T, i, j) => { let v = null; for (let k = i - 1; k >= 0 && k >= i - 3; k--) if (T[k].p === '動詞' || T[k].p1 === 'サ変接続') { v = T[k]; break; } if (v && STATE.has(v.b)) return 'n5-063'; return null; },
};
// which form-key a point belongs to, and the sibling ids
const GROUPS = { 'に': ['n5-004','n5-005','n5-006','n5-007'], 'で': ['n5-009','n5-010','n5-011'], 'と': ['n5-012','n5-013','n4-001'], 'か': ['n5-020','n5-021','n4-004'], 'でも': ['n5-031','n4-006'], 'って': ['n4-104','n3-095'], 'な': ['n5-073','n4-015'], 'そうだ': ['n4-079','n4-080'], 'らしい': ['n4-083','n3-016'], 'ために': ['n4-054','n3-061'], 'のに': ['n4-055','n3-064'], 'ながら': ['n4-066','n2-061'], 'ている': ['n5-061','n5-063'], 'られる': ['n4-029','n4-021'] };
const PARTICLE_GROUPS = new Set(['に','で','と','か','でも','って']);

const atEnd = (T, i) => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '記号') return !/^[、,，]$/.test(T[j].s); if (T[j].p === '助詞' && T[j].p1 === '終助詞') continue; return false; } return true; };
const span = (T, a, b) => [T[a].st, T[b].st + T[b].s.length];
const CUSTOM = {
  'n5-045': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '自立' && T[i].cf === '基本形') return { at: [span(T, i, i)], i0: i, i: i }; return null; },
  'n5-047': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && T[i].b === 'た' && (T[i - 1].p === '動詞' || T[i - 1].p === '形容詞' || T[i - 1].p === '助動詞')) return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
  'n5-071': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '形容詞' && T[i].p1 === '自立') { let j = i; while (j + 1 < T.length && T[j + 1].p === '助動詞' && /^(ない|た|です)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n5-072': (T, F = 0) => { for (let i = Math.max(0, F); i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].p === '助動詞' && T[i + 1].b === 'だ' && T[i + 1].cf !== '体言接続') { let j = i + 1; while (j + 1 < T.length && T[j + 1].p === '助動詞' && /^(ない|た)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; }
    for (let i = Math.max(0, F); i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].s === 'じゃ') { let j = i + 1; while (j + 1 < T.length && /^(ない|なかっ|た)$/.test(T[j + 1].s)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n4-029': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '接尾' && (T[i].b === 'れる' || T[i].b === 'られる') && T[i - 1].p === '動詞') return { at: [span(T, i - 1, i)], i0: i, i: i }; return null; },
  'n4-024': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && (T[i].b === 'う' || T[i].b === 'よう') && T[i - 1].p === '動詞') return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
};
CUSTOM['n4-021'] = CUSTOM['n4-029'];   // potential 〜られる is tagged the same; the rule below splits them
// the first word of the match must be the right kind of particle for these points
const CASE = t => t.p === '助詞' && t.p1 === '格助詞';
const REQ = { 'n5-002': CASE, 'n5-003': CASE, 'n5-004': CASE, 'n5-005': CASE, 'n5-006': CASE, 'n5-007': CASE, 'n5-008': CASE, 'n5-009': CASE, 'n5-010': CASE, 'n5-011': CASE, 'n5-016': CASE,
  'n5-015': t => t.p1 === '連体化', 'n4-079': t => t.p2 === '助動詞語幹', 'n4-080': t => t.p2 === '助動詞語幹',
  'n3-016': t => !/^(素晴らしい|すばらしい|珍しい|めずらしい|いやらしい|嫌らしい|かわいらしい|可愛らしい|愛らしい|憎らしい|わざとらしい|汚らしい|馬鹿らしい|ばからしい|あほらしい|しおらしい|みすぼらしい|もっともらしい|ずうずうしい)$/.test(t.b), 'n4-002': t => t.p === '名詞' && t.p1 === '非自立', 'n5-019': t => t.p1 === '並立助詞', 'n5-013': t => t.p1 === '格助詞' };

  const groupOf = {}; for (const [k, ids] of Object.entries(GROUPS)) for (const id of ids) groupOf[id] = k;
  const PTS = (root.JLS_GDATA || []).map(r => ({ id: r[0], lv: r[1], cat: r[2], p: r[3], m: r[4], nj: r[5], q: r[6], forms: r[7].map(f => f.map(x => ({ s: x[0], att: !!x[1] }))), particle: !!r[8], question: !!r[9] }));
  const byId = new Map(PTS.map(g => [g.id, g]));
  // a quick filter: a point can only match where the first letter of one of its forms shows up (as written, as a dictionary form, or as a reading)
  const firstChars = g => { const out = new Set(); for (const f of g.forms) { const s = f[0].s; for (const v of [s, ...variants(s)]) out.add(v[0]); } for (const [k, v] of Object.entries(ALIAS)) for (const c of out) if (v[0] === c) out.add(k[0]); return out; };
  const FC = new Map(PTS.map(g => [g.id, firstChars(g)]));
  const END = /[。！？!?\n]/, DEFAULT = { 'ている': 'n5-061' };
  // T: tokens {s, b, p, p1, p2, cf, r, st}; text: the same text. Returns [{id, segs: [[a, b], ...]}], every place a point is used.
  function find(T, text) {
    if (!T.length) return [];
    const have = new Set(); for (const t of T) { for (const x of [t.s, t.b, hira(t.r)]) if (x) for (const c of x) have.add(c); }
    const out = [], seen = new Set();
    const crossesEnd = at => END.test(text.slice(at[0][0], at[at.length - 1][1]).slice(0, -1));
    for (const g of PTS) {
      const custom = CUSTOM[g.id];
      if (!custom && ![...FC.get(g.id)].some(c => have.has(c))) continue;
      const grp = groupOf[g.id], rule = grp && R[grp];
      for (const pieces of (custom ? [null] : g.forms)) {
        for (let F = 0, guard = 0; F < T.length && guard < 400; guard++) {
          const m = custom ? custom(T, F) : matchForm(T, pieces, g.particle, F);
          if (!m) break;
          F = m.i0 + 1;
          if (REQ[g.id] && !REQ[g.id](T[m.i0])) continue;
          if (g.question && !atEnd(T, m.i)) continue;
          if (crossesEnd(m.at)) continue;
          if (rule) {   // a form shared by several points: show it only when the rule clearly picks this one
            const lab = rule(T, m.i0, m.i) || DEFAULT[grp] || null;
            if (lab !== g.id) continue;
          }
          const t0 = T[m.i0], one = m.at.length === 1 && m.at[0][1] - m.at[0][0] === 1;   // the match is one letter
          if (one && !/^(助詞|助動詞)$/.test(t0.p)) continue;                                  // a one-letter match is a particle or an ending, never part of a word
          if (one && g.cat !== 'Particle' && t0.p === '助詞' && /^(格助詞|並立助詞|係助詞|連体化)$/.test(t0.p1)) continue;   // case, listing, topic and possessive particles belong to the particle points
          const key = g.id + '@' + m.at[0][0]; if (seen.has(key)) continue; seen.add(key);
          out.push({ id: g.id, segs: m.at.map(x => [x[0], x[1]]) });
        }
      }
    }
    // a point inside a longer one (the て of てしまう, the の and で of ので) is part of that one
    const span = o => [o.segs[0][0], o.segs[o.segs.length - 1][1]], size = o => o.segs.reduce((n, x) => n + x[1] - x[0], 0);
    const keep = out.filter(o => { const [a, b] = span(o), n = size(o); return !out.some(q => q !== o && size(q) > n && span(q)[0] <= a && span(q)[1] >= b && o.segs.every(([x, y]) => q.segs.some(([u, v]) => u <= x && v >= y))); });
    return keep.sort((a, b) => a.segs[0][0] - b.segs[0][0] || (b.segs[b.segs.length - 1][1] - b.segs[0][0]) - (a.segs[a.segs.length - 1][1] - a.segs[0][0]));
  }
  root.JLSG = { find, byId, PTS };
})(typeof self !== "undefined" ? self : this);
