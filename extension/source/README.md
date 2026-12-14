# Japanese Study Reader (Hermes Extension): source for reviewers

The version is the one in extension/manifest.json ("version"); its display name is Hermes_Extension_a.AA.AAA_e.EE.EEE, built from the same four numbers.

The extension's own JavaScript, CSS and HTML are written by hand and are NOT minified or bundled.
`extension/` contains the files exactly as shipped: manifest.json, core.js, content.js, content.css, background.js,
menus.js, options.html/js, fonts/, icons/, plus the generated files described below.

## Files in the submitted package that are not hand-written code

1. `lib/kuromoji.js` (third-party, unmodified)
   The browser build of kuromoji.js (Apache-2.0), file `build/kuromoji.js` from the `kuromoji` npm package.
   SHA-256 of the shipped file: ab0ac10f1c4a9b5e246e63e57b04ba14d3a6148cd7e8d62cb97a960d4f85a3e6 (307,967 bytes).
   To compare: `npm pack kuromoji`, unpack, and hash `package/build/kuromoji.js`.

1b. `lib/readability.js` and `lib/readability-readerable.js` (third-party, unmodified)
   Mozilla's Readability (Apache-2.0, licence in `lib/readability-LICENSE.md`), files `Readability.js` and
   `Readability-readerable.js` from the `@mozilla/readability` npm package, version 0.6.0. Used to find the article on a page.
   SHA-256: 34dcab3d0832d0019f02990eed6b6124e029e8c32b9f0c6f2550544ff8dff174 (Readability.js, 89,980 bytes),
   a98d28805804c1986ceed470678a3f409f150ee7f1d227f8c8239c005d21de65 (Readability-readerable.js, 4,271 bytes).
   To compare: `npm pack @mozilla/readability@0.6.0`, unpack, and hash the two files.

2. `dict/*.dat.gz` (third-party data, unmodified)
   The IPADIC dictionary files shipped in the same `kuromoji` npm package, folder `dict/` (12 files).
   They are loaded at run time by kuromoji.js from the extension itself.

3. `grammar-data.js` and `grammar.js` (generated; readable, not minified)
   Built by `build/grammar/make.js` (Node.js, no packages needed) from:
   - `input/grammar.json`: the grammar index of the companion study app (582 grammar points: pattern, meaning, level, casual spellings…), hand-written data;
   - `input/vgroups.json`: the app's two combined vocabulary cards (Fillers, Reactions) and the words each covers, hand-written data;
   - `build/grammar/kz/match.js`, `build.js`, `senses.js`, `casual.js`: the hand-written grammar matcher used by that app (casual.js: casual speech such as ねえ for ない, fillers, じゃ).
     make.js copies the matching functions out of these files into `grammar.js`, so the extension and the app match grammar the same way.
   To rebuild:
       node build/grammar/make.js
   This writes `extension/grammar-data.js` and `extension/grammar.js`; both come out byte-identical to the shipped files.

