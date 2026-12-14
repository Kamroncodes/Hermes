// Match every grammar point against the bundled Tatoeba sentences by words (kuromoji), not by spelling.
const fs = require('fs'), path = require('path');
// In this source package only the grammar index is needed (the example sentences are used by the app's own build, not the extension's).
const E = { v: [] };
const G = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../input/grammar.json')));
const plainOf = t => String(t).replace(/\{([^|}]+)\|[^}]*\}/g, '$1');
const hira = s => String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const CONJ = new Set(['動詞', '形容詞', '助動詞']);
// the sentences in the same order the app sees them: groups in order, first time each sentence appears
const SENTS = []; { const seen = new Set(); for (const grp of E.v) for (const s of grp) if (!seen.has(s[0])) { seen.add(s[0]); SENTS.push(s[0]); } }

// ---------- forms of a point: pieces in order; "att" = the piece hangs on the word before it (written with 〜) ----------
function formsOf(g) { return formsOfText(g.p); }
// a point's casual spellings that are found by spelling: [{pieces, alt}] (the ones with a rule are found by casual.js)
function altFormsOf(g) { const len = x => x.pieces.reduce((n, p) => n + p.s.length, 0); return (g.alt || []).flatMap((a, k) => a.rule ? [] : formsOfText(a.s + (a.m ? ' / ' + a.m : '')).map(pieces => ({ pieces, alt: k })))   /* m: extra spellings only the matcher needs (ちゃっ of ちゃった) */.sort((x, y) => len(y) - len(x)); }   // longest first: ちゃった before ちゃっ
function formsOfText(p) {
  const base = p.replace(/\s*[(（][^)）]*[)）]\s*/g, ' ');
  return base.split(/[/／]/).map(f => {
    f = f.replace(/~/g, '〜').replace(/[?？]/g, '').replace(/[A-Za-z][A-Za-z\- ]*:?|[+＋]/g, '〜').replace(/^[\s〜]*〜/, '〜').trim();
    if (!/[぀-ヿ一-鿿]/.test(f)) return []; const out = []; let att = false;
    for (const bit of f.split(/(〜|\s+)/)) { if (bit === '〜') { att = true; continue; } if (!bit || /^\s+$/.test(bit)) { if (bit) att = false; continue; } out.push({ s: bit, att }); att = false; }
    return out;
  }).filter(x => x.length);
}
// kanji that grammar points usually write in kana: 後で / あとで, 事 / こと …
const ALIAS = { '後': 'あと', '前': 'まえ', '事': 'こと', '時': 'とき', '為': 'ため', '所': 'ところ', '物': 'もの', '方': 'ほう', '様': 'よう', '頃': 'ごろ', '内': 'うち', '中': 'なか', '通り': 'とおり', '筈': 'はず', '訳': 'わけ', '位': 'くらい', '程': 'ほど', '迄': 'まで', '毎': 'ごと', '度': 'たび', '間': 'あいだ', '上': 'うえ', '共': 'とも', '出来る': 'できる', '居る': 'いる', '有る': 'ある', '無い': 'ない', '良い': 'よい', '下さい': 'ください', '後で': 'あとで' };
const variants = s => { const v = [s]; if (s[0] === 'て') v.push('で' + s.slice(1)); if (s[0] === 'た') v.push('だ' + s.slice(1)); return v; };

// does piece P start exactly at token i (or, for attached pieces, partway into a conjugating word at i)? returns [startChar, endChar, lastToken] or null
function pieceAt(T, i, P, att, mustParticle) {
  const t0 = T[i];
  for (const v of variants(P)) {
    // where inside token i the piece may start
    const starts = [0];
    if (att && CONJ.has(t0.p)) for (let k = 1; k < t0.s.length; k++) starts.push(k);
    for (const k of starts) {
      if (k === 0 && mustParticle && t0.p !== '助詞') continue;
      let acc = '';
      for (let j = i; j < T.length && j < i + 8; j++) {
        const t = T[j], piece = j === i ? t.s.slice(k) : t.s, bpiece = j === i ? null : t.b;
        const reached = acc + piece;
        if (reached === v) return [t0.st + k, t.st + t.s.length, j];
        if (bpiece && CONJ.has(t.p) && acc + bpiece === v) return [t0.st + k, t.st + t.s.length, j];
        // kana piece vs a kanji-written word: compare readings (前に / まえに), or the usual kana spelling (後で / あとで)
        const alt = [hira(t.r), ALIAS[t.s], ALIAS[t.b]].filter(x => x && /[一-鿿]/.test(t.s) && !/[一-鿿]/.test(v));
        if (alt.some(a => acc + a === v)) return [t0.st + k, t.st + t.s.length, j];
        const go = alt.find(a => v.startsWith(acc + a));
        if (!v.startsWith(reached) && !go) break;
        acc = v.startsWith(reached) ? reached : acc + go;
      }
    }
  }
  return null;
}
function matchForm(T, pieces, isParticle) {   // all pieces, in order, close together; returns [[a,b],...] and the token index of the first piece
  for (let i = 0; i < T.length; i++) {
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
module.exports = { formsOf, altFormsOf, matchForm, SENTS, E, G, plainOf, hira, CONJ };
