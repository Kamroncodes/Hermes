global.self = global; const E='/tmp/claude-0/-home-claude/47f31cfd-989b-5edf-8465-1d3e0de27838/scratchpad/ext/';
require(E+'grammar-data.js'); require(E+'grammar.js'); const fs=require('fs');
const clean = s => s.replace(/\n/g,' ').replace(/[（(【［\[〈《][^）)】］\]〉》]{0,30}[）)】］\]〉》]/g,' ');
require('/tmp/claude-0/-home-claude/47f31cfd-989b-5edf-8465-1d3e0de27838/scratchpad/kz/kz.js')().then(tk => {
  const res = {};
  for (const show of ['he','mha']) {
    const lines = JSON.parse(fs.readFileSync('/tmp/claude-0/subs_'+show+'.json','utf8')); const out=[];
    for (const ln of lines) { const s = clean(ln).trim(); if (!s) continue;
      const toks = tk.tokenize(s); const T = toks.map(x => ({ s: x.surface_form, p: x.pos, p1: x.pos_detail_1, p2: x.pos_detail_2, b: x.basic_form, cf: x.conjugated_form, r: x.reading || '', st: x.word_position - 1 }));
      let f=[]; try { f = JLSG.find(T, s); } catch(e) { f=[{err:String(e)}]; }
      out.push({ s, toks: toks.map(x=>x.surface_form+'/'+x.pos+(x.pos_detail_1&&x.pos_detail_1!=='*'?'.'+x.pos_detail_1:'')+'|'+x.basic_form), f: f.map(o=>o.err?o:({id:o.id, p:JLSG.byId.get(o.id).p, lv:JLSG.byId.get(o.id).lv, at:o.segs.map(([a,b])=>s.slice(a,b)).join('…'), segs:o.segs, alt:o.alt})) }); }
    res[show]=out; }
  fs.writeFileSync('res.json', JSON.stringify(res));
  for (const k in res) { const n=res[k].length, m=res[k].reduce((a,x)=>a+x.f.length,0); console.log(k,'lines',n,'matches',m,'lines with any',res[k].filter(x=>x.f.length).length, 'errs', res[k].filter(x=>x.f.some(y=>y.err)).length); }
});
