"""Builds jmdict-more.json and jmdict-rare.json: the JMdict entries that jmdict.json (the common-words file) does not have.
Same entry layout as jmdict.json. Entry numbers continue after jmdict.json's (more, then rare), so the files join into one list.
There is no lookup table ("i") in these files: the reader builds it from the spellings when it loads them (it would double the size).
jmdict-more.json: words likely in speech and subtitles (verbs, adjectives, expressions, kana words, anything 3 characters or shorter);
jmdict-rare.json: the rest (long compound nouns, technical terms), fetched only when a word is in neither of the other files.
Usage: python3 make_more.py <full JMdict-simplified json> <jmdict.json> <out folder> [senses] [glosses]"""
import os, json, re, sys
full, core_p, out_d = sys.argv[1:4]
NS = int(sys.argv[4]) if len(sys.argv) > 4 else 3; NG = int(sys.argv[5]) if len(sys.argv) > 5 else 3
d = json.load(open(full, encoding='utf8')); core = json.load(open(core_p, encoding='utf8'))
hira = lambda s: re.sub(r'[ァ-ヶ]', lambda m: chr(ord(m.group(0)) - 0x60), s)
N = len(core['e'])
exact = {(tuple(e[0]), tuple(e[1])) for e in core['e']}
# a core entry with the same main spelling and a shared reading is the same word (a newer JMdict revision, or a JLPT-list word the common file lacked)
main = {}
for e in core['e']:
    for f in (e[0][:1] or e[1][:1]): main.setdefault(f, []).append({hira(k) for k in e[1]})
def known(kj, kn):
    if (tuple(kj), tuple(kn)) in exact: return True
    rd = {hira(k) for k in kn}
    for f in (kj[:1] or kn[:1]):
        if any(rd & r for r in main.get(f, [])): return True
    return False
tags = d['tags']; used = set(); E = []; I = {}; skipped = 0
for w in d['words']:
    kj = [k['text'] for k in w['kanji']]; kn = [k['text'] for k in w['kana']]
    if known(kj, kn): skipped += 1; continue
    common = 1 if any(k.get('common') for k in w['kanji'] + w['kana']) else 0
    senses = []
    for s in w['sense'][:(6 if common else NS)]:
        g = '; '.join(x['text'] for x in s['gloss'][:(5 if common else NG)])
        pos = s['partOfSpeech']; used.update(pos); senses.append([pos, g])
    E.append([kj, kn, senses, common, 0])
NOUNS = {'n', 'n-pref', 'n-suf', 'pn', 'ctr', 'n-adv', 'n-t'}
def likely(x):
    pos = {p for s in x[2] for p in s[0]}
    return min(len(f) for f in (x[0] or x[1])) <= 3 or bool(pos - NOUNS) or not x[0]
A = [x for x in E if likely(x)]; B = [x for x in E if not likely(x)]
simp = lambda t: re.sub(r' \([a-z]+\)$', '', t).replace(' (common)', '')
t = {k: simp(tags[k]) for k in sorted(used) if k in tags and k not in core['t']}
# Written in parts (jmdict-more-1.json ... -4, jmdict-rare-1.json, -2): addons.mozilla.org refuses to sign an add-on with a
# text file over 5 MB. Each part numbers its entries from where the one before ends; background.js loads them in order.
PARTS = {'jmdict-more': 4, 'jmdict-rare': 2}
frm = N
for name, L in (('jmdict-more', A), ('jmdict-rare', B)):
    n = PARTS[name]; size = -(-len(L) // n)
    for k in range(n):
        chunk = L[k * size:(k + 1) * size]; path = f'{out_d}/{name}-{k + 1}.json'
        json.dump({'from': frm, 't': t, 'e': chunk}, open(path, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
        if os.path.getsize(path) > 4_500_000: sys.exit(f'{path} is over 4.5 MB: raise PARTS[{name!r}] here and in background.js')
        frm += len(chunk)
print(f'{len(E)} new entries (skipped {skipped} already in jmdict.json): more {len(A)}, rare {len(B)}; numbered from {N}')
