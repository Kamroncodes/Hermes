// Finds the grammar points of the index in a run of tokens (kuromoji), the same way Hermes found its example sentences.
(function (root) {
  "use strict";
const hira = s => String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const CONJ = new Set(['動詞', '形容詞', '助動詞']);

// kanji that grammar points usually write in kana: 後で / あとで, 事 / こと …
const ALIAS = { '後': 'あと', '前': 'まえ', '事': 'こと', '時': 'とき', '為': 'ため', '所': 'ところ', '物': 'もの', '方': 'ほう', '様': 'よう', '頃': 'ごろ', '内': 'うち', '中': 'なか', '通り': 'とおり', '筈': 'はず', '訳': 'わけ', '位': 'くらい', '程': 'ほど', '迄': 'まで', '毎': 'ごと', '度': 'たび', '間': 'あいだ', '上': 'うえ', '共': 'とも', '出来る': 'できる', '居る': 'いる', '有る': 'ある', '無い': 'ない', '良い': 'よい', '下さい': 'ください', '後で': 'あとで' };
const variants = s => { const v = [s]; if (s.includes('ばかり')) v.push(s.replace('ばかり', 'ばっかり')); if (s[0] === 'て') v.push('で' + s.slice(1)); if (s[0] === 'た') v.push('だ' + s.slice(1)); if (s.length > 1 && s.endsWith('だ')) v.push(s.slice(0, -1) + 'です'); if (s === 'ために') v.push('ための'); if (s[0] === 'ん' && /^ん(だ|です)/.test(s)) v.push('の' + s.slice(1)); return v; };   // ようです (polite ようだ), ための (ために before a noun)

// does piece P start exactly at token i (or, for attached pieces, partway into a conjugating word at i)? returns [startChar, endChar, lastToken] or null
function pieceAt(T, i, P, att, mustParticle) {
  const t0 = T[i];
  const pv0 = T[i - 1];
  const voicedOk = !!pv0 && pv0.p === '動詞' && pv0.cf === '連用タ接続';   // で/だ stand in for て/た only right after a ん/い-sound verb (読んだ, 飲んで)
  for (const v of variants(P)) {
    if (v[0] === 'の' && P[0] === 'ん' && !(t0.p === '名詞' && t0.p1 === '非自立' && pv0 && (/^(動詞|形容詞|助動詞)$/.test(pv0.p) || pv0.s === 'な'))) continue;   // のだ / のです as んだ / んです: only the explaining の, never 私のだ
    if (v !== P && !voicedOk && !(v[0] === 'の' && P[0] === 'ん') && !(v.includes('ばっかり') && !P.includes('ばっかり')) && !(v.endsWith('です') && !P.endsWith('です')) && v !== 'ための') continue;
    // where inside token i the piece may start
    const starts = [0];
    if (P[0] === 'く' && t0.s.length > 1 && t0.s.endsWith('く') && (t0.p === '助動詞' || t0.p === '形容詞')) starts.push(t0.s.length - 1);   // 食べたくなる: the く of たく
    
    for (const k of starts) {
      if (k === 0 && mustParticle && t0.p !== '助詞') continue;
      let acc = '';
      for (let j = i; j < T.length && j < i + 8; j++) {
        const t = T[j], piece = j === i ? t.s.slice(k) : t.s, bpiece = j === i ? null : t.b;
        if (j > i && t.p === '記号' && t.p1 === '空白') continue;   // a space between words (full-width, in easy-Japanese texts) does not break a point
        const reached = acc + piece;
        if (reached === v) return [t0.st + k, t.st + t.s.length, j];
        if (bpiece && CONJ.has(t.p) && acc + bpiece === v) { const e = t.s === 'だろ' && T[j + 1] && T[j + 1].s === 'う' ? T[j + 1] : t; return [t0.st + k, e.st + e.s.length, e === t ? j : j + 1]; }
        // kana piece vs a kanji-written word: compare readings (前に / まえに), or the usual kana spelling (後で / あとで)
        const alt = [t.p === '名詞' && !ALIAS[t.s] && t.s.length > 1 && t.p1 !== '接尾' ? hira(t.r) : '', ALIAS[t.s], ALIAS[t.b]].filter(x => x && /[一-鿿]/.test(t.s) && !/[一-鿿]/.test(v) && (ALIAS[t.s] === x || ALIAS[t.b] === x ? hira(t.r) === x || hira(t.r).startsWith(x) || x.startsWith(hira(t.r)) : true));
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
const MOVE = new Set(['並べる','留まる','止まる','富む','乗り換える','行く','来る','帰る','着く','入る','戻る','出かける','向かう','乗る','上がる','登る','出る','到着','移る','引っ越す','通う','寄る','届く','近づく','逃げる','飛ぶ','走る','歩く','送る','運ぶ','入れる','置く','かける','座る','泊まる']);
const EXIST = new Set(['ある','いる','住む','残る','存在','並ぶ','いらっしゃる','おる','暮らす','勤める','泊まる','写る','映る','寝そべる','寝る','横たわる','載る','倒れる','眠る','寝転ぶ','転がる']);
const TIME = /^(時|とき|分|日|月|年|曜日|週|朝|昼|夜|晩|夕方|午前|午後|頃|ごろ|時間|秒|春|夏|秋|冬|今日|明日|昨日|毎日|毎朝|毎晩|週末|最初|最後|後|前|時代|間|うち)$/;
const MEANS = new Set(['バス','電車','車','自転車','飛行機','タクシー','地下鉄','船','新幹線','ペン','鉛筆','箸','はし','手','日本語','英語','言葉','電話','メール','ナイフ','はさみ','カード','現金','歩き','足','声','テレビ','ラジオ','インターネット','ネット','SNS','LINE','ブログ','ツイッター','アプリ','サイト','ウェブ','パソコン','コンピューター','機械','道具','方法','フランス語','中国語','ドイツ語','スペイン語','韓国語','ひらがな','漢字','手紙','木','紙','石','材料','円','ドル','クレジットカード']);
const SCOPE_N = /^(中|うち|世界|クラス|家族|町|全部|全員|みんな|国|日本|学校|会社|チーム|グループ|中学|高校|大学|村|市|県|東京|中で)$/;
const QUOTE = new Set(['思い出す','言う','思う','聞く','書く','考える','呼ぶ','答える','話す','伝える','叫ぶ','信じる','感じる','約束','説明','頼む','決める','いう','申す','おっしゃる','言える','思える','わかる','分かる','知る','認める','思い込む','判断','主張','述べる','尋ねる','宣言','聞こえる','見る','呼ばれる','称する']);
const WITH = new Set(['すれ違う','話す','会う','結婚','遊ぶ','一緒','けんか','喧嘩','別れる','似る','比べる','戦う','踊る','違う','付き合う','相談','約束','話し合う','出会う','仲良く','友達','協力','競争','握手','交換']);
const KNOW = new Set(['分かる','わかる','知る','覚える','忘れる','聞く','調べる','考える','教える','尋ねる','決める','確かめる','気づく','言う','わからない','見る']);
const STATE = new Set(['結婚','知る','住む','持つ','着る','似る','死ぬ','来る','行く','帰る','起きる','止まる','開く','閉まる','太る','痩せる','やせる','疲れる','壊れる','覚える','座る','立つ','付く','つく','消える','終わる','始まる','残る','曲がる','入る','出る','乾く','濡れる','冷える','晴れる','曇る','混む','空く','かかる','掛かる','似合う','持っ','勤める','離れる','並ぶ','落ちる','割れる','汚れる','生きる','咲く']);
const nextVerb = (T, i, n = 6) => { for (let j = i + 1; j < T.length && j <= i + n; j++) { if (T[j].p === '動詞') return T[j]; if (T[j].p === '記号' && /[。！？!?、]/.test(T[j].s)) return null; } return null; };
const nextNoSpace = (T, i) => { for (let j = i + 1; j < T.length; j++) if (!(T[j].p === '記号' && T[j].p1 === '空白')) return T[j]; return null; };
const verbBeforeStop = (T, i) => { for (let j = i + 1; j < T.length && j < i + 16; j++) { if (T[j].p === '動詞' && T[j].p1 !== '非自立') return true; if (T[j].p === '記号' && /[。！？!?]/.test(T[j].s)) return false; } return false; };
const prevContent = (T, i) => { for (let j = i - 1; j >= 0; j--) if (T[j].p !== '記号') return T[j]; return null; };
const isEnd = (T, i) => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '記号') return !/^[、,，]$/.test(T[j].s); if (T[j].p === '助詞' && T[j].p1 === '終助詞') continue; return false; } return true; };
const R = {
  'に': (T, i) => {
    const pv = prevContent(T, i), nv = nextVerb(T, i, 8);
    if (pv && /^(始め|初め|はじめ)$/.test(pv.b) && T[i - 1] === pv) return 'n5-005';   // はじめに: at first
    if (pv && (TIME.test(pv.b) || TIME.test(pv.s) || (pv.b.length > 1 && /(日|朝|晩|夜|年|月|週)$/.test(pv.b)) || /(末|初め|中旬|上旬|下旬|以前|以後|直前|直後|時期|季節|世紀|日曜|月曜|火曜|水曜|木曜|金曜|土曜)$/.test(pv.b))) return 'n5-005';
    if (pv && /^(ほか|他)$/.test(pv.b) && nv && EXIST.has(nv.b)) return 'n5-006';   // 写真の他にも〜があります: there are also others
    if (pv && (/的$/.test(pv.b) || /^(現実|実際|本当|一緒|ほか|他|別|普通|特別|基本|結果|一般|全体|原則)$/.test(pv.b))) return 'adv';   // 結果的には / 現実には / 一緒に: manner, not a place
    if (nv && EXIST.has(nv.b)) return 'n5-006';
    if (pv && (pv.s === 'こと' || pv.b === 'こと') && T.slice(i + 1, i + 4).map(x => x.s).join('').startsWith('気が') ) return 'n5-007';   // ことに気がつく: what was noticed
    { const pa = nextVerb(T, i, 8), at = pa ? T.indexOf(pa) : -1; if (at >= 0 && T[at + 1] && T[at + 1].p === '動詞' && T[at + 1].p1 === '接尾' && /^(れる|られる)$/.test(T[at + 1].b)) return 'n5-007'; }   // 警察官に囲まれる: who does it to them
    const nvS = (() => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '動詞') return T[j]; if (T[j].p === '記号' && /[。！？!?]/.test(T[j].s)) return null; } return null; })();   // past commas: アメリカに、「…」ができました
    if (nvS && nvS.b === 'できる' && pv && (pv.p2 === '地域' || /(国|州|県|市|町|村|駅)$/.test(pv.b))) return 'n5-006';   // アメリカに橋ができた: where it now is
    if (pv && /^(写真|画像|絵|図|地図|画面|動画|映像)$/.test(pv.b) && T[i + 1] && T[i + 1].s === 'は') return 'n5-006';   // 写真には…写っている: where in the picture
    if (T[i + 1] && T[i + 1].s === 'は') { const nvC = (() => { for (let j = i + 2; j < T.length && j < i + 60; j++) { if (T[j].p === '動詞' && EXIST.has(T[j].b)) return T[j]; if (T[j].p === '記号' && /[。！？!?]/.test(T[j].s)) return null; } return null; })(); if (nvC && EXIST.has(nvC.b)) return 'n5-006'; }   // 森林エリアには、…もあった: the verb comes after the comma
    if (pv && /(掲示板|黒板|看板|ボード|壁)$/.test(pv.b) && T[i + 1] && /^[、「]$/.test(T[i + 1].s) && T.slice(i + 2, i + 30).some(x => x.p === '動詞' && /^(書く|貼る|はる|載る)$/.test(x.b))) return 'n5-006';   // 掲示板に、「…」と書いてあった: where it is written
    if (pv && (pv.p1 === '固有名詞' || pv.p2 === '地域' || /(人|国)$/.test(pv.b)) && (() => { for (let j = i + 1; j < T.length && j < i + 16; j++) { if (T[j].p === '記号' && /[。！？!?]/.test(T[j].s)) return false; if (T[j].p === '動詞' && /^(言う|頼む|求める|伝える|訴える|要求|呼びかける)$/.test(T[j].b)) return true; } return false; })()) return 'n5-007';   // ロシアに、戦いをやめるように意見を言う: aimed at them
    if (pv && /^(会議|会|大会|試合|式|授業|イベント|集まり|パーティー|ミーティング|講義|会合)$/.test(pv.b) && T[i + 1] && T[i + 1].s === 'は' && T.slice(i + 2, i + 16).some(x => /^(参加|出席|出る|来る|行く)/.test(x.b))) return 'n5-004';   // 会議には参加: to the meeting
    if (nv && MOVE.has(nv.b)) return 'n5-004';
    if (nv && ['あげる','くれる','もらう','やる','会う','聞く','言う','教える','見せる','渡す','電話','頼む','話す','書く','貸す','借りる','答える','返す','質問','手紙','知らせる','伝える','売る','似る','頼る','勝つ','負ける','従う','反対','賛成','感謝','注意','説明','紹介','連絡','捕まる','つかまる','濡れる','ぬれる'].includes(nv.b)) return 'n5-007';   // ロシアに捕まっている: held by (who does it to them)
    if (pv && /^(上|下|中|前|後ろ|横|隣|間|そば|まわり|周り)$/.test(pv.b) && T[i - 1] === pv && T[i - 2] && T[i - 2].s === 'の') return 'n5-006';   // 道路の上に橋を作る, 橋の上には木が: where something is
    if (pv && pv.p === '名詞' && /^(人|女|男|子|子供|友達|友人|先生|母|父|彼|彼女|みんな|皆|客|お客|相手|外国人|日本人|学生|家族|兄|姉|弟|妹)$/.test(pv.b)) return 'n5-007';   // 外国の人にも人気: to / for people
    if (pv && T[i - 1] === pv && nv && (/^(皆さん|みなさん|皆様|みなさま|我々|私|僕|俺|あたし|あなた|貴方|お前|君|彼|彼女|私たち|僕たち)$/.test(pv.b) || (pv.p1 === '接尾' && /^(さん|君|くん|ちゃん|様|氏)$/.test(pv.b)))) return 'n5-007';   // 皆さんにおごる, 小道君に言う: to people
    if (pv && T[i - 1] === pv && nv && /^(ある|いる|おる|無い|ない)$/.test(nv.b) && /^(所|ところ|場所|辺り|あたり|近く|庭|部屋|家|町|道|隅|端|奥|中|外)$/.test(pv.b)) return 'n5-006';   // あんな所にお墓があった: where something is
    // 接客中に, 仕事中に: during (a time, not "inside")
    if (pv && T[i - 1] === pv && pv.b === '中' && T[i - 2] && T[i - 2].p === '名詞' && T[i - 2].p1 !== '非自立') return 'n5-005';
    if (pv && T[i - 1] === pv && pv.b === '絶対') return 'adv';   // 絶対に: adverb, not one of these
    // 居場所なんてない / 時間がある: the thing that exists comes after に, and ない / ある close the clause
    if (pv && pv.p === '名詞' && !/^(命|生活|人生)$/.test(pv.b) && T.slice(i + 1, i + 6).some(x => /^(ある|ない|無い)$/.test(x.b) && (x.p === '形容詞' || x.p === '動詞')) && !T.slice(i + 1, i + 6).some(x => x.p === '動詞' && x.b !== 'ある')) return 'n5-006';
    // a noun + に + a verb or adjective in the same clause, with no rule above: a person it is aimed at (警察に連絡, 小学生には難しい), a place or thing it goes onto (施設に預ける, ノートに書く)
    const PLACEY = /^(日本|東京|京都|大阪|アメリカ|中国|韓国|ロシア|自衛隊|学校|会社|病院|施設|警察署|駅|空港)$/, GOES = /^(着く|到着|入る|入隊|迷う|立つ|分かれる|進む|連れる|帰る|行く|来る|戻る|向かう)$/;
    { const adj = T.slice(i + 1, i + 4).find(x => x.p === '形容詞' && x.p1 !== '非自立' && x.p1 !== '接尾');
      const person = pv && (pv.p1 === '固有名詞' || pv.p1 === '代名詞' || (pv.p1 === '接尾' && /^(さん|ちゃん|君|くん|様)$/.test(pv.b)) || /^(親|女性|男性|小学生|警察|先生|子|子供|人間|相手|私|彼|彼女|あなた|お前|お客|客|他人|副院長|院長|棟梁|母上|妻|夫|お偉方|たち|ブローカー|孤児|兄|姉|弟|妹|母|父|友達|友人|生徒|患者|部下|上司|先輩|後輩)$/.test(pv.b));
      if (pv && pv.p === '名詞' && pv.p1 !== '非自立' && pv.p1 !== '数' && pv.p1 !== '形容動詞語幹' && pv.p1 !== '副詞可能' && !/^(たま|急|単純|元|秘密裏|マジメ|真面目|普通|自然|簡単|ホント|ほんと|ホンマ|ほんま)$/.test(pv.b) && T[i - 1] === pv && (nv || adj)) {
        if (person && !PLACEY.test(pv.b) && pv.p2 !== '地域' && pv.p2 !== '組織' && pv.p1 !== '代名詞' || person && pv.p1 === '代名詞' && !/^(ここ|そこ|あそこ|どこ|これ|それ|あれ|どれ|此処|其処|何|なに|なん)$/.test(pv.b)) { if (!(nv && GOES.test(nv.b))) return 'n5-007'; } } }   // the thing the action is aimed at or goes onto
    return null;
  },
  'で': (T, i) => {
    const pv = prevContent(T, i), rest = T.slice(i + 1, i + 6).map(x => x.b).join('');
    if (pv && SCOPE_N.test(pv.b) && /一番|いちばん|最も|もっとも|最高|最初/.test(rest)) return 'n5-011';
    if (pv && /^(みんな|皆|皆さん|全員)$/.test(pv.b)) return 'n5-010';   // みんなで話す: all together
    if (pv && T[i - 1] === pv && /^(遠く|近く|ところ|とこ|辺り|あたり|周り|まわり|そば|傍)$/.test(pv.b)) return 'n5-009';   // 遠くでセミの鳴き声, 先生のところで: where it happens
    if (pv && (MEANS.has(pv.b) || MEANS.has(pv.s) || /語$/.test(pv.b))) return 'n5-010';
    if (pv && /^(全部|ぜんぶ|合計|全体|全員|総計)$/.test(pv.b)) return 'n5-010';   // ぜんぶで 29,500円: in total
    if (pv && pv.p === '助詞' && /^(だけ|のみ)$/.test(pv.s)) return 'n5-009';   // 日本だけで売っている: where
    if (pv && pv.p1 === '接尾' && /^(州|県|市|町|村|区|都|府|国)$/.test(pv.b)) return 'n5-009';   // カリフォルニア州では
    if (pv && (pv.p1 === '固有名詞' || /^(家|部屋|学校|会社|駅|店|図書館|公園|病院|銀行|レストラン|食堂|教室|台所|庭|外|中|ここ|そこ|あそこ|どこ|町|海|川|山|空港|ホテル|大学|東京|日本|アメリカ|喫茶店|郵便局|デパート|映画館|スーパー|プール|道|前|後ろ|隣|近く|向こう|そば|側|周り|辺り|付近|横|ホーム|改札|空港|街|通り|広場|公園|ビル)$/.test(pv.b))) return 'n5-009';
    if (pv && (pv.p2 === '地域' || /.(場|館|所|園|室|店|屋|院|駅|港|島|森|林|池|湖|畑|席|寺|社|宿|寮|塔|丘|内|地)$/.test(pv.b))) return 'n5-009';   // other places
    if (pv && T[i - 1] === pv && /(賞|大会|試合|会議|祭|レース|選手権|コンテスト|オリンピック)$/.test(pv.b)) return 'n5-009';   // 天皇賞で当てた: at an event
    if (pv && T[i - 1] === pv && /^(これ|それ|あれ|此れ|其れ)$/.test(pv.b) && T[i + 1] && T[i + 1].s !== 'は' && verbBeforeStop(T, i)) return 'n5-010';   // これでお願いします: with this
    if (pv && pv.p === '名詞' && pv.p1 !== '非自立' && pv.p1 !== '代名詞' && pv.p1 !== '形容動詞語幹' && !(T[i - 1] && /^[)）]$/.test(T[i - 1].s)) && verbBeforeStop(T, i)) return 'n5-010';   // 気持ちで作った, パステルカラーで描いてある: by / with / in
    return null;
  },
  'と': (T, i) => {
    const t = T[i];
    if (t.p1 === '並立助詞') return 'n5-012';
    const pv0 = prevContent(T, i);
    if (pv0 && (pv0.p1 === '数' || pv0.p2 === '助数詞')) return 'n5-012';   // 300万円と プラス: "and"
    if (pv0 && /^(感動詞|フィラー)$/.test(pv0.p)) return null;   // えっと
    if (pv0 && pv0.s === 'の' && T[i + 1] && T[i + 1].s === 'は') return null;   // のとは (compared to)
    if (T[i + 1] && T[i + 1].s === 'の' && !(T[i + 2] && T[i + 2].s === 'こと')) return null;   // との (with / compared to)
    if (t.p2 === '引用') { if ((T[i + 1] && T[i + 1].p === '記号') || (pv0 && (pv0.s === 'た' || pv0.s === 'だっ'))) return 'n4-001'; const nv0 = nextVerb(T, i, 6); return nv0 && !QUOTE.has(nv0.b) && !WITH.has(nv0.b) ? 'cond' : (nv0 && WITH.has(nv0.b) && pv0 && pv0.p === '名詞' ? 'n5-013' : 'n4-001'); }
    if (t.p1 === '接続助詞') return 'cond';   // if/when と: not one of these three
    const nv = nextVerb(T, i, 6), rest = T.slice(i + 1, i + 5).map(x => x.b);
    if (rest.some(b => b === '一緒') || (nv && WITH.has(nv.b))) return 'n5-013';
    if (nv && QUOTE.has(nv.b)) return 'n4-001';
    if (pv0 && T[i - 1] === pv0 && pv0.p === '名詞' && (pv0.p1 === '固有名詞' || pv0.p1 === '代名詞' || /^(先生|友達|友人|仲間|家族|母|父|彼|彼女|相手|恋人|人|親)$/.test(pv0.b)) && ((T[i + 1] && T[i + 1].s === 'は') || (nv && /違う|すれ違う|やる|ヤる|寝る|する/.test(nv.b)))) return 'n5-013';   // 先生とは, 人とすれ違う: together with
    return null;
  },
  'か': (T, i) => {
    const pv = prevContent(T, i), nx = T[i + 1];
    if (isEnd(T, i)) return 'n5-020';
    if (nx && nx.b === 'どう') return 'n4-004';
    if (pv && pv.s === 'の' && pv.p === '名詞' && pv.p1 === '非自立') return 'n4-004';   // 誰なのか知りません: the question word sits inside の+か, so the comma after か doesn't end it
    if (pv && pv.p === '名詞' && nx && nx.p === '名詞') return 'n5-021';
    const nv = nextVerb(T, i, 5); if (nv && KNOW.has(nv.b)) return 'n4-004';
    if (pv && ['何','誰','どこ','いつ','なぜ','どう','どれ','どちら','どんな','いくら','いくつ'].includes(pv.b)) return null;
    return null;
  },
  'でも': (T, i) => {
    const rest = T.slice(i + 2, i + 10).map(x => x.s).join('');
    const pv = prevContent(T, i);
    if (pv && ['何','誰','どこ','いつ','どれ','どちら','どんな','いくら'].includes(pv.b)) return 'any';
    if (pv && pv.b === '中') return 'n4-006';   // 忙しい毎日の中でも: even among   // question word + でも is its own point
    if (/ませんか|ましょう|ようか|ようよ|たらどう|はどう|ない？|ないか/.test(rest)) return 'n5-031';
    if (/ても|でも/.test(T.slice(i - 1, i + 1).map(x => x.s).join('')) && pv && pv.p === '動詞') return 'other';
    if (pv && T[i - 1] === pv && pv.p === '名詞' && pv.p1 !== '代名詞' && T[i].p1 === '副助詞' && !/^(こと|事|分野|方面|地域|部分|面|場所|ところ|所)$/.test(pv.b) && !T.slice(Math.max(0, i - 4), i - 1).some((x, q, A) => x.b === 'か' && A[q - 1] && /^(何|誰|どこ|いつ)$/.test(A[q - 1].b))) return 'n4-006';   // 今でも, 駄目でも: even (not ことでも / 分野でも = also, nor 何か問題でも = or something)
    return null;
  },
  'って': (T, i) => {   // hearsay only after a verb / adjective / ending, at the end of the clause, with no 言う-type verb coming; after a noun it names or quotes
    const pv = prevContent(T, i), ahead = T.slice(i + 1, i + 5).filter(t => t.p !== '記号');
    const says = ahead.slice(0, 3).some(t => t.p === '動詞' && /^(言う|いう|思う|聞く|話す|頼む|叫ぶ|答える|書く)$/.test(t.b));
    return isEnd(T, i + 0) && !says && pv && /^(動詞|形容詞|助動詞)$/.test(pv.p) ? 'n3-095' : 'n4-104';
  },
  'な': (T, i) => T[i].p === '助詞' && T[i].p1 === '終助詞' ? (prevContent(T, i) && prevContent(T, i).cf === '基本形' && prevContent(T, i).p === '動詞' ? 'n4-015' : 'other') : T[i].p === '助動詞' ? 'n5-073' : null,
  'そうだ': (T, i) => { const t = T[i]; if (t.p2 === '助動詞語幹') return t.p1 === '特殊' ? 'n4-080' : 'n4-079'; const pv = prevContent(T, i); return pv && (pv.cf === '基本形' || pv.s === 'た' || pv.s === 'だ') ? 'n4-080' : 'n4-079'; },
  'らしい': (T, i) => T[i].p === '助動詞' ? 'n4-083' : 'n3-016',
  'ために': (T, i) => { const pv = prevContent(T, i); if (!pv) return null; if (pv.s === 'た' || pv.s === 'だ' || pv.p === '形容詞' || (pv.p === '助動詞' && pv.b === 'ない') || pv.p1 === '形容動詞語幹') return 'n3-061'; if (pv.p === '動詞' && pv.cf === '基本形') return 'n4-054'; if (pv.s === 'の' && pv.p === '助詞') return 'n4-054'; return null; },   // 動物のための: for (the sake of)
  'のに': (T, i) => { const rest = T.slice(i + 1, i + 6).map(x => x.b).join(''); if (/使う|必要|便利|いい|良い|かかる|役立つ|役に立つ|十分|足りる|ちょうど|最適|適する|向く|不便/.test(rest)) return 'n3-064'; if (isEnd(T, i + 1)) return 'n4-055'; const pv = prevContent(T, i); return pv && (/^(た|だ|な|ない|なかっ|ん|ず)$/.test(pv.s) || (pv.p === '形容詞' && pv.cf === '基本形') || (pv.p === '動詞' && pv.p1 === '非自立' && pv.cf === '基本形')) ? 'n4-055' : null; },
  'ながら': (T, i) => { const pv = prevContent(T, i), nx = T[i + 1]; if (nx && nx.s === 'も') return 'n2-061'; if (pv && (pv.p1 === '形容動詞語幹' || pv.p === '名詞' || pv.p === '形容詞' || (pv.p === '動詞' && pv.b === 'いる'))) return 'n2-061'; if (pv && pv.p === '動詞') return 'n4-066'; return null; },
  'られる': (T, i) => { if (T[i].s[0] === 'れ') return 'n4-029'; const before = T.slice(0, i).some(x => x.p === '助詞' && x.s === 'に' && x.p1 === '格助詞'), after = T.slice(i, i + 4).some(x => x.b === 'ない' || x.b === 'ぬ' || x.s === 'ん'); if (before && !after) return 'n4-029'; if (after && !before) return 'n4-021'; if (!before && !after && T[i + 1] && T[i + 1].s === 'た' && T[i - 1] && T[i - 1].p === '動詞') return 'n4-029'; return null; },   // 寄せられた, no clue either way: past られた is far more often the passive

  'ている': (T, i, j) => { let v = null; for (let k = i - 1; k >= 0 && k >= i - 3; k--) if (T[k].p === '動詞' || T[k].p1 === 'サ変接続') { v = T[k]; break; } if (v && STATE.has(v.b)) return 'n5-063'; return null; },
};
// which form-key a point belongs to, and the sibling ids
const GROUPS = { 'に': ['n5-004','n5-005','n5-006','n5-007'], 'で': ['n5-009','n5-010','n5-011'], 'と': ['n5-012','n5-013','n4-001'], 'か': ['n5-020','n5-021','n4-004'], 'でも': ['n5-031','n4-006'], 'って': ['n4-104','n3-095'], 'な': ['n5-073','n4-015'], 'そうだ': ['n4-079','n4-080'], 'らしい': ['n4-083','n3-016'], 'ために': ['n4-054','n3-061'], 'のに': ['n4-055','n3-064'], 'ながら': ['n4-066','n2-061'], 'ている': ['n5-061','n5-063'], 'られる': ['n4-029','n4-021'] };
const PARTICLE_GROUPS = new Set(['に','で','と','か','でも','って']);

