# Hermes

A Japanese study app: kana, kanji and vocabulary flashcards on a nine-step review ladder, plus a dictionary, grammar sentences, reading and practice activities.

It is a single static page (`index.html`) with its data in JSON files next to it, so it runs on any static host, including GitHub Pages.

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

## Credits

Dictionary data comes from [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) by the Electronic Dictionary Research and Development Group, used under the [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) licence.

## Run it locally

Any static file server works, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000.
