# Hermes

A Japanese study app: kana, kanji and vocabulary flashcards on a nine-step review ladder, plus a dictionary, grammar sentences, reading and practice activities.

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

Features that ask Claude to write or check something (new practice sentences, sentence breakdowns, answer checking) only work when Hermes is opened as an artifact on claude.ai; on the website they show a note saying so.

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

Dictionary data comes from [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) by the Electronic Dictionary Research and Development Group, used under the [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) licence.

The extension uses [kuromoji.js](https://github.com/takuyaa/kuromoji.js) and its dictionary to split Japanese text into words, under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## Run it locally

Any static file server works, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000.