4. `jmdict.json` (generated data, not code)
   A compact dictionary lookup file generated from the unmodified JMdict-simplified release
   `jmdict-eng-common-3.6.2.json` (https://github.com/scriptin/jmdict-simplified/releases, JMdict by EDRDG, CC BY-SA 4.0),
   included as `input/jmdict-eng-common-3.6.2.json.zip`.
   To rebuild (Python 3, no extra packages):
       cp extension/jmdict.json shipped-jmdict.json
       unzip input/jmdict-eng-common-3.6.2.json.zip -d input/
       python3 build/make_jmdict.py
       python3 build/verify_jmdict.py extension/jmdict.json shipped-jmdict.json
   The rebuilt file has the same data as the shipped one; only the key order of the "i" lookup table can differ,
   because Python randomizes string hashing per run (verify_jmdict.py compares the parsed JSON).
   Other inputs:
   - `input/jlpt/n1.csv` to `n5.csv`: unofficial JLPT word lists by level, compiled by Jonathan Waller (tanos.co.uk),
     as redistributed in https://github.com/jamsinclair/open-anki-jlpt-decks (MIT);
   - `input/tagaini/jlpt-n1.csv` to `n3.csv`: JLPT levels from Tagaini Jisho's word lists, used to resolve levels;
   - `input/curate.json`: hand-written corrections (a word's level or which dictionary entry a list word maps to).

5. `jmdict-more-1.json` to `-4.json` and `jmdict-rare-1.json`, `-2.json` (generated data, not code)
   The rest of JMdict: every entry of the full JMdict-simplified release `jmdict-eng-3.6.2.json` (same source and license as above,
   included as `input/jmdict-eng-3.6.2.json.zip`) that jmdict.json does not already have. Entries are numbered after jmdict.json's;
   the files have no lookup table (background.js builds it from the spellings when it loads them).
   jmdict-more.json holds words likely in speech (verbs, adjectives, expressions, kana words, anything 3 characters or shorter),
   jmdict-rare.json the rest (long compound nouns, technical terms). Rare entries keep their first 3 senses and 3 glosses per sense.
   To rebuild (Python 3, no extra packages; after building jmdict.json as above):
       unzip input/jmdict-eng-3.6.2.json.zip -d input/
       python3 build/make_jmdict_more.py input/jmdict-eng-3_6_2.json extension/jmdict.json extension/
   The files come out byte-identical to the shipped ones. They are split into parts because addons.mozilla.org won't sign an
   add-on with a text file over 5 MB; each part numbers its entries from where the one before ends.

6. `jmnames-1.json` and `jmnames-2.json` (names)
   Written forms of names from JMnedict (jmdict-simplified release `jmnedict-all-3.6.2.json`, EDRDG licence, CC BY-SA 4.0), kept in
   `input/jmnedict-all-3.6.2.json.zip`. One line per spelling that contains a kanji (8 characters or fewer): the spelling, a tab, and letters
   for its types (surname, given name, person, place, organisation or product, character, other). Readings and English are left out.
   It is read only to label a word that has no ordinary dictionary entry ("Surname or place name").
   To rebuild (Python 3, no extra packages):
       python3 build/make_names.py input/jmnedict-all-3.6.2.json.zip extension/jmnames.json
   This writes jmnames-1.json and jmnames-2.json (two parts, for the same 5 MB limit), byte-identical to the shipped ones.

7. `icons/icon-*.png` (generated images)
   Rendered from an inline SVG by `build/make_icons.js` (Playwright + Chromium). Pre-built copies are in `extension/icons/`.

## Notes
- No remote code is loaded or executed. Page text is processed locally; imported study data stays in browser.storage.local.
- Network: the only request the extension makes itself is an HTTPS GET to assets.languagepod101.com for pronunciation audio,
  only when the user clicks a speaker button (or turns on autoplay). If no recording exists, the browser's own speech
  synthesis (speechSynthesis) reads the word instead.
- Dictionary and grammar links in the reader's word and grammar cards (Jisho, Takoboto, Jiten, Kanshudo, 文型バンク …) open only when the user clicks them.
- `menus` adds two right-click items, "Save sentence to Hermes" and "Break down sentence in Hermes".
  "Save" stores the sentence in browser.storage.local until the user exports a file from the options page.
  "Break down" (also a button on the word and grammar cards) copies the sentence to the clipboard (`clipboardWrite`) and opens the user's own
  study app page on claude.ai in a new tab, where the user pastes it. Nothing is sent to that page by the extension.
- "Turn off on this site" (Settings tab of the reader's dock) uses the page's sessionStorage (key "jls-off") until the tab is closed.
- The badge's Record section uses the microphone (getUserMedia + MediaRecorder) only after the user clicks Record.
  Takes are kept in memory for playback and are never saved, uploaded or sent anywhere; they are discarded when the tab closes.
- Imported study files are checked on import and reduced to the fields the reader uses (strings and small integers).

## Fonts (third-party, unmodified)
`fonts/zkgn-400.woff2` and `fonts/zkgn-700.woff2` are Zen Kaku Gothic New, Latin subset, as served by Google Fonts
(SIL Open Font License 1.1, see `fonts/OFL.txt`). Used for the English text of the reader's panel and options page.