const atEnd = (T, i) => { for (let j = i + 1; j < T.length; j++) { if (T[j].p === '記号') return !/^[、,，]$/.test(T[j].s); if (T[j].p === '助詞' && T[j].p1 === '終助詞') continue; return false; } return true; };
const span = (T, a, b) => [T[a].st, T[b].st + T[b].s.length];
const CUSTOM = {
  'n5-045': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '自立' && T[i].cf === '基本形') return { at: [span(T, i, i)], i0: i, i: i }; return null; },
  'n5-047': (T, F = 0) => { for (let i = Math.max(1, F + 1); i < T.length; i++) if (T[i].p === '助動詞' && (T[i].b === 'た' || (T[i].s === 'だ' && T[i - 1].p === '動詞' && T[i - 1].cf === '連用タ接続')) && T[i].cf !== '仮定形' && (T[i - 1].p === '動詞' || T[i - 1].p === '形容詞' || T[i - 1].p === '助動詞')) return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
  'n5-071': (T, F = 0) => { for (let i = Math.max(0, F); i < T.length; i++) if (T[i].p === '形容詞' && T[i].p1 === '自立') { let j = i; while (j + 1 < T.length && T[j + 1].p === '助動詞' && T[j + 1].cf !== '仮定形' && /^(ない|た|です)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n5-072': (T, F = 0) => { for (let i = Math.max(0, F); i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].p === '助動詞' && T[i + 1].b === 'だ' && T[i + 1].cf !== '体言接続') { let j = i + 1; while (j + 1 < T.length && T[j + 1].p === '助動詞' && T[j + 1].cf !== '仮定形' && /^(ない|た)$/.test(T[j + 1].b)) j++; return { at: [span(T, i, j)], i0: i, i: j }; }
    for (let i = Math.max(0, F); i + 1 < T.length; i++) if (T[i].p1 === '形容動詞語幹' && T[i + 1].s === 'じゃ') { let j = i + 1; while (j + 1 < T.length && /^(ない|なかっ|た)$/.test(T[j + 1].s)) j++; return { at: [span(T, i, j)], i0: i, i: j }; } return null; },
  'n4-029': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '動詞' && T[i].p1 === '接尾' && (T[i].b === 'れる' || T[i].b === 'られる') && T[i - 1].p === '動詞') { const ta = T[i + 1] && T[i + 1].p === '助動詞' && T[i + 1].s === 'た' ? 1 : 0; return { at: [span(T, i - 1, i + ta)], i0: i, i: i + ta }; } return null; },   // された, 囲まれた: the bar takes the past た with it
  'n4-024': (T, F = 0) => { for (let i = Math.max(1, F); i < T.length; i++) if (T[i].p === '助動詞' && (T[i].b === 'う' || T[i].b === 'よう') && T[i - 1].p === '動詞') return { at: [span(T, i - 1, i)], i0: i - 1, i: i }; return null; },
};
CUSTOM['n4-021'] = CUSTOM['n4-029'];   // potential 〜られる is tagged the same; the rule below splits them
// the first word of the match must be the right kind of particle for these points
const CASE = t => t.p === '助詞' && t.p1 === '格助詞';
const REQ = { 'n5-002': CASE, 'n5-003': CASE, 'n5-004': CASE, 'n5-005': CASE, 'n5-006': CASE, 'n5-007': CASE, 'n5-008': CASE, 'n5-009': CASE, 'n5-010': CASE, 'n5-011': CASE, 'n5-016': CASE,
  'n5-015': t => t.p1 === '連体化', 'n4-079': t => t.p2 === '助動詞語幹', 'n4-080': t => t.p2 === '助動詞語幹',
  'n3-016': t => !/^(素晴らしい|すばらしい|珍しい|めずらしい|いやらしい|嫌らしい|かわいらしい|可愛らしい|愛らしい|憎らしい|わざとらしい|汚らしい|馬鹿らしい|ばからしい|あほらしい|しおらしい|みすぼらしい|もっともらしい|ずうずうしい)$/.test(t.b), 'n4-002': t => t.p === '名詞' && t.p1 === '非自立', 'n5-019': t => t.p1 === '並立助詞', 'n5-013': t => t.p1 === '格助詞' };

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
      if (sp.has('つ') && /^([一二三四五六七八九くなん何]|いく|ひと|ふた|みっ|よっ|むっ|なな|やっ|ここの)つ$/.test(t.s)) return { at: [[t.st + t.s.length - 1, t.st + t.s.length]], i0: i, i: i };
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
  if (t0.p === '助詞' && t0.p1 === '格助詞' && !/^(って|っつ)/.test(got)) return false;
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

  const groupOf = {}; for (const [k, ids] of Object.entries(GROUPS)) for (const id of ids) groupOf[id] = k;
  const piecesOf = f => f.map(x => ({ s: x[0], att: !!x[1] }));
  const PTS = (root.JLS_GDATA || []).map(r => { const alt = (r[10] || []).map(a => ({ s: a[0], n: a[1], end: !!a[2], rule: a[3] || '' })); return { id: r[0], lv: r[1], cat: r[2], p: r[3], m: r[4], nj: r[5], q: r[6], forms: r[7].map(piecesOf), particle: !!r[8], question: !!r[9], alt, altForms: (r[11] || []).map(x => [piecesOf(x[0]), x[1]]), rx: !!r[12], was: r[13] || [], vocabOnly: !!r[14], rules: [...new Set(alt.map(a => a.rule).filter(Boolean))] }; });
  const byId = new Map(PTS.map(g => [g.id, g])); for (const g of PTS) for (const o of g.was) if (!byId.has(o)) byId.set(o, g);   // old ids of cards that were folded into this one
  // a quick filter: a point can only match where the first letter of one of its forms shows up (as written, as a dictionary form, or as a reading)
  const firstChars = g => { const out = new Set(); for (const f of [...g.forms, ...g.altForms.map(x => x[0])]) { const s = f[0].s; for (const v of [s, ...variants(s)]) out.add(v[0]); } for (const [k, v] of Object.entries(ALIAS)) for (const c of out) if (v[0] === c) out.add(k[0]); return out; };
  const FC = new Map(PTS.map(g => [g.id, firstChars(g)]));
  const END = /[。！？!?\n]/, DEFAULT = { 'ている': 'n5-061' };
  // T: tokens {s, b, p, p1, p2, cf, r, st}; text: the same text. Returns [{id, segs: [[a, b], ...]}], every place a point is used.
