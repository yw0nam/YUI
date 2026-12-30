---
description: "How each text-to-speech provider in YUI takes voice direction, such as emotion and speaking style."
---

# Voice direction

> Every TTS provider declares the `voice` object its speech requests take.

## What voice direction is

Voice direction is the `voice` field of a `generate_express` cue: per-sentence direction for the TTS voice, in the shape the active TTS provider declares. It is separate from `emotion_id`, the VRM face blendshape. A happy face and a whispered line can fire at the same time.

The model behind the active chat endpoint writes `voice` through a `generate_express` tool call. YUI consumes whatever arrives. In Chat Completions mode it comes from `chat.completion.chunk` tool-call deltas. On WebSocket, it arrives as a frame.

YUI hands it to the TTS provider beside the sentence. It is never spoken or shown in the speech bubble.

On the WebSocket transport, the cue arrives in the `segments[].cues` of `render` and `speech` frames, and the client sends the vocabulary in its `hello` and `vocabulary` frames ([WebSocket transport](../../reference/websocket-transport.md)).

## The declared voice schema

Each provider adapter declares its voice schema: the fields `voice` accepts, a description for each, and the bounds. The client publishes it in the tool definition, and in the WebSocket `hello` and `vocabulary` frames as `voice_schema` with a `voice_spec_id`.

A provider that takes no per-sentence direction declares no schema. The tool then has no `voice` property, and the client drops every `voice` a call carries.

The client validates a `voice` at one gate, for every transport, in `TtsProviderAdapter.synthesize`, against the live schema. The `voice` is dropped whole when any of these holds:

- the provider or model declares no schema;
- the call carries a `voice_spec_id` that differs from the schema's id;
- a field fails the schema.

The sentence, `emotion_id` and `motion_id` still play. An invalid `voice` is never trimmed, truncated or repaired.

## Provider shapes

| Provider | `voice` | What the adapter sends |
|---|---|---|
| [Irodori](./irodori.md) | `tags`: free text, at most 200 characters; `scope`: one of `soft`, `whisper`, `slow`, `fast`, `forceful`; `style_caption`: free text, at most 140 characters | `tags` in one `[...]` pair and `scope` as a scoped tag in the input, and `style_caption` as `irodori.style_caption` |
| OpenAI | `instructions`: free text, at most 200 characters | `instructions`; a `tts-1` model takes none, so the adapter declares no schema there |
| Qwen3-TTS Base | No cue direction | The selected reference ID goes in the speech request's `voice` field. |
| Style-Bert-VITS2 | `style`: one of the active model's `style2id` names, read from `GET /models/info` | `style` as the `style` query parameter. Omitted when the cue has none, and the server uses its default, `Neutral`. **Voice tuning** sets style weight and length. |
| Fish Audio | `direction`: free text, at most 200 characters | one `[...]` pair ahead of the text; a `[` or `]` inside the direction is removed, because Fish reads it as the edge of a direction |

The full rules of the schema subset are in [`client-context.md` § Voice schema](../../reference/client-context.md#voice-schema). To add a provider, see [Add a TTS provider](../add-a-tts-provider.md).

## A filler line's emotion

A filler line is client-side speech, not backend speech. Its kind can name an emotion in `emotions` in `configs/filler.json` ([configuration](../../reference/configuration.md#the-emotion-of-a-line)). The client asks the active provider adapter for that emotion's voice just before speaking the line, and the value passes the same schema check as a backend `voice`.

A kind with no emotion, an emotion the adapter maps to `null`, or an emotion the active model cannot take gives no voice, so the line is spoken plain. Qwen3-TTS declares no emotion voices at all.

The filler audio cache keys a line by its sentence and its voice. Two kinds that resolve to the same voice share one entry, and an emotion or schema change drops the lines whose key changed. Backend speech never reads or fills this cache, with or without a `voice`.

### Irodori

| Emotion | `voice` |
|---|---|
| `neutral` | `{ "tags": "neutral" }` |
| `happy` | `{ "tags": "happy" }` |
| `angry` | `{ "tags": "angry" }` |
| `sad` | `{ "tags": "sad", "scope": "soft" }` |
| `relaxed` | `{ "tags": "relaxed" }` |
| `surprised` | `{ "tags": "surprised, startled" }` |
| `thinking` | `{ "tags": "thinking" }` |
| `curious` | `{ "tags": "curious" }` |
| `sleepy` | `{ "tags": "sleepy, groggy", "scope": "soft" }` |
| `embarrassed` | `{ "tags": "embarrassed", "scope": "soft" }` |

### Fish Audio

| Emotion | `voice` |
|---|---|
| `neutral` | `{ "direction": "matter-of-fact" }` |
| `happy` | `{ "direction": "happy" }` |
| `angry` | `{ "direction": "angry" }` |
| `sad` | `{ "direction": "sad" }` |
| `relaxed` | `{ "direction": "relaxed" }` |
| `surprised` | `{ "direction": "surprised" }` |
| `thinking` | `{ "direction": "thoughtful" }` |
| `curious` | `{ "direction": "curious" }` |
| `sleepy` | `{ "direction": "sleepy" }` |
| `embarrassed` | `{ "direction": "sheepish" }` |

### OpenAI

A `tts-1` or `tts-1-hd` model declares no voice schema, so it takes no emotion voice either.

| Emotion | `voice` |
|---|---|
| `neutral` | `{ "instructions": "Use an even, matter-of-fact delivery." }` |
| `happy` | `{ "instructions": "Speak with bright warmth." }` |
| `angry` | `{ "instructions": "Speak with clipped irritation." }` |
| `sad` | `{ "instructions": "Speak softly with subdued energy." }` |
| `relaxed` | `{ "instructions": "Speak evenly and unhurriedly." }` |
| `surprised` | `{ "instructions": "Start with a brief, startled rise." }` |
| `thinking` | `{ "instructions": "Sound as though weighing your words." }` |
| `curious` | `{ "instructions": "Use a lightly questioning lilt." }` |
| `sleepy` | `{ "instructions": "Speak quietly with drowsy cadence." }` |
| `embarrassed` | `{ "instructions": "Speak softly and a little hesitantly." }` |

### Style-Bert-VITS2

Each style passes the active model's `style2id` enum, so an emotion whose style the model lacks gives no voice.

| Emotion | `voice` |
|---|---|
| `neutral` | `{ "style": "Neutral" }` |
| `happy` | `{ "style": "Happy" }` |
| `angry` | `{ "style": "Angry" }` |
| `sad` | `{ "style": "Sad" }` |
| `relaxed` | none |
| `surprised` | `{ "style": "Surprise" }` |
| `thinking` | none |
| `curious` | none |
| `sleepy` | none |
| `embarrassed` | none |

## See also

- [`client-context.md`](../../reference/client-context.md): the `generate_express` cue contract handed to the backend agent.
- [`configuration.md`](../../reference/configuration.md#voice): every voice key, and what each provider sends.
- [`src/contract/types.ts`](https://github.com/yw0nam/YUI/blob/main/src/contract/types.ts): the contract shapes, `VoiceSchema` included.
