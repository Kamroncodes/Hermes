// Builds the extension's grammar files from the app's grammar index and the matcher used for the example sentences (kz/).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../..'), KZ = __dirname + '/kz', OUT = ROOT + '/extension';
const { formsOf, altFormsOf } = require(KZ + '/match.js');
const casualSrc = fs.readFileSync(KZ + '/casual.js', 'utf8').replace(/^if \(typeof module[^\n]*\n/m, '');
const G = JSON.parse(fs.readFileSync(ROOT + '/input/grammar.json'));
const mt = fs.readFileSync(KZ + '/match.js', 'utf8'), bd = fs.readFileSync(KZ + '/build.js', 'utf8'), sn = fs.readFileSync(KZ + '/senses.js', 'utf8');
const cut = (src, a, b) => { const i = src.indexOf(a); if (i < 0) throw new Error('missing ' + a); const j = b ? src.indexOf(b, i) : src.length; if (j < 0) throw new Error('missing ' + b); return src.slice(i, j); };
// matcher core: readings, aliases, pieceAt, matchForm (now with a start index)
let core = cut(mt, 'const hira =', 'module.exports');
core = core.replace(/^\/\/ the sentences in the same order[^\n]*\n[^\n]*\n/m, '');
core = core.replace('function matchForm(T, pieces, isParticle) {', 'function matchForm(T, pieces, isParticle, F = 0) {').replace('for (let i = 0; i < T.length; i++) {\n    const first', 'for (let i = F; i < T.length; i++) {\n    const first');
core = cut(core, 'const hira =').replace(/\/\/ ---------- forms of a point[\s\S]*?\n}\n/, '');   // forms are precomputed into the data file
core = core.replace('if (att && CONJ.has(t0.p)) for (let k = 1; k < t0.s.length; k++) starts.push(k);', '').replace('const alt = [hira(t.r), ALIAS[t.s], ALIAS[t.b]]', "const alt = [t.p === '名詞' ? hira(t.r) : '', ALIAS[t.s], ALIAS[t.b]]");
if (core.includes('starts.push(k)') || !core.includes("t.p === '名詞' ? hira")) throw new Error('page strictness patch failed');
if (!core.includes('F = 0') || !core.includes('let i = F;')) throw new Error('matchForm patch failed');
// meaning rules for points that share a form
let senses = cut(sn, '// Rules for points', 'module.exports');
// broad verb forms, particle checks, question endings
let rules = cut(bd, 'const atEnd =', 'const TOK =') + cut(bd, 'const span =', 'const groupOf') + cut(bd, '// the first word of the match must be', 'for (const g of G)');
rules = rules.replace(/T => \{ for \(let i = 0;/g, '(T, F = 0) => { for (let i = Math.max(0, F);').replace(/T => \{ for \(let i = 1;/g, '(T, F = 0) => { for (let i = Math.max(1, F);').replace(/T => \{ for \(let i = 0; i \+ 1/g, '(T, F = 0) => { for (let i = Math.max(0, F); i + 1');
rules = rules.replace(/for \(let i = 0; i \+ 1 < T\.length; i\+\+\) if \(T\[i\]\.p1 === '形容動詞語幹' && T\[i \+ 1\]\.s === 'じゃ'\)/, "for (let i = Math.max(0, F); i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].s === 'じゃ')");
rules = rules.replace("const KEEP = 40, out = {}, stats = [];\n", '');
if ((rules.match(/F = 0/g) || []).length < 6) throw new Error('custom rule patch failed: ' + (rules.match(/F = 0/g) || []).length);
const gihClean = x => x.replace(/[〜~]/g, ' ').replace(/[A-Za-z][A-Za-z\- ]*|[+＋:\-]/g, ' ').replace(/\s+/g, ' ').trim();
const gihForms = g => { const base = g.p.replace(/\s*[(（].*?[)）]\s*/g, ' '), latin = /[A-Za-z]/.test(base); return [...new Set(base.split(/[/／]/).map(gihClean).filter(q => /[぀-ヿ一-鿿]/.test(q) && !(latin && q.replace(/\s/g, '').length < 2)))]; };
// the data: one row per point
const REQ_IDS = new Set((rules.match(/'(n\d-\d+)':/g) || []).map(x => x.slice(1, -2)));
const pts = G.map(g => {
  let fl = formsOf(g);
  if (fl.length > 1) { const lead = fl[0][fl[0].length - 1].s; fl = fl.map((f, k) => k && f.length === 1 && [...f[0].s].length === 1 && lead.length > 1 && /[にへをでがと]$/.test(lead) ? [...fl[0].slice(0, -1), { s: lead.slice(0, -1) + f[0].s, att: fl[0][fl[0].length - 1].att }] : f); }
  const forms = fl.map(f => f.map(p => [p.s, p.att ? 1 : 0]));
  const isParticle = g.cat === 'Particle' && !REQ_IDS.has(g.id) && forms.length && forms.every(f => f.length === 1 && !f[0][1] && [...f[0][0]].length === 1);
  const alts = (g.alt || []).map(a => [a.s, a.n, a.end ? 1 : 0, a.rule || '']), altForms = altFormsOf(g).map(x => [x.pieces.map(p => [p.s, p.att ? 1 : 0]), x.alt]);
  return [g.id, g.lv, g.cat, g.p, g.m, g.nj || [], (gihForms(g)[0] || g.p).replace(/\s+/g, ''), g.rx ? [] : forms, isParticle ? 1 : 0, /[?？]/.test(g.p) ? 1 : 0, alts, altForms, g.rx ? 1 : 0, g.was || [], g.list === 'vocab' ? 1 : 0];
});
// Hermes' combined vocab cards (Fillers, Reactions): the forms each covers, and the flashcards that create them
const vg = JSON.parse(fs.readFileSync(ROOT + '/input/vgroups.json', 'utf8'));
fs.writeFileSync(OUT + '/grammar-data.js', '// The grammar index from Hermes (Japanese Study App): id, level, category, pattern, meaning, 文型バンク headwords, search query, forms, flags.\nself.JLS_GDATA = ' + JSON.stringify(pts) + ';\n' + 'self.JLS_VGROUPS = ' + JSON.stringify(vg) + ';\n');
const body = `// Finds the grammar points of the index in a run of tokens (kuromoji), the same way Hermes found its example sentences.
(function (root) {
  "use strict";
${core}
${senses}
${rules}
${casualSrc}
  const groupOf = {}; for (const [k, ids] of Object.entries(GROUPS)) for (const id of ids) groupOf[id] = k;
  const piecesOf = f => f.map(x => ({ s: x[0], att: !!x[1] }));
  const PTS = (root.JLS_GDATA || []).map(r => { const alt = (r[10] || []).map(a => ({ s: a[0], n: a[1], end: !!a[2], rule: a[3] || '' })); return { id: r[0], lv: r[1], cat: r[2], p: r[3], m: r[4], nj: r[5], q: r[6], forms: r[7].map(piecesOf), particle: !!r[8], question: !!r[9], alt, altForms: (r[11] || []).map(x => [piecesOf(x[0]), x[1]]), rx: !!r[12], was: r[13] || [], vocabOnly: !!r[14], rules: [...new Set(alt.map(a => a.rule).filter(Boolean))] }; });
  const byId = new Map(PTS.map(g => [g.id, g])); for (const g of PTS) for (const o of g.was) if (!byId.has(o)) byId.set(o, g);   // old ids of cards that were folded into this one
  // a quick filter: a point can only match where the first letter of one of its forms shows up (as written, as a dictionary form, or as a reading)
  const firstChars = g => { const out = new Set(); for (const f of [...g.forms, ...g.altForms.map(x => x[0])]) { const s = f[0].s; for (const v of [s, ...variants(s)]) out.add(v[0]); } for (const [k, v] of Object.entries(ALIAS)) for (const c of out) if (v[0] === c) out.add(k[0]); return out; };
  const FC = new Map(PTS.map(g => [g.id, firstChars(g)]));
  const END = /[。！？!?\\n]/, DEFAULT = { 'ている': 'n5-061' };
  // T: tokens {s, b, p, p1, p2, cf, r, st}; text: the same text. Returns [{id, segs: [[a, b], ...]}], every place a point is used.
  function find(T, text, opt) {
    if (!T.length) return [];
    const have = new Set(); for (const t of T) { for (const x of [t.s, t.b, hira(t.r)]) if (x) for (const c of x) have.add(c); }
    const out = [], seen = new Set();
    const crossesEnd = at => END.test(text.slice(at[0][0], at[at.length - 1][1]).slice(0, -1));
    const matched = m => text.slice(m.at[0][0], m.at[m.at.length - 1][1]);
    for (const g of PTS) {
      for (const rn of g.rules) {   // casual speech found by word tags (ねえ for ない, fillers, じゃ …)
        const rf = CASUAL_RULES[rn]; if (!rf) continue;
        const sp = new Set(g.alt.filter(a => a.rule === rn).flatMap(a => a.s.split(/[/／]/).map(x => x.replace(/〜/g, '').trim()).filter(Boolean)));
        for (let F = 0, guard = 0; F < T.length && guard < 400; guard++) {
          const m = rf(T, F, sp); if (!m) break; F = m.i0 + 1;
          if (crossesEnd(m.at)) continue;
          const key = g.id + '@' + m.at[0][0]; if (seen.has(key)) continue; seen.add(key);
          out.push({ id: g.id, segs: m.at.map(x => [x[0], x[1]]), alt: altPick(g.alt, g.alt.findIndex(a => a.rule === rn), matched(m)), rule: 1 });
        }
      }
      if (g.rx) continue;
      const custom = CUSTOM[g.id];
      if (!custom && ![...FC.get(g.id)].some(c => have.has(c))) continue;
      const grp = groupOf[g.id], rule = grp && R[grp];
      for (const [pieces, ak] of (custom ? [[null, -1]] : [...g.forms.map(f => [f, -1]), ...g.altForms])) {
        for (let F = 0, guard = 0; F < T.length && guard < 400; guard++) {
          const m = custom ? custom(T, F) : matchForm(T, pieces, g.particle, F);
          if (!m) break;
          F = m.i0 + 1;
          if (ak >= 0 && g.alt[ak].end && !atEnd(T, m.i)) continue;   // 〜ないと as "have to" only at the end
          if (ak >= 0 && !altOk(T, m, text, pieces, g.cat)) continue;   // casual spellings: written exactly so
          if (REQ[g.id] && !REQ[g.id](T[m.i0])) continue;
          if (CASUAL_REQ[g.id] && !CASUAL_REQ[g.id](T, m.i0)) continue;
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
          out.push({ id: g.id, segs: m.at.map(x => [x[0], x[1]]), alt: ak >= 0 ? altPick(g.alt, ak, matched(m)) : -1 });
        }
      }
    }
    // where a word-tag rule found casual speech (なんか the filler, だって the excuse), another point on exactly the same letters is a misreading
    const ruled = new Set(out.filter(o => o.rule).map(o => JSON.stringify(o.segs)));
    for (let k = out.length - 1; k >= 0; k--) if (!out[k].rule && ruled.has(JSON.stringify(out[k].segs))) out.splice(k, 1);
    // a point inside a longer one (the て of てしまう, the の and で of ので) is part of that one
    const span = o => [o.segs[0][0], o.segs[o.segs.length - 1][1]], size = o => o.segs.reduce((n, x) => n + x[1] - x[0], 0);
    // a vocab-only point (Fillers) has done its job above (keeping えーと and the filler あの from being misread); the word itself is your Fillers vocab card
    for (let k = out.length - 1; k >= 0; k--) if (!(opt && opt.keepVocab) && byId.get(out[k].id) && byId.get(out[k].id).vocabOnly) out.splice(k, 1);   // tests pass keepVocab to see them
    const keep = out.filter(o => { const [a, b] = span(o), n = size(o); return !out.some(q => q !== o && size(q) > n && span(q)[0] <= a && span(q)[1] >= b && o.segs.every(([x, y]) => q.segs.some(([u, v]) => u <= x && v >= y))); });
    return keep.sort((a, b) => a.segs[0][0] - b.segs[0][0] || (b.segs[b.segs.length - 1][1] - b.segs[0][0]) - (a.segs[a.segs.length - 1][1] - a.segs[0][0]));
  }
  root.JLSG = { find, byId, PTS };
})(typeof self !== "undefined" ? self : this);
`;
fs.writeFileSync(OUT + '/grammar.js', body);
console.log('points', pts.length, 'data KB', Math.round(fs.statSync(OUT + '/grammar-data.js').size / 1024), 'code KB', Math.round(body.length / 1024));