// ---- look-alike points on the same letters. Each rule names the points it chooses between and returns the one the context points to.
const NO_BAN = new Set(['ある','いる','できる','違う','なる','分かる','わかる','見える','聞こえる','思う','似る','要る','かかる','足りる','冷える','寒い']);   // a sentence-ending な after these is a remark, not a ban
const GENERIC = new Set(['n5-047', 'n5-045', 'n5-049']);   // plain past, dictionary form, て-form: a more specific point on the same letters wins
const around = (T, i0, i1) => ({ T, i0, i1, tok: T[i1], pv: prevContent(T, i0), nx: T[i1 + 1] || null, before: T.slice(Math.max(0, i0 - 6), i0), after: T.slice(i1 + 1, i1 + 6) });
const T0 = c => c.T[c.i0];
const nxText = c => c.after.map(x => x.s).join('');
// misreadings caught by what the matched word really is: each returns true to reject (T tokens, i0 first matched token, i last)
const SUFFIXED = (c, re, bad) => c.t0.p1 === '接尾' ? !re.test(c.t0.r || '') : bad.test(c.t0.s);   // a suffix word must be read the suffix way; a whole word (作家, 医者) passes unless it is one of the look-alikes   // 力なき者 (もの) is not しゃ
const PERCEIVE_RE = /^(見る|見かける|見つける|見つかる|見られる|聞く|聞かれる|捕まる|捕まえる|襲う|襲われる|助ける|邪魔|目撃|発見|拝見|逮捕|現れる|通る|呼ぶ|呼び止める|驚かす|呼ぶ)$/;
const nextVerbOf = c => { const v = nextVerb(c.T, c.T.indexOf(c.last), 6); return v ? v.b : ''; };
const REJECT = {
  'n5-015': c => !!c.pv && c.pv.s === 'ん' && c.pv.p1 === '非自立',                                         // 言ってんの: the explaining の after ん, not the possessive の
  'n4-062': c => c.t0.p === '動詞' && !!c.nx && /^(ない|ん|ぬ)$/.test(c.nx.s),                                 // そうならない / ならん: なる + ない, not the conditional なら
  'n1-004': c => !!c.pv && /^(でしょ|ましょ)$/.test(c.pv.s) && (!c.nx || c.nx.p === '記号'),                     // ありえないでしょうが！: the ending が closing the sentence, not 〜(よ)うが (だろうが "no matter" stays)
  'n5-022': c => !!c.pv && c.pv.s === 'しか' && c.t0.s === 'ねえ',                                           // 聞くしかねえ: ねえ is ない, not the particle ね
  'n3-032': c => /物/.test(c.text.slice(c.a0, c.a1)),                                                                // つまらない物です is the noun 物
  'n4-018': c => /^の(で|でも|では)/.test(c.text.slice(c.a0, c.a1)) && !/^のでは?(ある|す|しょ)/.test(c.text.slice(c.a0)),   // ので "because" is not のだ: the で matched だ by its base form
  'n2-005': c => !!c.pv && c.pv.p === '名詞' && c.pv.s !== 'の',   // ネット上では is "on the net", not 〜上で "after doing" (調査の上で / した上で still match)
  'n2-006': c => !!c.pv && (c.pv.s === 'の' || c.pv.p === '名詞'),                                                  // 〜上に "in addition to" follows a clause; 道路の上に is "on top of"
  'n4-105': c => (!!c.pv && c.pv.p === '助詞') || (() => { const k = c.T.indexOf(c.last), b = c.T[k - 1]; return !!b && (b.s === 'こと' || b.b === 'こと' || (b.s === 'の' && b.p1 === '非自立')); })(),                                                                       // AはBが: not では / には (州では…動物たちがすむ, 上には…草が)
  'n4-085': c => (!!c.pv && /^(誰|何|どこ|いつ|どれ|どちら|どっち)$/.test(c.pv.s)) ,   // 誰かも分からない is か + も; かもしれません is its own point
  'n4-056': c => !!c.nx && c.nx.s === 'は',                                                                          // のでは is a different ending
  'n3-105': c => !!c.pv && (c.pv.p1 === '数' || /[0-9０-９一二三四五六七八九十百千万]$/.test(c.pv.s)),   // 思った以上に, not 150名以上に ("at least")
  'n3-009': c => !!c.pv && /^(何|誰|どれ|どこ|いつ|どちら|どっち|どの|いくつ|だれ|なに|なん|どなた)$/.test(c.pv.b) || !!c.pv && /^(どれ|どこ|いつ|どちら|どっち|だれ)$/.test(c.pv.s),   // どれも…よりも: どれも is "any", not the first も of 〜も〜も
  'n5-033': c => !!c.pv && c.pv.p === '動詞',   // the だ of 富んだ is the past ending, not the copula
  'n2-003': c => c.text.slice(c.a1, c.a1 + 1) === 'に' || !(c.pv && c.pv.p === '動詞' && /^(基本形|連用タ接続)$/.test(c.pv.cf)) && !(c.pv && c.pv.s === 'た'),   // 〜た以上 "now that"; not 以上の10枚 / 150名以上 / これ以上 / 話は以上だ
  'n4-001': c => !!c.nx && c.nx.s === 'は' && c.t0.s === 'と',                                                  // the と of とは is not a quotation marker
  'n1-040': c => !!c.nx && (c.nx.p !== '記号' || c.nx.p1 === '空白'),                                                               // 〜とは as "to think that…!" ends the clause; とは言ってない / 昨日とは真逆 are と + は
  'n5-049': c => c.t0.s === 'で' && ((!!c.nx && /^ござ/.test(c.nx.s)) || (!!c.pv && c.pv.b === 'こと')),   // same two for the て/で-form
  'n5-074': c => (!!c.nx && /^ござ/.test(c.nx.s)) || (!!c.pv && c.pv.b === 'こと'),                           // でございます and ことで are the copula / で particle
  'kan-003': c => c.t0.p === '動詞',   // やんで (止む) is a verb, not Kansai やん
  'n5-019': c => !c.nxs || (c.nxs.p === '記号' && !/^[、,，]$/.test(c.nxs.s)) || /^(ばっ|がっ|ば)$/.test(c.nxs.s) || (!!c.pv && /^(何|どれ|これ|それ|あれ|誰|どこ|写真)$/.test(c.pv.s)),   // Kansai や (何や, どれや, 写真や) is the copula, not "A and B"
  'n5-045': c => c.t0.s === 'おう' || c.t0.s === 'ああ',                                                     // おう is a greeting here
  'n5-004': c => !!c.pv && /^(ホント|本当|ほんと)$/.test(c.pv.s),                                           // ホントに is an adverb
  'n2-040': c => /[一-鿿]/.test(c.text.slice(c.a0, c.a1)),                                                         // せいか in kana, not 成果
  'n1-095': c => !c.nx || c.nx.p === '記号' || c.nx.p1 === '非自立' || c.nx.p === '助動詞',                          // 一瞬にして…; not "make it X" (2人にしてくれ, あんみつにしてみた)
  'n3-039': c => !!c.pv && c.pv.p1 === '数',                                                                         // 215かける300 is multiplication
  'n3-020': c => c.text.slice(c.a1, c.a1 + 1) === 'は',                                                              // わけではない is its own point
  'n1-091': c => !(c.pv && (c.pv.p === '動詞' || c.pv.s === 'た')),                                                  // 〜上は ("now that") follows a verb, not 記録上は
  'n2-085': c => !(c.pv && c.pv.p === '動詞' && c.pv.cf === '基本形'),                                              // 見るにつけ; not 味方につけた
  'n2-031': c => !(c.pv && (c.pv.p === '形容詞' || c.pv.p1 === '形容動詞語幹' || /^(驚く|困る|あきれる|助かる|感心|残念|不思議)$/.test(c.pv.b))),   // 驚いたことに; not 取ることに成功
  'n3-031': c => !(c.pv && ((c.pv.p === '動詞' && c.pv.cf === '基本形') || (c.pv.p === '助動詞' && c.pv.b === 'ない' && c.pv.cf === '基本形'))),   // advice 〜ことだ follows a plain verb: not どういうことだ
  'n3-050': c => !/先生|様|さん|社長|部長|課長|殿|氏|お客|師匠|陛下/.test(c.text),                                   // honorific れる only where someone is being honoured; elsewhere it is the passive
  'n4-021': c => { const g = c.text.slice(c.a0, c.a1); return !/られ/.test(g) || /[さ]れ$|させら/.test(g) || c.last.s[0] === 'れ'; },        // potential 〜られる: 言われる / 嫌われる (五段 + れる) and 飲まされる are passives
  'n3-055': c => !(c.pv && (/^(動詞|形容詞|助動詞)$/.test(c.pv.p) || c.pv.s === 'の' || c.pv.p1 === '連体化')),         // 〜うちに after a verb / の, not "our house"
  'n3-060': c => !(c.pv && (c.pv.p1 === '数' || /[0-9０-９一二三四五六七八九十]$/.test(c.pv.s))),                       // 〜おきに after a number, not お気に
  'n2-036': c => !(c.pv && (c.pv.p === '動詞' || c.pv.p1 === 'サ変接続') && c.pv.s !== '手当'),                         // 〜次第 after a verb or action noun, not 手当たり次第
  'n3-106': c => /[」』”]$|[(（][\u30A0-\u30FF]+[)）]$/.test(c.text.slice(0, c.a0)) || !c.nxs || c.nxs.p === '記号' || /^(さ|の|よ|ね|な|ぞ|ぜ|って)$/.test(c.nxs.s) || (() => { const k = c.T.indexOf(c.last); return c.T.slice(k + 1, k + 5).some(x => x.p === '動詞' && /^(思う|思える|聞く|言う|聞こえる|感じる|知る|聞き|お聞き)$/.test(x.b)); })() || !(!!c.pv && c.pv.p !== '記号' && c.pv.p1 !== '非自立' && (c.pv.p === '名詞' || c.pv.p === '副詞' || (c.pv.p === '助詞' && /^(に|で|と|から|まで|へ|を)$/.test(c.pv.s)))),   // veto unless 〜だって (even) follows a word and the clause goes on (雨だって at the end, 〜だって思う, 〜だってさ are quotes / hearsay): 私だって, いつだって; not the sentence-opening excuse だって or 行くんだって (hearsay)
  'n5-075': c => c.t0.p === '助動詞',                                           // the く of たく is 〜たい, not an adverb
  'n4-092': c => !(c.pv && c.pv.p === '動詞'),   // 〜始める needs a verb stem before it; 戦争を始める is the verb 'start'
  'n5-069': c => !!c.pv && ((c.pv.s === 'の' && c.pv.p1 === '非自立') || (c.pv.p === '名詞' && (c.pv.p2 === '地域' || /.(館|港|駅|店|屋|院|園|場|所|空港|校|社|国|州|県|市|町|村|島|山|海|川|寺)$/.test(c.pv.s)))),              // the に of のに is not 〜に行く; a place + に行く is plain destination に
  'n3-103': c => SUFFIXED(c, /^(シャ|ジャ)$/, /^(医者|若者|役者|患者|芸者|記者)$/),                            // 者 as a suffix, not 医者 / 若者 as one word
  'n4-126': c => (!!c.pv && c.pv.s === '部') || SUFFIXED(c, /^ヤ$/, /^(部屋|母屋|小屋|屋根|屋敷|屋上|屋内|屋外|八百屋|問屋)?$/),                            // 屋 as a suffix, not 部屋
  'n3-104': c => SUFFIXED(c, /^(カ|ガ)$/, /^(実家|民家|隣家|生家|自家|大家|分家|本家|旧家|借家|空き家|持ち家|貸家|廃家|一家|家|国家)$/),                            // 家 as a suffix, not 建築家 as a noun
  'n1-074': c => /[一-鿿]/.test(c.text.slice(c.a0, c.a1).slice(0, 1)) || (!!c.nxs && c.nxs.p !== '記号'),   // ものを in kana, not 物を; regret ものを ends the clause (低いものを 作った is the noun)      // ものを in kana, not 物を
  'n2-101': c => c.t0.p1 === '接尾',                                         // もので, not the suffix もの (恋愛もの)
  'n4-130': c => !(!!c.pv && (c.pv.p === '形容詞' || c.pv.p1 === '形容動詞語幹') && c.t0.p === '助動詞'),   // only the noun ending 〜さ (優しさ), not the casual filler さ
  'cas-015': c => !!c.pv && (c.pv.p === '形容詞' || c.pv.p1 === '形容動詞語幹') && c.t0.p === '助動詞',   // 多さ: the noun ending 〜さ, not the casual filler さ
  'n2-042': c => !!c.pv && c.pv.s === 'ため',   // ためだけに is "only in order to", not 〜だけに "precisely because"
  'n2-002': c => !!c.pv && c.pv.p === '助詞' && c.pv.s !== 'の',   // あまり得意ではない (not very) is the adverb; 〜のあまり / 驚くあまり is the point
  'n1-038': c => !PERCEIVE_RE.test(nextVerbOf(c)) && !/ありがとう|恐れ入|申し訳|すみません|お越し|ご苦労|感謝/.test(c.text.slice(c.a1, c.a1 + 12)),   // ところを "just as (you were) busy / caught doing" follows a noticing or interrupting verb; すばらしいところを紹介 is the noun ところ
  'n3-084': c => !PERCEIVE_RE.test(nextVerbOf(c)) && !/来|電話|連絡|着/.test(nextVerbOf(c)),
  'n4-082': c => !!c.pv && c.pv.p === '助詞' && /^(て|で)$/.test(c.pv.s),   // 飲んでみたい is てみる + たい, not みたいだ
  'n2-100': c => !!(c.nxs || c.nx) && (c.nxs || c.nx).p === '名詞',                                // ものの + noun is 物の
  'n3-097': c => !!c.nx && /^(戻|返)/.test(c.nx.b || ''),                    // 元に戻す is "put back"
  'n5-078': c => !!c.nx && c.nx.p === '名詞',                                // 好き勝手
  'n4-100': c => c.last.p !== '動詞',                                        // がする, not がさ
  'n3-014': c => c.t0.p1 === '接尾' || (!!c.nx && (c.nx.s === 'の' || c.nx.p === '名詞' || (c.nx.p === '助詞' && /^(は|が|を|も|に|で|と)$/.test(c.nx.s)))),   // もの+は/が/を is the noun 物 (ものは たくさん)   // explanatory もの, not 恋愛もの / ものの言い方
  'n1-049': c => !(c.pv && c.pv.cf === '基本形'),                            // なり after a plain-form verb
};
const ARB = [
  { ids: ['cas-014', 'n5-073', 'n4-015'], pick: c => {   // 必要な要素 / ちょっと冷えてるな / 言うな
      if (c.tok.p === '助動詞') return 'n5-073';
      const pv = c.pv; if (c.tok.p === '助詞' && pv && pv.p === '動詞' && pv.cf === '基本形' && !NO_BAN.has(pv.b) && pv.p1 !== '非自立') return 'n4-015';
      return 'cas-014'; } },
  { ids: ['n3-012', 'n5-036'], pick: c => /^([？?]|(です|ッス|っす)か)/.test(nxText(c)) ? 'n3-012' : 'n5-036' },   // じゃない？ asks for agreement; otherwise it is "is not"
  { ids: ['n4-014', 'n4-019'], pick: c => /^[？?]/.test(nxText(c)) ? 'n4-014' : 'n4-019' },   // の? asks; の explains
  { ids: ['n3-015', 'n4-003'], pick: c => c.pv && ((c.pv.p === '動詞' && c.pv.cf === '基本形') || (c.pv.p === '助動詞' && c.pv.b === 'ない')) && isEnd(c.T, c.i1) ? 'n3-015' : 'n4-003' },   // 〜こと。 as an order only at the end of a sentence
  { ids: ['n5-049', 'n5-074'], pick: c => c.tok.p === '助動詞' || (c.pv && c.pv.p === '形容詞') ? 'n5-074' : 'n5-049' },   // くて / copula で, or the plain て-form
  { ids: ['n5-046', 'n5-071'], pick: c => c.tok.p === '形容詞' && !(c.pv && (c.pv.p === '動詞' || c.pv.p === '助動詞')) ? 'n5-071' : 'n5-046' },   // the adjective ない (関係ない) or the ending ない (やってけない)
  { ids: ['n5-016', 'n5-095'], pick: c => c.pv && c.pv.p === '名詞' && c.pv.p1 !== '非自立' ? 'n5-016' : 'n5-095' },   // 昔から (from) or いいから (so)
  { ids: ['n4-106', 'n5-077'], pick: c => /どっち|どちら|どれ|これ|それ|あれ|何|同じ|一つ|ひとつ/.test(c.before.slice(-2).map(x => x.s).join('')) ? 'n4-106' : 'n5-077' },   // どっちかにしろ (choose) or 帳消しにする (turn into)
  { ids: ['n2-117', 'n5-017'], pick: c => (c.pv && c.pv.p === '助詞' && /^(に|へ|で|と|を)$/.test(c.pv.s)) || (c.nx && /^(も|さえ|でも)$/.test(c.nx.s)) ? 'n2-117' : 'n5-017' },   // 子供にまで (even) or 完成まで (until)
  { ids: ['n3-018', 'n4-053', 'n4-081'], pick: c => { const pv = c.pv; if (c.tok.s === 'に' && pv && ((pv.p === '動詞' && pv.cf === '基本形') || (pv.p === '助動詞' && pv.b === 'ない')) && /する|なる|言う|頼む|願う|祈る|注意|気をつけ|心がけ|努め/.test(c.after.slice(0, 3).map(x => x.b).join(''))) return 'n4-053'; return c.nx && /^(だ|です|で)$/.test(c.nx.s) ? 'n4-081' : 'n3-018'; } },
  { ids: ['n3-049', 'n4-021', 'n4-029', 'n3-050'], pick: (c, here) => c.before.slice(-2).some(x => x.p1 === 'サ変接続') ? (here.some(o => o.id === 'n4-029') ? 'n4-029' : 'none') : null },   // する after a noun is the passive of する: the passive card or nothing   // 招待された: the passive of する, nothing more
  { ids: ['n5-048', 'n5-071'], pick: c => c.tok.p === '形容詞' && !(c.pv && (c.pv.p === '助動詞' || c.pv.p === '動詞' || c.pv.s === 'で')) ? 'n5-071' : 'n5-048' },
  { ids: ['n4-059', 'n4-077'], pick: c => /^([？?]|どう)/.test(nxText(c)) ? 'n4-077' : 'n4-059' },   // 〜たら？ as a suggestion only when it asks
  { ids: ['n1-025', 'n4-037'], pick: c => c.tok.p !== '助詞' && T0(c).s === 'で' ? 'n1-025' : 'n4-037' },   // であれ (copula) is not てある
  { ids: ['cas-008', 'n5-071'], pick: () => 'n5-071' },   // でかすぎない: an adjective, not っていうか
  { ids: ['n5-028', 'n3-006', 'n4-008'], pick: c => /ほど/.test(c.T.slice(c.i0, c.i1 + 1).map(x => x.s).join('')) ? 'n4-008' : 'n5-028' },
  { ids: ['n4-082', 'cas-009'], pick: () => 'n4-082' },
];
// 〜に〜がいる / 〜は〜にいる need their own words in front of the verb
const CTX = {
  'n5-083': c => { const k = c.before.findIndex(x => x.p === '助詞' && x.s === 'に'); return k >= 0 && c.before.slice(k).some(x => x.p === '助詞' && x.s === 'が'); },
  'n5-084': c => { const k = c.before.findIndex(x => x.p === '助詞' && (x.s === 'は' || x.s === 'も')); return k >= 0 && c.before.slice(k).some(x => x.p === '助詞' && x.s === 'に'); },
};
function arbitrate(out, T) {
  const groups = new Map();
  out.forEach(o => { const key = o.segs.map(x => x.join('-')).join(','); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o); });
  const drop = new Set();
  for (const grp of groups.values()) {
    if (grp.length < 2) continue;
    const a = grp[0].segs[0][0], b = grp[0].segs[grp[0].segs.length - 1][1];
    let i0 = 0; while (i0 < T.length - 1 && T[i0].st + T[i0].s.length <= a) i0++;
    let i1 = i0; while (i1 + 1 < T.length && T[i1 + 1].st < b) i1++;
    const c = around(T, i0, i1); let live = grp.slice();
    for (const o of grp) if (CTX[o.id] && !CTX[o.id](c)) { drop.add(o); live = live.filter(x => x !== o); }
    for (const r of ARB) {
      const here = live.filter(o => r.ids.includes(o.id)); if (here.length < 2) continue;
      const keep = r.pick(c, here); if (!keep || (keep !== 'none' && !here.some(o => o.id === keep))) continue;
      for (const o of here) if (o.id !== keep) { drop.add(o); live = live.filter(x => x !== o); }
    }
    if (live.length > 1) { const spec = live.filter(o => !GENERIC.has(o.id)); if (spec.length) live.filter(o => GENERIC.has(o.id)).forEach(o => drop.add(o)); }
  }
  for (let k = out.length - 1; k >= 0; k--) if (drop.has(out[k])) out.splice(k, 1);
}

