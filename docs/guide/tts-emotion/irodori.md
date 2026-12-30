---
description: "The voice direction fields Irodori-TTS v5 takes in YUI."
---

# Voice direction: Irodori

Irodori-TTS v5 takes three optional voice fields:

| Field | Type | Sent as |
|---|---|---|
| `tags` | string, at most 200 characters | one `[...]` pair ahead of the spoken text |
| `scope` | one of `soft`, `whisper`, `slow`, `fast`, `forceful` | a scoped tag around the line |
| `style_caption` | string, at most 140 characters | `irodori.style_caption` |

## Tags

Write `tags` in English, in lower case, as short descriptions separated by commas. Two or three descriptions are typical. A line without tags tends to be read flatly, even when `style_caption` asks for emotion.

The adapter removes every `[`, `]`, `<` and `>` from the value and trims it. An empty result sends no tag.

A delivery tag describes how the following words are spoken, such as `calm, gentle` or `shy, breathy`. It covers the sentence it is sent with. An event tag describes a sound at the start of the sentence, such as `soft breathy sigh`, `soft breathy giggle` or `sharp gasp`.

## Scopes

`scope` sets one manner for the whole line and combines with `tags`.

| Scope | Sent as | Effect |
|---|---|---|
| `soft` | `<soft>[tags]text</soft>` | Gentle and quiet, not a whisper |
| `whisper` | `<whisper>[tags]text</whisper>` | Whispered |
| `slow` | `[tags]<slow>text</slow>` | Spoken slowly, drawn out |
| `fast` | `[tags]<fast>text</fast>` | Spoken quickly |
| `forceful` | `[tags]<forceful>text</forceful>` | Loud, projected |

`soft` and `whisper` enclose the tags, and `slow`, `fast` and `forceful` follow them. The training data places delivery tags in this order.

## Style caption

`style_caption` describes how the line is spoken, in English or Japanese: emotion, pace, energy and intonation. It never describes who speaks: no age, gender or timbre.

When it is empty or only whitespace, it is left out and the request is sent without `irodori.style_caption`.

## Frequent tags

The model takes free wording, but descriptions it saw often in training are the most reliable. These are among the most frequent by kind:

| Kind | Examples |
| --- | --- |
| Emotion and attitude | `calm`, `cheerful`, `flustered`, `gentle`, `playful`, `serious`, `shy`, `teasing` |
| Voice quality and manner | `breathy`, `breathless`, `hesitant`, `hushed`, `strained`, `trembling` |
| Narration | `calm narrative tone`, `measured narration`, `reflective narration` |
| Breaths | `audible breath`, `sharp inhale`, `soft breath`, `soft exhale`, `soft inhalation` |
| Gasps and sighs | `breathy sigh`, `gasp`, `sharp gasp`, `soft breathy sigh`, `soft sigh` |
| Pauses | `brief pause`, `long pause`, `pause`, `short pause` |
| Laughter | `breathy chuckle`, `laughing`, `soft breathy chuckle`, `soft breathy giggle` |

[tags.csv](https://github.com/Aratako/Irodori-TTS/blob/main/docs/tags.csv) lists the descriptions with a frequency tier, 1 for the most common. The [inference and control guide](https://github.com/Aratako/Irodori-TTS/blob/main/docs/inference.md) explains how to write tags and captions.

## Usage examples

- `{ "tags": "calm, gentle", "style_caption": "落ち着いた話し方。" }` on `こんにちは。` sends `[calm, gentle]こんにちは。`, with `irodori.style_caption` set to `落ち着いた話し方。`.
- `{ "tags": "shy, breathy", "scope": "whisper" }` on `おやすみなさい。` sends `<whisper>[shy, breathy]おやすみなさい。</whisper>`.
