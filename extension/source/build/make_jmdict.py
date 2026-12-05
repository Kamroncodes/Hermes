"""Builds extension/jmdict.json (compact lookup file) from the unmodified JMdict-simplified JSON,
and tags each entry with a JLPT level (N5..N1) from the per-level word lists in input/jlpt/.
Usage (from the folder that contains input/ and extension/):
    unzip input/jmdict-eng-common-3.6.2.json.zip -d input/
    python3 build/make_jmdict.py
Entry layout in the output: [kanji forms, kana forms, [[parts of speech, gloss], ...], common 0/1, JLPT level 5..1 or 0,
 optional: the JLPT list's own spelling when it differs from the entry's first spelling].
"""
import json, re, csv, os
d = json.load(open('input/jmdict-eng-common-3.6.2.json', encoding='utf8'))
tags = d['tags']
used = set(); E = []; I = {}
def simp(t):
    t = re.sub(r' \([a-z]+\)$', '', t); return t.replace(' (common)', '')
for w in d['words']:
    kj = [k['text'] for k in w['kanji']]; kn = [k['text'] for k in w['kana']]
    common = 1 if any(k.get('common') for k in w['kanji'] + w['kana']) else 0
    senses = []
    for s in w['sense'][:6]:
        g = '; '.join(x['text'] for x in s['gloss'][:5])
        pos = s['partOfSpeech']; used.update(pos)
        senses.append([pos, g])
    idx = len(E); E.append([kj, kn, senses, common, 0])
    for f in set(kj + kn): I.setdefault(f, []).append(idx)

# ---- JLPT levels: word lists by level (unofficial lists compiled by Jonathan Waller, via open-anki-jlpt-decks) ----
def hira(s): return re.sub(r'[ァ-ヶ]', lambda m: chr(ord(m.group(0)) - 0x60), s)
def clean(t): return re.sub(r'\s+', '', re.sub(r'[(（][^)）]*[)）]', '', t))
def variants(t): return [v for v in (clean(x) for x in re.split(r'[;；]', t)) if v and not re.search(r'[～〜~]', v)]
# Each list row is matched to exactly ONE dictionary entry:
#  - a row written with kanji only matches entries that have that kanji spelling AND one of the row's readings;
#  - a row written in kana only matches entries that have that exact kana (not other words that merely share a reading);
#  - when several entries qualify, the one whose English meanings best match the row's meaning wins,
#    then a common word, then one where the row's form is the main spelling, then the earliest entry.
# The entry also keeps the row's own spelling (6th field), so lists can show the word as the JLPT list writes it.
STOP = set('a an the to of in on at for and or be is are as by it its e g esp etc'.split())
def words(t): return {w for w in re.findall(r"[a-z]+", t.lower()) if w not in STOP and len(w) > 1}
def score(i, e, rd, part):
    x = E[i]; gw = words(' '.join(g for _, g in x[2]))
    return (len(words(part) & gw),
            1 if hira(x[1][0]) == rd else 0,                       # the row's reading is the entry's main reading
            x[3],                                                  # common word
            1 if (x[0][:1] == [e]) or (not x[0] and hira(x[1][0]) == hira(e)) else 0,   # the row's spelling is the entry's main spelling
            -i)
level = {}   # entry index -> easiest level it appears at (higher number = easier)
spell = {}   # entry index -> the list's own spelling, from the easiest level's row
extra = {}   # (expression, reading) -> [level, meaning] for list words JMdict (common) does not have
stats = {n: [0, 0] for n in (5, 4, 3, 2, 1)}
rowlog = []