// ---- small endings the word-by-word matcher misses: ていただく, casual てん / てません, たい stems, causative, すぎる, でも (even), わけ, a lone たり
// where two points claim the same words, the more specific one keeps them (winner: the points it takes the words from)
const PRIO = { 'n5-074': ['n5-071'], 'n4-123': ['n5-043', 'n5-090'], 'n5-076': ['n5-047'], 'n4-043': ['n5-047'], 'n4-032': ['n5-047', 'n4-024'], 'n4-040': ['n5-047'], 'n4-030': ['n5-047', 'n5-077'], 'n3-029': ['n4-024', 'n5-047'],
  'n4-086': ['n5-038'], 'n4-027': ['n5-038'], 'n4-065': ['n5-036'], 'n1-004': ['n4-020'], 'n3-020': ['n4-020'], 'n4-018': ['n4-020'], 'n4-017': ['n5-070'], 'n4-029': ['n3-049'], 'n5-061': ['n5-047'] };
function overlaps(out) {
  const ext = o => [o.segs[0][0], o.segs[o.segs.length - 1][1]];
  for (let k = out.length - 1; k >= 0; k--) {
    const o = out[k], [a, b] = ext(o);
    const win = out.find(q => q !== o && PRIO[q.id] && PRIO[q.id].includes(o.id) && (() => { const [c, d] = ext(q); if (!(c < b && a < d)) return false; if (q.id === 'n5-061' && o.id === 'n5-047') return !(c <= a && d >= b) || c !== a; return true; })());
    if (win && !(o.id === 'n5-071' && !/く$/.test(''))) out.splice(k, 1);
  }
}
function endings(T, text, out, crossesEnd) {
  // 売っていた: the past た belongs to ている, as it does to the passive
  for (const o of out) if (o.id === 'n5-061' || o.id === 'n5-063') { const b = o.segs[o.segs.length - 1][1], t = T.find(x => x.st === b); if (t && t.s === 'た' && t.p === '助動詞') o.segs[o.segs.length - 1][1] = b + 1; }
  // でしょう / ましょう / みよう: the う that ends a volitional form is part of the point that ends just before it
  for (const o of out) { const b = o.segs[o.segs.length - 1][1], mid = T.find(x => x.st < b && x.st + x.s.length === b + 1 && x.s.endsWith('よう') && b - x.st === x.s.length - 1); if (mid && /^(でみよ|てみよ)/.test(text.slice(o.segs[0][0], b))) { o.segs[o.segs.length - 1][1] = b + 1; continue; } const t = T.find(x => x.st === b), last = T.find(x => x.st + x.s.length === b); if (t && t.s === 'う' && t.p === '助動詞' && last && (/^(でしょ|だろ|ましょ)$/.test(last.s) || /よ$/.test(last.s))) o.segs[o.segs.length - 1][1] = b + 1; }
  // しか〜ません: the negative of しか〜ない
  for (let i = 0; i < T.length; i++) { const t = T[i]; if (t.s !== 'しか' || t.p !== '助詞' || out.some(o => o.id === 'n5-027' && o.segs[0][0] === t.st)) continue; for (let j = i + 1; j < T.length && j < i + 8; j++) { if (T[j].p === '記号' && /[。！？!?、]/.test(T[j].s)) break; if (T[j].s === 'ませ' && T[j + 1] && T[j + 1].s === 'ん') { out.push({ id: 'n5-027', segs: [[t.st, t.st + 2], [T[j].st, T[j + 1].st + 1]], alt: -1 }); break; } } }
  for (const o of out) if (o.id === 'n4-085') { const e = o.segs[o.segs.length - 1][1], m = /^しれ(ません|ない|なかった|ないです)/.exec(text.slice(e)); if (m) { o.id = 'n4-084'; o.segs = [[o.segs[0][0], e + m[0].length]]; } }   // かもしれません is its own point
  for (let k = out.length - 1; k >= 0; k--) if (out.findIndex(q => q.id === out[k].id && q.segs[0][0] === out[k].segs[0][0]) !== k) out.splice(k, 1);
  const ov = (id, a, b) => out.some(o => o.id === id && o.segs.some(([x, y]) => x < b && y > a));
  const drop = (ids, a, b) => { for (let k = out.length - 1; k >= 0; k--) { const o = out[k]; if (ids.includes(o.id) && o.segs[0][0] >= a && o.segs[o.segs.length - 1][1] <= b) out.splice(k, 1); } };
  const add = (id, a, b, alt) => { const g = byId.get(id); if (!g || crossesEnd([[a, b]]) || ov(id, a, b)) return false; out.push({ id, segs: [[a, b]], alt: alt >= 0 && g.alt.length ? altPick(g.alt, alt, text.slice(a, b)) : -1 }); return true; };
  const verbish = t => !!t && /^(動詞|形容詞|助動詞)$/.test(t.p);
  for (let i = 0; i < T.length; i++) {
    const t = T[i], pv = T[i - 1], nx = T[i + 1], nn = T[i + 2];
    // casual ている: なめてん(のか), 片付いてません
    if (t.s === 'てん' && t.p === '動詞' && t.p1 === '非自立' && verbish(pv)) { const [a, b] = CSPAN(T, i, i); drop(['n5-049', 'n5-047'], a, b); add('n5-061', a, b, 0); }
    if ((t.s === 'て' || t.s === 'で') && t.p === '助詞' && verbish(pv) && nx && nx.s === 'ませ' && nn && nn.s === 'ん') { const [a, b] = CSPAN(T, i, i); drop(['n5-049'], a, b); add('n5-061', a, b, -1); }
    // ていただく / ていただけますか (polite てもらう)
    if ((t.s === 'て' || t.s === 'で') && t.p === '助詞' && t.p1 === '接続助詞' && verbish(pv) && nx && /^いただ/.test(nx.s) && /^いただ[くけ]/.test(nx.b || '')) {
      let j = i + 1; const caus = out.some(o => o.id === 'n3-051' && o.segs.some(([x, y]) => x < T[j].st + T[j].s.length && y > t.st));
      if (!caus) {
        if (/^いただけ$/.test(nx.s) && T[j + 1] && /^(ます|ませ)$/.test(T[j + 1].s)) { j += 1; if (T[j + 1] && T[j + 1].s === 'ん') j++; if (T[j + 1] && T[j + 1].s === 'か') j++; const [a, b] = CSPAN(T, i, j); if (/か$/.test(T[j].s)) { drop(['n5-049', 'n5-041', 'n5-042', 'n5-020'], a, b); add('n4-045', a, b, -1); } else { const [a2, b2] = CSPAN(T, i, i + 1); drop(['n5-049'], a2, b2); add('n4-044', a2, b2, 0); } }
        else { const j2 = T[i + 2] && /^(た|て|ます|ませ)$/.test(T[i + 2].s) ? i + 2 : i + 1; const [a, b] = CSPAN(T, i, j2); drop(['n5-049', 'n5-047', 'n5-041'], a, b); add('n4-044', a, b, 0); }
      }
    }
    // たい in its other shapes: たかった, たくて, たくない (one word) and 言いたそう
    if (t.p === '助動詞' && t.b === 'たい' && t.s !== 'たい' && /^た/.test(t.s) && pv && pv.p === '動詞' && pv.s !== 'っ') { const [a, b] = CSPAN(T, i, i); const j = /^たかっ$/.test(t.s) && nx && nx.s === 'た' ? i + 1 : i; const [a2, b2] = CSPAN(T, i, j); drop(['n5-047'], a2, b2); add('n5-053', a2, b2, -1); }
    if (t.s === 'た' && t.p === '助動詞' && nx && nx.s === 'そう' && verbish(pv) && pv.cf === '連用形') { const [a, b] = CSPAN(T, i, i); drop(['n5-047'], pv.st, b); add('n5-053', a, b, -1); }
    // causative やらせて, plus causative-passive 飲まされた / 買わされて (not 話される, which is the passive of 話す)
    if (t.p === '動詞' && t.p1 === '接尾' && t.b === 'せる' && pv && pv.p === '動詞' && pv.cf === '未然形' && !(nx && /^(られ|れ)/.test(nx.s))) { const [a, b] = CSPAN(T, i - 1, i); add('n4-030', a, b, -1); }
    if (t.p === '動詞' && t.p1 === '接尾' && t.b === 'れる' && pv && pv.p === '動詞' && pv.cf === '未然形' && /さ$/.test(pv.s) && pv.s.length > 1 && /[わまかがばた]す$/.test(pv.b || '')) { const [a, b] = CSPAN(T, i - 1, i); const k = out.findIndex(o => o.id === 'n4-029' && o.segs[0][0] === a); if (k >= 0) out[k].id = 'n3-048'; }
    // 考えすぎて / 食べすぎた
    if (t.p === '動詞' && (t.p1 === '非自立' || t.p1 === '接尾') && t.b === 'すぎる' && pv && (verbish(pv) || pv.p1 === '形容動詞語幹')) { const [a, b] = CSPAN(T, i, i); add('n4-088', a, b, -1); }
    // ちまう (rough てしまう)
    if (t.p === '動詞' && t.p1 === '非自立' && /^(ちま|じま)/.test(t.s) && verbish(pv)) { const j = nx && /^(た|て)$/.test(nx.s) ? i + 1 : i; const [a, b] = CSPAN(T, i, j); drop(['n5-047', 'n5-049', 'n4-035'], a, b); add('n4-035', a, b, 1); }
    // 駄目でも, 子供でも: "even" after a noun when it is not an offer
    if (t.s === 'でも' && t.p === '助詞' && pv && pv.p === '名詞' && !/^(何|誰|どこ|いつ|どれ|どちら|どんな|いくら)$/.test(pv.b) && T.slice(i + 1, i + 4).some(x => /^(いい|よい|良い|大丈夫|構う|かまう|できる|出来る|分かる|わかる|ある|いる|ない|だ|です)$/.test(x.b || x.s) || /^(いい|よい)$/.test(x.s)) && !/ませんか|ましょう|ようか|ようよ|たらどう/.test(T.slice(i + 1, i + 8).map(x => x.s).join(''))) { const [a, b] = CSPAN(T, i, i); if (!out.some(o => (o.id === 'n5-031' || o.id === 'n4-006') && o.segs.some(([x, y]) => x < b && y > a))) add('n4-006', a, b, -1); }
    // わけじゃない / わけです
    if (t.s === 'わけ' && t.p === '名詞') {
      if (nx && (nx.s === 'じゃ' || nx.s === 'じゃあ') && nn && /^(ない|なかっ|ありません)/.test(nn.s)) { const [a, b] = CSPAN(T, i, i + 2); drop(['n5-036', 'n5-032'], a, b); add('n3-021', a, b, -1); }
      else if (nx && nx.p === '助動詞' && /^(です|だ|でし|だっ)/.test(nx.s) && !(nn && nn.s === 'は')) { const [a, b] = CSPAN(T, i, i + 1); add('n3-020', a, b, -1); }
    }
    // こんなの売れるのかな: の = "a thing" after こんな / そんな, before a verb
    if (t.s === 'の' && t.p === '名詞' && pv && /^(こんな|そんな|あんな|どんな)$/.test(pv.s) && nx && nx.p === '動詞') { const [a, b] = CSPAN(T, i, i); add('n4-002', a, b, -1); }
    // たり on its own: 付けたりとか
    if (/^(たり|だり)$/.test(t.s) && t.p === '助詞' && t.p1 === '並立助詞' && (verbish(pv) || (pv && pv.s === 'ん' && T[i - 2] && T[i - 2].p === '形容詞' || (pv && pv.s === 'ん' && T[i - 2] && T[i - 2].p === '動詞')))) { const [a, b] = CSPAN(T, i, i); add('n5-068', a, b, -1); }
  }
}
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
          if (REJECT[g.id] && REJECT[g.id]({ T, t0: T[m.i0], last: T[m.i], nx: T[m.i + 1] || null, pv: prevContent(T, m.i0), a0: m.at[0][0], a1: m.at[m.at.length - 1][1], text })) continue;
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
          if (REJECT[g.id]) { const c = { T, t0: T[m.i0], last: T[m.i], nx: T[m.i + 1] || null, nxs: nextNoSpace(T, m.i), pv: prevContent(T, m.i0), a0: m.at[0][0], a1: m.at[m.at.length - 1][1], text }; if (REJECT[g.id](c)) continue; }
          const t0 = T[m.i0], one = m.at.length === 1 && m.at[0][1] - m.at[0][0] === 1;   // the match is one letter
          if (one && !/^(助詞|助動詞)$/.test(t0.p)) continue;                                  // a one-letter match is a particle or an ending, never part of a word
          if (one && g.cat !== 'Particle' && t0.p === '助詞' && /^(格助詞|並立助詞|係助詞|連体化)$/.test(t0.p1)) continue;   // case, listing, topic and possessive particles belong to the particle points
          const key = g.id + '@' + m.at[0][0]; if (seen.has(key)) continue; seen.add(key);
          out.push({ id: g.id, segs: m.at.map((x, q) => [x[0], q === m.at.length - 1 && (g.id === 'n4-050' || g.id === 'n4-032') && T[m.i + 1] && T[m.i + 1].s === 'た' && T[m.i + 1].p === '助動詞' && T[m.i + 1].st === x[1] ? x[1] + 1 : x[1]]), alt: ak >= 0 ? altPick(g.alt, ak, matched(m)) : -1 });
        }
      }
    }
    // where a word-tag rule found casual speech (なんか the filler, だって the excuse), another point on exactly the same letters is a misreading
    const ruled = new Set(out.filter(o => o.rule).map(o => JSON.stringify(o.segs)));
    for (let k = out.length - 1; k >= 0; k--) if (!out[k].rule && ruled.has(JSON.stringify(out[k].segs))) out.splice(k, 1);
    // look-alike points on exactly the same letters: keep the one the neighbouring words point to
    arbitrate(out, T);
    for (let k = out.length - 1; k >= 0; k--) {   // the plain past た / だ is only the ending of a longer point (される, させられる, たい): drop it when it half-overlaps one
      const o = out[k]; if (o.id !== 'n5-047') continue;
      const [a0, a1] = [o.segs[0][0], o.segs[o.segs.length - 1][1]];
      if (out.some(q => q !== o && /^(n4-029|n3-048|n3-049|n3-050)$/.test(q.id) && q.segs.some(([b0, b1]) => b0 < a1 && b1 > a0 && (b0 < a0 || b1 < a1) && b1 <= a1 + 0 && b1 > a0))) out.splice(k, 1);
    }
    for (const o of out) if (o.id === 'n3-049') { const t = T.find(x => x.st === o.segs[0][0]), pv = t && prevContent(T, T.indexOf(t)); if (pv && pv.p1 === 'サ変接続' && !out.some(q => q.id === 'n4-029' && q.segs[0][0] === o.segs[0][0])) o.id = 'n4-029'; }   // 招待された is the plain passive of する
    endings(T, text, out, crossesEnd);
    overlaps(out);
    // a point inside a longer one (the て of てしまう, the の and で of ので) is part of that one
    const span = o => [o.segs[0][0], o.segs[o.segs.length - 1][1]], size = o => o.segs.reduce((n, x) => n + x[1] - x[0], 0);
    // a vocab-only point (Fillers) has done its job above (keeping えーと and the filler あの from being misread); the word itself is your Fillers vocab card
    for (let k = out.length - 1; k >= 0; k--) if (!(opt && opt.keepVocab) && byId.get(out[k].id) && byId.get(out[k].id).vocabOnly) out.splice(k, 1);   // tests pass keepVocab to see them
    // 私は…使うことができました: the が belongs to こと / の (it is not the Bが of AはBが)
    for (let q = out.length - 1; q >= 0; q--) { const o = out[q]; if (o.id !== 'n4-105' || o.segs.length < 2) continue; const k = T.findIndex(x => x.st === o.segs[o.segs.length - 1][0]), b = T[k - 1]; if (b && (b.s === 'こと' || (b.s === 'の' && b.p1 === '非自立'))) out.splice(q, 1); }
    // 何を考えているのか(は分からない), 休みなのかもしれない: the explaining / nominalizing の is part of the か point, not a bare gap in front of it
    for (const o of out) if ((o.id === 'n4-004' || o.id === 'n4-084') && o.segs.length === 1) { const k = T.findIndex(x => x.st === o.segs[0][0]), no = T[k - 1], bf = T[k - 2]; if (k > 1 && no.s === 'の' && no.p === '名詞' && no.p1 === '非自立' && (/^(動詞|形容詞|助動詞)$/.test(bf.p) || bf.s === 'な')) o.segs[0][0] = no.st; }
    // a reading written in brackets after a word (宿主(やどぬし)) is not Japanese to match grammar in
    const brk = [...text.matchAll(/[（(][\u3041-\u3096\u30FC\u30FB]+[）)]/g)].map(m => [m.index, m.index + m[0].length]);
    if (brk.length) for (let k = out.length - 1; k >= 0; k--) if (brk.some(([x, y]) => out[k].segs[0][0] >= x && out[k].segs[0][0] < y)) out.splice(k, 1);
    const keep = out.filter(o => { const [a, b] = span(o), n = size(o); return !out.some(q => q !== o && size(q) > n && span(q)[0] <= a && span(q)[1] >= b && o.segs.every(([x, y]) => q.segs.some(([u, v]) => u <= x && v >= y))); });
    return keep.sort((a, b) => a.segs[0][0] - b.segs[0][0] || (b.segs[b.segs.length - 1][1] - b.segs[0][0]) - (a.segs[a.segs.length - 1][1] - a.segs[0][0]));
  }
  root.JLSG = { find, byId, PTS };
})(typeof self !== "undefined" ? self : this);
