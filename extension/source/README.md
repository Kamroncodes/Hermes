# Japanese Study Reader Hermes_Extension_a.01.010_e.00.003 (manifest version 1.10.0.3): source for reviewers

The extension's own JavaScript, CSS and HTML are written by hand and are NOT minified or bundled.
`extension/` contains the files exactly as shipped: manifest.json, core.js, content.js, content.css, background.js,
menus.js, popup.html/js, options.html/js, icons/, plus the generated files described below.

## Files in the submitted package that are not hand-written code

1. `lib/kuromoji.js` (third-party, unmodified)
   The browser build of kuromoji.js (Apache-2.0), file `build/kuromoji.js` from the `kuromoji` npm package.
   SHA-256 of the shipped file: ab0ac10f1c4a9b5e246e63e57b04ba14d3a6148cd7e8d62cb97a960d4f85a3e6 (307,967 bytes).
   To compare: `npm pack kuromoji`, unpack, and hash `package/build/kuromoji.js`.

2. `dict/*.dat.gz` (third-party data, unmodified)
   The IPADIC dictionary files shipped in the same `kuromoji` npm package, folder `dict/` (12 files).
   They are loaded at run time by kuromoji.js from the extension itself.

3. `grammar-data.js` and `grammar.js` (generated; readable, not minified)
   Built by `build/grammar/make.js` (Node.js, no packages needed) from:
   - `input/grammar.json`: the grammar index of the companion study app (552 grammar points: pattern, meaning, level…), hand-written data;
   - `build/grammar/kz/match.js`, `build.js`, `senses.js`: the hand-written grammar matcher used by that app.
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

5. `icons/icon-*.png` (generated images)
   Rendered from an inline SVG by `build/make_icons.js` (Playwright + Chromium). Pre-built copies are in `extension/icons/`.

## Notes
- No remote code is loaded or executed. Page text is processed locally; imported study data stays in browser.storage.local.
- Network: the only request the extension makes itself is an HTTPS GET to assets.languagepod101.com for pronunciation audio,
  only when the user clicks a speaker button (or turns on autoplay). If no recording exists, the browser's own speech
  synthesis (speechSynthesis) reads the word instead.
- Dictionary and grammar links in the popups (Jisho, Takoboto, Jiten, Kanshudo, 文型バンク …) open only when the user clicks them.
- `menus` adds two right-click items, "Save sentence to Hermes" and "Break down sentence in Hermes".
  "Save" stores the sentence in browser.storage.local until the user exports a file from the options page.
  "Break down" (also a button in the popups) copies the sentence to the clipboard (`clipboardWrite`) and opens the user's own
  study app page on claude.ai in a new tab, where the user pastes it. Nothing is sent to that page by the extension.
- The toolbar popup's "Turn off on this site" uses the page's sessionStorage (key "jls-off") until the tab is closed.
- The badge's Record section uses the microphone (getUserMedia + MediaRecorder) only after the user clicks Record.
  Takes are kept in memory for playback and are never saved, uploaded or sent anywhere; they are discarded when the tab closes.
- Imported study files are checked on import and reduced to the fields the reader uses (strings and small integers).