for n in (5, 4, 3, 2, 1):
    path = f'input/jlpt/n{n}.csv'
    if not os.path.exists(path): continue
    for row in csv.DictReader(open(path, encoding='utf8')):
        exps = variants(row['expression']); rds = [hira(r) for r in variants(row['reading'])] or [hira(e) for e in exps]
        if not exps: continue
        meaning = re.sub(r'\s+', ' ', row.get('meaning', '')).strip()
        parts = [p for p in re.split(r'[;；]', meaning) if p.strip()] or [meaning]
        def match(exps, rds):
            chosen = []
            for e in exps:   # each spelling on the row (e.g. "そうして; そして") is matched on its own
                kan = bool(re.search(r'[\u4E00-\u9FFF]', e))
                for rd in (rds if kan else [hira(e)]):   # and each of its readings (何: なん; なに)
                    if kan: cand = [i for i in I.get(e, []) if e in E[i][0] and rd in {hira(k) for k in E[i][1]}]
                    else: cand = [i for i in dict.fromkeys(I.get(e, []) + I.get(hira(e), [])) if rd in {hira(k) for k in E[i][1]}]
                    if not cand: continue
                    # one entry per meaning the row lists that clearly fits ("coat; court" -> both コート), else the single best entry
                    picks = [max(cand, key=lambda i: score(i, e, rd, p)) for p in parts]
                    best = max(cand, key=lambda i: score(i, e, rd, meaning))
                    # an extra entry only when it fits one of the meanings AND the row's reading is its main reading (keeps 左右 out of そう)
                    picks = [i for i, p in zip(picks, parts) if score(i, e, rd, p)[0] > 0 and (i == best or score(i, e, rd, p)[1])]
                    for i in dict.fromkeys([best] + picks):
                        if i not in chosen: chosen.append(i)
            return chosen
        chosen = match(exps, rds)
        if not chosen:
            # Second try for rows written differently from the dictionary: "回る、回す" (two words in one row),
            # "～だて" (affix marks), "運動 / うんどうする" (a する verb listed with する), "こぴーする" (a loanword
            # written in hiragana), "お酒" (polite お/ご prefix). The row then counts for the plain dictionary word.
            kata = lambda t: ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in t)
            def alts(t):
                out = []
                for x in re.split(r'[、,，]', t):
                    x = re.sub(r'[～〜~]', '', x).strip()
                    if not x: continue
                    out.append(x)
                    y = re.sub(r'する$', '', x)
                    if y and y != x: out.append(y)
                    for z in list(out[-2:]):
                        if re.match(r'^[ぁ-ゖー]+$', z) and 'ー' in z: out.append(kata(z))
                        if re.match(r'^[おご].', z): out.append(z[1:])
                return list(dict.fromkeys(out))
            exps2 = [y for x in (exps or [row['reading']]) for y in alts(x)] + [y for x in variants(row['reading']) for y in alts(x) if re.search('ー', y)]
            rds2 = [hira(y) for x in variants(row['reading']) for y in alts(x)] or [hira(e) for e in exps2]
            chosen = match(list(dict.fromkeys(exps2)), list(dict.fromkeys(rds2)))
            if chosen: exps = exps2 + exps
        rowlog.append([n, row['expression'], row['reading'], meaning, chosen])
        if chosen:
            for i in chosen:
                if level.get(i, 0) < n: level[i] = n; spell[i] = next((x for x in exps if x in E[i][0] or hira(x) in {hira(k) for k in E[i][1]}), exps[0])
            stats[n][0] += 1
        else:
            key = (exps[0], rds[0])
            if key not in extra or extra[key][0] < n: extra[key] = [n, meaning]
            stats[n][1] += 1
# ---- Second list: Tagaini Jisho's JLPT lists (CC BY-SA 3.0; https://github.com/Gnurou/tagainijisho, src/core/jmdict/jlpt-n*.csv).
# They name each word by its JMdict entry id, so no spelling matching is needed. The easier level of the two lists wins.
ID = {w['id']: i for i, w in enumerate(d['words'])}
wal = dict(level)          # Waller level per entry, before Tagaini
tag = {}                   # Tagaini level per entry
for n in (5, 4, 3, 2, 1):
    path = f'input/tagaini/jlpt-n{n}.csv'
    if not os.path.exists(path): continue
    for line in open(path, encoding='utf8'):
        i = ID.get(line.strip())
        if i is not None and tag.get(i, 0) < n: tag[i] = n
for i, n in tag.items():
    if level.get(i, 0) < n:
        level[i] = n
        if i not in spell: spell[i] = (E[i][0] or E[i][1])[0]
for i, n in level.items():
    E[i][4] = n
    sp = spell[i]
    if not ((E[i][0] and E[i][0][0] == sp) or (not E[i][0] and E[i][1] and E[i][1][0] == sp)): E[i].append(sp)
# ---- Hand curation (input/curate.json): fixes decided while reviewing the combined list.
# drop_extra: list rows that only repeat a dictionary word; edit_extra: fill in list rows the dictionary lacks;
# level: own level calls (0 = off the list); show: how the word is written in the list (modern spelling, kana);
# kana: usually written in kana, so show the kana and keep the kanji as a note; group: forms of one word on one card;
# note: extra lines shown with the word.
CUR = json.load(open('input/curate.json', encoding='utf8')) if os.path.exists('input/curate.json') else {}
nk = lambda x: hira(re.sub(r'\s', '', x))
dropx = {(nk(a), nk(b)) for a, b in CUR.get('drop_extra', [])}
editx = {(a, b): c for a, b, c in CUR.get('edit_extra', [])}
for (ex, rd), (n, meaning) in extra.items():
    if (nk(ex), nk(rd)) in dropx: continue
    kanji = [ex] if re.search(r'[一-鿿]', ex) else []; rds = [rd]; ed = editx.get((ex, rd), {})
    if not kanji and re.search(r'[ァ-ヶ]', ex): rds = [ex]   # loanwords stay in katakana
    kanji = ed.get('k', kanji); rds = ed.get('r', rds); meaning = ed.get('g', meaning)
    idx = len(E); E.append([kanji, rds, [[[], meaning or '']], 0, n])
    for f in set(kanji + rds + [hira(x) for x in rds]): I.setdefault(f, []).append(idx)
