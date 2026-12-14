# Hermes

A Japanese study app: kana, kanji and vocabulary flashcards on a nine-step review ladder, plus a dictionary, grammar sentences, reading and practice activities.

> [!NOTE]
> **AI features don't work in this version yet.** The website and this repo don't have full AI integration. Features that ask Claude to write or check something (new practice sentences, sentence breakdowns, answer checking) only work when Hermes is opened as an artifact on claude.ai. On the website, and when you run it from this repo, those features show a note saying they're unavailable. Everything else, including flashcards, the dictionary, grammar, reading and saved progress, works normally.

It is a single static page (`index.html`) with its data in JSON files next to it, so it runs on any static host, including GitHub Pages.

The repo also holds a companion browser extension for Chrome and Firefox, **Japanese Study Reader**, in [`extension/`](extension/). See [Browser extension](#browser-extension) below.

**Current version:** app 04.000, extension 04.001 (build `Hermes_Extension_a.04.000_e.04.001`).

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The whole app |
| `deck.json` | The flashcard deck and level stages |
| `jmdict.json`, `jmdict-more.json`, `jmdict-rare.json` | Dictionary entries (from JMdict): common words, then more and rarer ones |
| `examples.json` | Example sentences for words |
| `grammar.json`, `gex.json` | Grammar points and their examples |
| `antonyms.json` | Opposites for vocabulary activities |

## Saving progress

On this website, everything you do (flashcard progress, your Library lists, Practice rounds, saved sentences) is saved in your own browser's local storage. It stays on that device and browser, and clearing site data erases it. Each visitor has their own separate data.

AI features aren't available on the website yet. See the note at the top.

## Browser extension

Japanese Study Reader brings your Hermes study lists to any Japanese web page. It:

- shows furigana only above kanji you haven't learned yet
- estimates how many of the page's words and grammar points you already know
- highlights your vocabulary and marks grammar points with bars, by your study stage or by JLPT level
- reads just the article on a page, or the whole page
- keeps everything in one dock in the bottom-right corner: a word card, page measurements, settings and your record
- on Netflix, shows its own Japanese subtitles (Japanese only, Japanese + English, or English only under words you don't know), with blur, line repeat, slower playback, auto-pause and `.srt` export. Turn off Language Reactor or any other subtitle extension while you use it.

The [`extension/`](extension/) folder has three versions:

| Folder | What it is |
| --- | --- |
| [`extension/chrome`](extension/chrome) | Ready to install in Chrome or Edge |
| [`extension/firefox`](extension/firefox) | Ready to install in Firefox |
| [`extension/source`](extension/source) | The source, build scripts and input lists used to make the packages. Its [README](extension/source/README.md) explains how each generated file is rebuilt. |

To install, first download this repo (**Code → Download ZIP**) and unzip it.

### Install in Chrome or Edge (version 116 or later)

1. Open `chrome://extensions` (in Edge, `edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension/chrome` folder.

### Install in Firefox (version 140 or later)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `extension/firefox/manifest.json`.

Firefox removes a temporary add-on when it closes, so you'll need to load it again after restarting.

### Connect it to Hermes

1. In Hermes, go to **Library → Browser Extension → Export for the extension**. This saves `japanese-flashcard-tracker-data-for-extension.json`, which holds your Vocab, Kanji and Grammar lists.
2. Open the extension's options page and import that file.
3. Choose the review stage from which a word, grammar point or kanji counts as known. The default is stage 4, the start of Studying.

The extension doesn't sync with Hermes automatically. Whenever your lists change, export and import the file again, then reload your Japanese pages.

## Credits

Hermes is built on these open data sources:

| Data | Source | Licence |
| --- | --- | --- |
| Vocabulary, English meanings, antonyms | [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) | [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0) |
| Kanji readings and meanings | [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) | [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0) |
| Kanji parts and stroke data | [KanjiVG](https://kanjivg.tagaini.net/) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| JLPT levels | [Jonathan Waller's JLPT lists](http://www.tanos.co.uk/jlpt/) and [Tagaini Jisho](https://www.tagaini.net/), adjusted by hand | CC BY / CC BY-SA |
| Word and kanji frequency | [Jiten](https://jiten.moe/) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Example sentences | [Tatoeba Project](https://tatoeba.org/) | [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/) |
| Radical names | [Wikipedia](https://en.wikipedia.org/wiki/Kangxi_radical) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

JMdict and KANJIDIC2 are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/) and are used in conformance with the group's licence.

The data files in this repo (`deck.json`, `jmdict*.json`, `examples.json`, `gex.json`, `antonyms.json`) have been selected, combined and reformatted from these sources. They are shared under the same licences as the sources they come from.

[kuromoji.js](https://github.com/takuyaa/kuromoji.js) (Apache License 2.0) was used ahead of time to match example sentences to grammar points.

The extension bundles its own copy of the JMdict data (same licence as above), uses JLPT word lists by Jonathan Waller as redistributed in [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) (MIT) and Tagaini Jisho's lists, and uses [kuromoji.js](https://github.com/takuyaa/kuromoji.js) and its dictionary to split Japanese text into words, under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). It also bundles [JMnedict](https://www.edrdg.org/enamdict/enamdict_doc.html) names (EDRDG licence, as above), Mozilla's [Readability](https://github.com/mozilla/readability) to find a page's article (Apache License 2.0), and [Zen Kaku Gothic New](https://fonts.google.com/specimen/Zen+Kaku+Gothic+New) (SIL Open Font License 1.1).

## Run it locally

Any static file server works, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000.
