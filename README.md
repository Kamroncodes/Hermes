# Hermes

A Japanese study app: kana, kanji and vocabulary flashcards on a nine-step review ladder, plus a dictionary, grammar sentences, reading and practice activities.

> [!NOTE]
> **AI features don't work in this version yet.** The website and this repo don't have full AI integration. Features that ask Claude to write or check something (new practice sentences, sentence breakdowns, answer checking) only work when Hermes is opened as an artifact on claude.ai. On the website, and when you run it from this repo, those features show a note saying they're unavailable. Everything else, including flashcards, the dictionary, grammar, reading and saved progress, works normally.

It is a single static page (`index.html`) with its data in JSON files next to it, so it runs on any static host, including GitHub Pages.

The repo also holds a companion Chrome extension, **Japanese Study Reader**, in [`extension/`](extension/). See [Browser extension](#browser-extension) below.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The whole app |
| `deck.json` | The flashcard deck and level stages |
| `jmdict.json` | Dictionary entries (from JMdict) |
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
- highlights your vocabulary and marks grammar points with bars

### Install (Chrome or Edge, version 116 or later)

1. Download this repo (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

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

The data files in this repo (`deck.json`, `jmdict.json`, `examples.json`, `gex.json`, `antonyms.json`) have been selected, combined and reformatted from these sources. They are shared under the same licences as the sources they come from.

[kuromoji.js](https://github.com/takuyaa/kuromoji.js) (Apache License 2.0) was used ahead of time to match example sentences to grammar points.

The extension bundles its own copy of the JMdict data (same licence as above) and uses [kuromoji.js](https://github.com/takuyaa/kuromoji.js) and its dictionary to split Japanese text into words, under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## Run it locally

Any static file server works, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000.
