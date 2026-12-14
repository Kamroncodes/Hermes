#!/usr/bin/env python3
"""Build jmnames.json for the extension from JMnedict (jmdict-simplified): usage  make_names.py jmnedict-all-X.json[.zip] out.json (writes out-1.json, out-2.json)
One line per written form: "<spelling>\\t<type letters>". Kanji spellings only (kana-only names are left to the word splitter).
Type letters: s surname, g given name (given, fem, masc), f full person name, p place (place, station), o organisation / company / product / work, c character, x other."""
import json, os, re, sys, zipfile
KANJI = re.compile(r'[㐀-鿿々〆ヶ]')
MAP = {'surname': 's', 'given': 'g', 'fem': 'g', 'masc': 'g', 'person': 'f', 'place': 'p', 'station': 'p', 'organization': 'o', 'company': 'o', 'product': 'o', 'work': 'o', 'group': 'o', 'serv': 'o', 'ev': 'o', 'char': 'c', 'fict': 'c', 'myth': 'c', 'dei': 'c'}
src, out = sys.argv[1], sys.argv[2]
if src.endswith('.zip'):
    z = zipfile.ZipFile(src); d = json.loads(z.read([n for n in z.namelist() if n.endswith('.json')][0]).decode('utf8'))
else:
    d = json.load(open(src, encoding='utf8'))
forms = {}
for w in d['words']:
    codes = set()
    for tr in w['translation']:
        for t in tr['type']: codes.add(MAP.get(t, 'x'))
    for k in w['kanji']:
        t = k['text']
        if KANJI.search(t) and len(t) <= 8: forms.setdefault(t, set()).update(codes)
lines = [t + '\t' + ''.join(sorted(c)) for t, c in sorted(forms.items())]
# Written in PARTS files (out-1.json, out-2.json): addons.mozilla.org refuses to sign an add-on with a text file over 5 MB.
# Each part's text starts and ends with a newline, so background.js can join them back together as they are.
PARTS = 2
size = -(-len(lines) // PARTS); base = out[:-5] if out.endswith('.json') else out
for k in range(PARTS):
    part = lines[k * size:(k + 1) * size]; path = f'{base}-{k + 1}.json'
    json.dump({'v': d.get('dictDate', ''), 'n': len(part), 't': '\n' + '\n'.join(part) + '\n'}, open(path, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    if os.path.getsize(path) > 4_500_000: sys.exit(f'{path} is over 4.5 MB: raise PARTS here and in background.js')
print(len(lines), 'spellings')
