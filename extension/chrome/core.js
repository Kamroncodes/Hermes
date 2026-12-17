// Pure logic: indexing the tracker export, word matching, furigana alignment, stats.
(function (root) {
  const KANJI_RE = /[㐀-䶿一-鿿々]/;
  const RUNS_RE = /[㐀-䶿一-鿿々]+|[^㐀-䶿一-鿿々]+/g;
  const RANK = { "not-started": 0, discovered: 1, studying: 2, learned: 3 };
  // Vocabulary has a 0-10 stage: 1-3 Discovering, 4-6 Studying, 7-9 Learning, 10 Mastered (the kanji flashcards use the same 10 steps since app 0.00.06.000). Older exports only have a status.
  const STAGE_FROM_STATUS = { "not-started": 0, discovered: 1, studying: 4, learned: 7 };
  const stageOf = v => Number.isInteger(v.stage) ? Math.max(0, Math.min(10, v.stage)) : (STAGE_FROM_STATUS[v.status] || 0);
  const bandOf = n => n >= 10 ? "mastered" : n >= 7 ? "learned" : n >= 4 ? "studying" : n >= 1 ? "discovered" : "not-started";

  const hira = s => (s || "").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function buildIndex(data) {
    const kj = new Map(), kn = new Map(), kanji = new Map(), info = new Map(), stg = new Map();
    const put = (m, k, st, v) => { if (!k || !st) return; const o = m.get(k); if (o === undefined || RANK[st] > RANK[o]) { m.set(k, st); if (v) info.set(k, v); } };
    const putV = (m, k, v) => { const g = stageOf(v), o = stg.get(k); if (o === undefined || g > o) { stg.set(k, g); m.set(k, bandOf(g)); info.set(k, v); } };
    const addForm = (raw, v) => {
      if (!raw || typeof raw !== "string") return;
      const forms = new Set([raw.trim(), raw.replace(/[()（）]/g, "").trim()]);
      for (const f of forms) {
        if (!f) continue;
        const m = KANJI_RE.test(f) ? kj : kn;
        putV(m, f, v);
        if (f.length > 2 && f.endsWith("する")) putV(m, f.slice(0, -2), v);
      }
    };
    for (const v of (data && Array.isArray(data.vocab) && data.vocab) || []) if (v && typeof v === "object") { addForm(v.kanji, v); addForm(v.hiragana, v); }
    // Hermes' combined vocab cards (Fillers, Reactions): the card's stage colours every form it covers, unless you have a card of your own for that word
    const VG = (typeof self !== "undefined" && self.JLS_VGROUPS) || { groups: {}, deck: {} };
    for (const v of (data && Array.isArray(data.vocab) && data.vocab) || []) {
      if (!v || typeof v !== "object") continue;
      const gk = (typeof v.group === "string" && VG.groups[v.group]) ? v.group : VG.deck[v.srsId];
      const grp = gk && VG.groups[gk]; if (!grp || v.kanji || v.hiragana !== grp.forms[0]) continue;
      const row = { ...v, meaning: grp.name + ": " + (v.meaning || "") };
      for (const f of grp.forms) if (f !== v.hiragana && !kn.has(f)) putV(kn, f, row);
    }
    for (const k of (data && Array.isArray(data.kanji) && data.kanji) || []) if (k && typeof k.kanji === "string" && k.kanji.trim()) { const c = k.kanji.trim(), g = stageOf(k), o = kanji.get(c); if (o === undefined || g > o) kanji.set(c, g); }   // kanji have the same 0-9 stage
    return { kj, kn, kanji, info, stg };
  }

  function lookup(idx, key) { return (KANJI_RE.test(key) ? idx.kj : idx.kn).get(key); }

  const FUNC = new Set(["助詞", "助動詞", "記号"]);
  function countable(t) {
    switch (t.p) {
      case "名詞": return ["一般", "サ変接続", "形容動詞語幹", "副詞可能"].includes(t.d)
        || (t.d === "固有名詞" && /^[\u3041-\u3096ー]+$/.test(t.s) && t.l > 0);   // みどり, a name in kuromoji, is 緑 in kana text
      case "動詞": return t.d === "自立" && t.b !== "する";
      case "形容詞": return t.d === "自立";
      case "副詞": return true;
      default: return false;
    }
  }

  // Split a token into [{t, r?}] so only kanji runs that contain an unknown kanji get a reading.
  function rubyParts(surface, reading, kanjiKnown) {
    if (!KANJI_RE.test(surface)) return [{ t: surface }];
    if (!reading || reading === "*") return [{ t: surface }];
    const rd = hira(reading);
    const runs = surface.match(RUNS_RE);
    const runKnown = run => [...run].every(ch => ch === "々" || kanjiKnown(ch));
    const re = new RegExp("^" + runs.map(r => KANJI_RE.test(r[0]) ? "(.+?)" : esc(hira(r))).join("") + "$");
    const m = re.exec(rd);
    if (!m) {
      const all = [...surface].filter(c => KANJI_RE.test(c)).every(c => c === "々" || kanjiKnown(c));
      return all ? [{ t: surface }] : [{ t: surface, r: rd }];
    }
    let gi = 1; const out = [];
    for (const run of runs) {
      if (KANJI_RE.test(run[0])) { const r = m[gi++]; out.push(runKnown(run) ? { t: run } : { t: run, r }); }
      else out.push({ t: run });
    }
    return out;
  }

  // A page can split a word across elements (<span>帰</span>って, お<b>父</b>さん), so each text node is tokenized together with a few
  // characters of its neighbours. This keeps only the tokens that fall inside the node [lo, hi). A token that crosses the edge is cut
  // into plain pieces; a piece gets furigana only when its whole kanji run is inside this node.
  function clipTokens(tokens, lo, hi) {
    const out = []; let pos = 0;
    for (const t of tokens) {
      const a = pos, b = pos + t.s.length; pos = b;
      if (b <= lo || a >= hi) continue;
      if (a >= lo && b <= hi) { out.push(t); continue; }
      // The word is split across elements. This node keeps its own part of it, still as that word (so it highlights and opens the
      // dictionary), with furigana only when the whole kanji run is here. The first part counts the word; later parts do not.
      const from = Math.max(lo, a), to = Math.min(hi, b), portion = t.s.slice(from - a, to - a);
      let rd = "", ok = !!t.r && t.r !== "*", q = a;
      if (ok) for (const pt of rubyParts(t.s, t.r, () => false)) {
        const pa = q, pb = q + pt.t.length; q = pb;
        if (pb <= from || pa >= to) continue;
        const kanji = KANJI_RE.test(pt.t);
        if (pa >= from && pb <= to) rd += pt.r || (kanji ? "" : pt.t);
        else if (!kanji) rd += pt.t.slice(Math.max(from, pa) - pa, Math.min(to, pb) - pa);
        else { ok = false; break; }
        if (kanji && !pt.r) ok = false;
      }
      out.push({ s: portion, b: t.b, r: ok ? rd : "", p: t.p, d: t.d, e: t.e, c: t.c, l: t.l, cont: a < lo });
    }
    return out;
  }

  // Endings that belong to the verb or adjective before them: auxiliaries (た, ない, ます…), the て / で that joins verbs, and helper verbs (いる, しまう…)
  const absorbable = u => u.p === "助動詞" || (u.p === "助詞" && u.d === "接続助詞" && (u.s === "て" || u.s === "で")) || (u.p === "動詞" && (u.d === "非自立" || u.d === "接尾"));   // 接尾: passive/causative れる, られる, せる (作ら+れます)
  // A page often puts a word's stem and its ending in different elements (<a><ruby>忘<rt>わす</rt></ruby>れ</a>て).
  // When a text node starts right after a verb or adjective, return that head word, so the node's leading endings stay part of it.
  function leadHead(tokens, lo) {
    let pos = 0; const before = [];
    for (const t of tokens) { const a = pos, b = pos + t.s.length; pos = b; if (b <= lo) before.push(t); else { if (a < lo) return null; break; } }   // a word cut at the node's start is handled as a continuation
    for (let k = before.length - 1; k >= 0; k--) { const t = before[k]; if (t.p === "動詞" && t.d !== "非自立" || t.p === "形容詞") return t; if (!absorbable(t)) return null; }
    return null;
  }

  // Turn one text node's tokens into render segments + counted words. head: the verb or adjective just before this node, if any.
  function analyze(tokens, idx, kanjiKnown, head0) {
    const segs = [], counted = [];
    const n = tokens.length;
    const partsOf = (a, b) => { let o = []; for (let q = a; q <= b; q++) o = o.concat(rubyParts(tokens[q].s, tokens[q].r, kanjiKnown)); return o; };
    let i = 0, prevSaen = false;
    if (head0) {   // endings at the start of the node: shown as part of the word before them (same colour, same dictionary entry), not counted again
      let end = -1; while (end + 1 < n && absorbable(tokens[end + 1])) end++;
      if (end >= 0) { const key = head0.b && head0.b !== "*" ? head0.b : head0.s, st = lookup(idx, key); segs.push({ k: "w", st, key, rd: null, jl: st ? 0 : (countable(head0) ? head0.l || 0 : 0), lv: countable(head0) ? head0.l || 0 : 0, parts: partsOf(0, end) }); i = end + 1; }
    }
    while (i < n) {
      { // grammar that kuromoji tags as a noun or a free verb: plain text under its grammar bar, never a vocab word
        const t = tokens[i];
        const gNoun = (t.p === "名詞" && (t.d === "非自立" && /^(の|ん|もん|よう|わけ|こと|ため)$/.test(t.s) || t.d === "接尾" && /^(そう|みたい)$/.test(t.s) && i > 0 && /^(形容詞|動詞)$/.test(tokens[i - 1].p))) || (t.p === "フィラー" && /^(と|なんか)$/.test(t.s)) || (t.p === "接続詞" && /^じゃ(あ|ー)?$/.test(t.s)) || (t.p === "形容詞" && /^(ほしい|欲しい)$/.test(t.b) && i > 0 && tokens[i - 1].p === "助詞" && /^[てで]$/.test(tokens[i - 1].s));   // 〜てほしい: wanting someone to do it   // 下がるのは, ような, おいしそう, と at a line start
        let q = i - 1; while (q >= 0 && tokens[q].p === "記号" && tokens[q].d === "空白") q--;
        const helper = t.p === "動詞" && q >= 0 && q < i - 1 && tokens[q].p === "助詞" && tokens[q].d === "接続助詞" && /^[てで]$/.test(tokens[q].s) && /^(いる|ある|おく|しまう|いく|くる|くださる|もらう|あげる|くれる)$/.test(t.b);   // すんで　いました, しないで　ください: the helper after a space
        if (gNoun || helper) {
          let end = i; if (helper) while (end + 1 < n && absorbable(tokens[end + 1])) end++;
          segs.push({ k: "t", parts: partsOf(i, end) }); prevSaen = false; i = end + 1; continue;
        }
      }
      let hit = null;
      for (let j = Math.min(n - 1, i + 3); j >= i && !hit; j--) {
        // particles, auxiliaries and punctuation are grammar, not vocabulary: never part of a word match
        let ok = true, key = "";
        for (let q = i; q <= j; q++) { if (FUNC.has(tokens[q].p)) { ok = false; break; } if (q < j) key += tokens[q].s; }
        if (!ok) continue;
        const last = tokens[j];
        key += (last.b && last.b !== "*") ? last.b : last.s;
        // a word written only in kana (に, した, て…) must be a real content word, so it can't match a kanji word's reading by accident
        // ...or a single interjection or filler (えーと, へえ) that one of your cards covers, like the Fillers and Reactions cards
        if (!KANJI_RE.test(key) && !countable(last) && !(i === j && (last.p === "感動詞" || last.p === "フィラー"))) continue;
        const st = lookup(idx, key);
        if (st) hit = { j, key, st, sg: idx.stg.get(key) };
      }
      const t = tokens[i];
      if (t.gl) { segs.push({ k: "t", parts: [{ t: t.s, r: "" }] }); prevSaen = false; i++; continue; }   // gl: a reading in brackets after its word
      if (!hit && t.p === "接頭詞" && /^(お|ご|御)$/.test(t.s) && tokens[i + 1] && (tokens[i + 1].p === "名詞" || (t.s === "お" && tokens[i + 1].p === "動詞"))) { segs.push({ k: "t", parts: [{ t: t.s, r: "" }] }); prevSaen = false; i++; continue; }   // お寿司, お墓: the polite prefix is not the word 尾
      const absorb = (end, head) => {
        if (head.p === "動詞" || head.p === "形容詞") {
          while (end + 1 < n) {
            const u = tokens[end + 1];
            if (absorbable(u)) end++;
            else break;
          }
        }
        return end;
      };
      // a hiragana word kuromoji took for a verb but that the sentence uses as a noun (うみに = 海, かえるが = 蛙)
      if (t.nn && !t.cont) {
        const st = lookup(idx, t.nn.k);
        segs.push({ k: "w", st, key: t.nn.k, rd: t.nn.r, jl: st ? 0 : t.nn.l, lv: t.nn.l, parts: rubyParts(t.s, t.r, kanjiKnown) });
        counted.push({ id: t.nn.k, st, sg: idx.stg.get(t.nn.k), at: i });
        prevSaen = false; i++; continue;
      }
      // a word the dictionary has whole that kuromoji cut in pieces (お風呂, 二人, に+ん+ぎょ = 人魚): one word, unless your own card covers as much
      const mg = t.mg;
      if (mg && i + mg.n <= n && (!hit || hit.j < i + mg.n - 1) && tokens.slice(i, i + mg.n).map(u => u.s).join("") === mg.s && !tokens.slice(i, i + mg.n).some(u => u.cont)) {
        const st = lookup(idx, mg.k);
        segs.push({ k: "w", st, key: mg.k, rd: mg.r, jl: st ? 0 : mg.l, lv: mg.l, parts: rubyParts(mg.s, mg.r, kanjiKnown) });
        let cnt = false; for (let q = i; q < i + mg.n; q++) if (countable(tokens[q])) { cnt = true; break; }
        if (cnt) counted.push({ id: mg.k, st, sg: idx.stg.get(mg.k), at: i });
        prevSaen = false; i += mg.n; continue;
      }
      if (hit) {
        const head = tokens[hit.j];
        const end = absorb(hit.j, head);
        segs.push({ k: "w", st: hit.st, key: hit.key, rd: (hit.j === i && head.s === head.b) ? head.r : (hit.j === i && head.hr) || null, lv: head.l || 0, parts: partsOf(i, end) });   // lv: JLPT level, for highlighting by level
        // only vocabulary counts toward the totals, even for words in the tracker (pronouns, numbers, names, suffixes, conjunctions are ignored)
        let cnt = false; for (let q = i; q <= hit.j; q++) if (countable(tokens[q]) && !tokens[q].cont) { cnt = true; break; }
        if (cnt) counted.push({ id: hit.key, st: hit.st, sg: hit.sg, at: i });   // at: token index, to tell which sentence the word is in
        prevSaen = false; i = end + 1; continue;
      }
      if (t.p === "記号") { segs.push({ k: "t", parts: rubyParts(t.s, t.r, kanjiKnown) }); prevSaen = false; i++; continue; }
      // a particle or ending left on its own (の, は, に, です, た) is grammar: plain text under its grammar bar, never a vocab word (の must not open 野)
      if (t.p === "助詞" || t.p === "助動詞") { segs.push({ k: "t", parts: rubyParts(t.s, t.r, kanjiKnown) }); prevSaen = false; i++; continue; }
      // the same word spelled another way (ホント for your 本当 card), or 本当に for 本当: your card's colour
      const vf = countable(t) || t.p === "副詞" ? [...(t.v || []), ...(t.p === "副詞" && /に$/.test(t.b || "") ? [t.b.slice(0, -1)] : [])].find(f => f && lookup(idx, f)) : null;
      if (vf) {
        const end = absorb(i, t), vst = lookup(idx, vf);
        segs.push({ k: "w", st: vst, key: (t.b && t.b !== "*") ? t.b : t.s, rd: t.s === t.b ? t.r : t.hr || null, lv: t.l || 0, parts: partsOf(i, end) });
        if (countable(t) && !t.cont) counted.push({ id: vf, st: vst, sg: idx.stg.get(vf), at: i });
        prevSaen = false; i = end + 1; continue;
      }
      // a lone sound with no card of yours (え?, あ!, ホ別, ひぃ, こわっ, んー) is not a word: え is not 絵, あ is not 亜. Plain text, no vocab card.
      { const nx = tokens[i + 1], one = t.s.length === 1 && /^[ぁ-ゖァ-ヺー]$/.test(t.s);
        if (one && (t.p === "フィラー" || t.p === "感動詞" || t.p === "接続詞" || t.s === "ー" || (t.p === "名詞" && /[ァ-ヺ]/.test(t.s)) ||
            ((t.p === "動詞" || t.p === "形容詞") && t.s !== t.b && nx && (nx.p === "感動詞" || (nx.p === "記号" && /^[ぁぃぅぇぉっ]$/.test(nx.s)))))) { segs.push({ k: "t", parts: rubyParts(t.s, t.r, kanjiKnown) }); prevSaen = false; i++; continue; } }
      const skipSuru = t.p === "動詞" && t.b === "する" && prevSaen;
      if (countable(t) && !skipSuru && !t.cont) counted.push({ id: (t.b && t.b !== "*") ? t.b : t.s, st: null, at: i });
      const end = absorb(i, t);
      segs.push({ k: "w", st: null, key: (t.b && t.b !== "*") ? t.b : t.s, rd: t.s === t.b ? t.r : t.hr || null, jl: countable(t) ? t.l || 0 : 0, lv: countable(t) ? t.l || 0 : 0, parts: partsOf(i, end) });   // jl: JLPT level of a word not in the tracker
      prevSaen = t.p === "名詞" && t.d === "サ変接続";
      i = end + 1;
    }
    return { segs, counted };
  }

  // stats keep a histogram by stage (index 11 = not in the tracker or not started)
  function newStats() { return { uniq: new Map(), occ: new Array(12).fill(0) }; }
  function addCounted(stats, list) {
    for (const c of list) {
      const g = Number.isInteger(c.sg) && c.sg >= 0 && c.sg <= 10 ? c.sg : 11;   // 0 = on your list but not started
      stats.occ[g]++;
      if (!stats.uniq.has(c.id)) stats.uniq.set(c.id, g);
    }
  }
  function summarize(stats, knownFrom) {
    const from = Math.max(1, Math.min(10, Number.isInteger(knownFrom) ? knownFrom : 4));
    const hu = new Array(12).fill(0); for (const g of stats.uniq.values()) hu[g]++;
    const ho = stats.occ.slice();
    const bands = h => ({ discovered: h[1] + h[2] + h[3], studying: h[4] + h[5] + h[6], learned: h[7] + h[8] + h[9], mastered: h[10], notStarted: h[0], unknown: h[11] });
    const sum = h => h.reduce((a, b) => a + b, 0);
    const known = h => { let t = 0; for (let g = from; g <= 10; g++) t += h[g]; return t; };
    const tu = sum(hu), to = sum(ho);
    return {
      uniq: bands(hu), occ: bands(ho), totalUniq: tu, totalOcc: to, knownUniq: known(hu), knownOcc: known(ho),
      pctUniq: tu ? Math.round(1000 * known(hu) / tu) / 10 : 0,
      pctOcc: to ? Math.round(1000 * known(ho) / to) / 10 : 0
    };
  }

  root.JLS = { stageOf, bandOf, KANJI_RE, hira, buildIndex, lookup, countable, rubyParts, clipTokens, leadHead, analyze, newStats, addCounted, summarize };
  if (typeof module !== "undefined") module.exports = root.JLS;
})(typeof self !== "undefined" ? self : this);