for k, r, g, n in CUR.get('add', []):   # words a list meant but the dictionary file lacks
    idx = len(E); E.append([k, r, [[[], g]], 0, n]); level[idx] = n
    for f in set(k + r + [hira(x) for x in r]): I.setdefault(f, []).append(idx)
NOTE = {}; GRP = {}; BAD = []; BADI = len(E); E.append([[], ['?'], [[[], '']], 0, 0])
def find(form, rd, hint=None):
    h = hira(rd); kan = bool(re.search(r'[一-鿿々]', form))
    c = [i for i in dict.fromkeys(I.get(form, []) + I.get(hira(form), []) + I.get(rd, []) + I.get(h, []))
         if h in {hira(k) for k in E[i][1]} and (form in E[i][0] or (len(E[i]) > 5 and E[i][5] == form) or (not kan and hira(form) in {hira(k) for k in E[i][1]}))]
    if len(c) > 1: c = [i for i in c if E[i][4]] or c
    if len(c) > 1 and hint: c = [i for i in c if any(hint in str(g[1]) for g in E[i][2])] or c
    if len(c) > 1: c = [i for i in c if form in E[i][0][:1] or (len(E[i]) > 5 and E[i][5] == form)] or c
    if len(c) != 1: BAD.append((form, rd, [(i, E[i][0][:1], E[i][1][:1], str(E[i][2][0][1])[:30], E[i][4]) for i in c])); return BADI
    return c[0]
def show(i, f):
    while len(E[i]) < 6: E[i].append('')
    E[i][5] = '' if f == (E[i][0] or E[i][1])[0] else f
    if not E[i][5]: E[i].pop()
    if f not in I or i not in I[f]: I.setdefault(f, []).append(i)
for x in CUR.get('level', []):
    i = find(x[0], x[1], x[3] if len(x) > 3 else None); level[i] = x[2]; E[i][4] = x[2]
for f, rd, new in CUR.get('show', []): show(find(f, rd), new)
for f, rd in CUR.get('kana', []):
    i = find(f, rd); show(i, E[i][1][0])
    if E[i][0]: NOTE.setdefault(i, []).append(['Kanji (less common)', '、'.join(E[i][0][:3])])
for (hf, hr), ms in CUR.get('group', []):
    hi = find(hf, hr); mi = [find(m[0], m[1]) for m in ms]
    lv = max([E[hi][4]] + [E[i][4] for i in mi])
    E[hi][4] = lv; level[hi] = lv
    for i, m in zip(mi, ms):
        E[i][4] = lv; level[i] = lv; GRP[i] = hi
        f = (E[i][0] or E[i][1])[0] if m[2].startswith('Also written') else (E[i][5] if len(E[i]) > 5 and E[i][5] else (E[i][0] or E[i][1])[0])
        NOTE.setdefault(hi, []).append([m[2], f + (f' ({E[i][1][0]})' if re.search(r'[一-鿿]', f) else '')])
        NOTE.setdefault(i, []).append(['Same card as', (E[hi][5] if len(E[hi]) > 5 and E[hi][5] else (E[hi][0] or E[hi][1])[0])])
for f, rd, lab, txt in CUR.get('note', []): NOTE.setdefault(find(f, rd), []).append([lab, txt])
if BAD:
    for b in BAD: print('curate?', b)
    raise SystemExit(1)
E.pop(); NOTE.pop(BADI, None)
# 's': where each tagged entry's level came from -> [entry index, Waller level, Tagaini level] (0 = not on that list)
src = [[i, wal.get(i, 0), tag.get(i, 0)] for i in sorted(set(wal) | set(tag))]
src += [[i, E[i][4], 0] for i in range(len(d['words']), len(E))]   # list words added as extra entries come from Waller
src = [x for x in src if E[x[0]][4]]
out = {'t': {k: simp(tags[k]) for k in sorted(used) if k in tags}, 'e': E, 'i': I, 's': src,
       'nt': [[i, NOTE[i]] for i in sorted(NOTE)], 'gp': [[i, GRP[i]] for i in sorted(GRP)]}
json.dump(out, open('extension/jmdict.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
json.dump(rowlog, open('rowlog.json', 'w', encoding='utf8'), ensure_ascii=False)
print(len(E), 'entries,', len(I), 'lookup keys')
print('JLPT lists: matched to JMdict / added from list', stats)
