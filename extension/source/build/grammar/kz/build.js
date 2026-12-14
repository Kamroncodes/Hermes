const fs = require('fs');
const { formsOf, altFormsOf, matchForm, SENTS, E, G, plainOf } = require('./match.js');
const { CASUAL_RULES, CASUAL_REQ, altOk } = require('./casual.js');
const { R, GROUPS, PARTICLE_GROUPS } = require('./senses.js');
const atEnd = (T, i) => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '記号') return !/^[、,，]$/.test(T[j].s); if (T[j].p === '助詞' && T[j].p1 === '終助詞') continue; return false; } return true; };
const TOK = JSON.parse(fs.readFileSync(__dirname + '/tok.json'));
const EN = new Map(); for (const grp of E.v) for (const [jp, en] of grp) if (!EN.has(jp)) EN.set(jp, en);
// broad verb and adjective forms: match by the words' tags, not by spelling
const span = (T, a, b) => [T[a].st, T[b].st + T[b].s.length];
const CUSTOM = {
  'n5-045': T => { for (let i = 0; i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '自立' && T[i].cf === '基本形') return { at: [span(T, i, i)], i0: i, i: i }; return null; },
  'n5-047': T => { for (let i = 1; i < T.length; i++) if (T[i].p === '助動詞' && T[i].b === 'た' && (T[i - 1].p === '動詞' || T[i - 1].p === '形容詞' || T[i - 1].p === '助動詞')) return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
  'n5-071': T => { for (let i = 0; i < T.length; i++) if (T[i].p === '形容詞' && T[i].p1 === '自立') { let j = i; while (j + 1 < T.length && T[j + 1].p === '助動詞' && /^(ない|た|です)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n5-072': T => { for (let i = 0; i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].p === '助動詞' && T[i + 1].b === 'だ' && T[i + 1].cf !== '体言接続') { let j = i + 1; while (j + 1 < T.length && T[j + 1].p === '助動詞' && /^(ない|た)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; }
    for (let i = 0; i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].s === 'じゃ') { let j = i + 1; while (j + 1 < T.length && /^(ない|なかっ|た)$/.test(T[j + 1].s)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n4-029': T => { for (let i = 1; i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '接尾' && (T[i].b === 'れる' || T[i].b === 'られる') && T[i - 1].p === '動詞') return { at: [span(T, i - 1, i)], i0: i, i: i }; return null; },
  'n4-024': T => { for (let i = 1; i < T.length; i++) if (T[i].p === '助動詞' && (T[i].b === 'う' || T[i].b === 'よう') && T[i - 1].p === '動詞') return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
};
CUSTOM['n4-021'] = CUSTOM['n4-029'];   // potential 〜られる is tagged the same; the rule below splits them
const groupOf = {}; for (const [k, ids] of Object.entries(GROUPS)) for (const id of ids) groupOf[id] = k;
const KEEP = 40, out = {}, stats = [];
// the first word of the match must be the right kind of particle for these points
const CASE = t => t.p === '助詞' && t.p1 === '格助詞';
const REQ = { 'n5-002': CASE, 'n5-003': CASE, 'n5-004': CASE, 'n5-005': CASE, 'n5-006': CASE, 'n5-007': CASE, 'n5-008': CASE, 'n5-009': CASE, 'n5-010': CASE, 'n5-011': CASE, 'n5-016': CASE,
  'n5-015': t => t.p1 === '連体化', 'n4-079': t => t.p2 === '助動詞語幹', 'n4-080': t => t.p2 === '助動詞語幹',
  'n3-016': t => !/^(素晴らしい|すばらしい|珍しい|めずらしい|いやらしい|嫌らしい|かわいらしい|可愛らしい|愛らしい|憎らしい|わざとらしい|汚らしい|馬鹿らしい|ばからしい|あほらしい|しおらしい|みすぼらしい|もっともらしい|ずうずうしい)$/.test(t.b), 'n4-002': t => t.p === '名詞' && t.p1 === '非自立', 'n5-019': t => t.p1 === '並立助詞', 'n5-013': t => t.p1 === '格助詞' };
for (const g of G) {
  const core = formsOf(g), altL = altFormsOf(g), alts = altL.map(x => x.pieces), altEnd = altL.map(x => !!(g.alt[x.alt] || {}).end), forms = g.rx ? [] : [...core, ...alts], rules = [...new Set((g.alt || []).map(a => a.rule).filter(Boolean))].filter(r => CASUAL_RULES[r]).map(r => { const sp = new Set(g.alt.filter(a => a.rule === r).flatMap(a => a.s.split(/[/／]/).map(x => x.replace(/[〜\s]/g, '')).filter(Boolean))); return T => CASUAL_RULES[r](T, 0, sp); });
  if (!forms.length && !rules.length) { out[g.id] = [0, []]; stats.push([g.id, g.p, 0, 0]); continue; }
  const isParticle = g.cat === 'Particle' && !REQ[g.id] && core.every(f => f.length === 1 && !f[0].att && [...f[0].s].length === 1);   // single-letter particles (は, が, に…) must really be particles
  const grp = groupOf[g.id], rule = grp && R[grp];
  const hits = [];
  SENTS.forEach((jp, si) => {
    const T = TOK[si];
    for (const rf of rules) { const m = rf(T); if (m) { hits.push([si, plainOf(jp).length, m.at, true]); return; } }
    for (const pieces of (CUSTOM[g.id] ? [null] : forms)) {
      const m = CUSTOM[g.id] ? CUSTOM[g.id](T) : matchForm(T, pieces, isParticle);
      if (!m) continue;
      if (REQ[g.id] && !REQ[g.id](T[m.i0])) continue;
      if (CASUAL_REQ[g.id] && !CASUAL_REQ[g.id](T, m.i0)) continue;
      const ai = alts.indexOf(pieces);
      if (ai >= 0 && (!altOk(T, m, plainOf(jp), pieces, g.cat) || (altEnd[ai] && !atEnd(T, m.i)))) continue;   // casual spellings: written exactly so; 〜ないと only at the end
      if (/[?？]/.test(g.p) && !atEnd(T, m.i)) continue;   // 〜の? / 〜たら?: only at the end of a question
      let sure = false;
      if (rule) {
        let lab = rule(T, m.i0, m.i); sure = lab === g.id;
        if (lab && lab !== g.id && GROUPS[grp].includes(lab)) return;          // clearly another meaning of the same form: leave it out
        if (lab && !GROUPS[grp].includes(lab) && lab !== null && grp !== 'ている') { if (lab === 'cond' || lab === 'any' || lab === 'other') return; }
      }
      hits.push([si, plainOf(jp).length, m.at, sure]); return;
    }
  });
  const key = h => (h[3] ? 0 : 1000) + (h[1] < 9 ? 200 + h[1] : h[1]);   // sentences a rule placed in this meaning first; very short fragments (often proverbs) last
  hits.sort((a, b) => key(a) - key(b));
  out[g.id] = [hits.length, hits.slice(0, KEEP).map(([si, , at]) => [si, ...at.flat()])];
  stats.push([g.id, g.p, hits.length]);
}
const caution = Object.entries(GROUPS).flatMap(([k, ids]) => ids.map(id => [id, PARTICLE_GROUPS.has(k) ? 'p' : 'm']));
fs.writeFileSync(__dirname + '/gex.json', JSON.stringify({ v: 1, n: SENTS.length, m: out, c: Object.fromEntries(caution) }));
fs.writeFileSync(__dirname + '/stats.json', JSON.stringify(stats));
const bucket = n => n === 0 ? 'none' : n < 5 ? '1-4' : n <= 200 ? '5-200' : '>200';
const c = {}; stats.forEach(s => { c[bucket(s[2])] = (c[bucket(s[2])] || 0) + 1; }); console.log('buckets', c, 'file KB', Math.round(fs.statSync(__dirname + '/gex.json').size / 1024));
const show = (id, k = 6) => { const [n, list] = out[id]; const g = G.find(x => x.id === id); console.log(`\n${id} ${g.p}: ${n}`); list.slice(0, k).forEach(([si, ...at]) => { const p = plainOf(SENTS[si]); let s = '', last = 0; for (let x = 0; x < at.length; x += 2) { s += p.slice(last, at[x]) + '【' + p.slice(at[x], at[x + 1]) + '】'; last = at[x + 1]; } console.log('  ', s + p.slice(last)); }); };
for (const id of process.argv.slice(2)) show(id);
