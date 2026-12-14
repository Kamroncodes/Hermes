#!/usr/bin/env python3
"""Build jmnames.json for the extension from JMnedict (jmdict-simplified): usage  make_names.py jmnedict-all-X.json[.zip] out.json
One line per written form: "<spelling>\\t<type letters>". Kanji spellings only (kana-only names are left to the word splitter).
Type letters: s surname, g given name (given, fem, masc), f full person name, p place (place, station), o organisation / company / product / work, c character, x other."""
import json, re, sys, zipfile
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
body = '\n' + '\n'.join(lines) + '\n'
json.dump({'v': d.get('dictDate', ''), 'n': len(lines), 't': body}, open(out, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(lines), 'spellings')
