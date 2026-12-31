---
description: "Add a text-to-speech provider to YUI: the adapter class, its voice schema, its tests and its docs."
---

# Add a TTS provider

A TTS provider is one adapter class. YUI ships Irodori, OpenAI-compatible, Fish Audio, Qwen3-TTS and Style-Bert-VITS2, each a subclass of `TtsProviderAdapter` in `src/io/voice/tts-providers/`. A new provider follows the same steps and touches the same files.

Everything that differs by provider lives in its subclass: the speech request, the voice schema, the health check, the display name, the default URL and model, and the voice operations, which call the vendor's HTTP module in `src/io/voice/voices/`. Code that needs one of them asks the adapter.

Open the issue first, from the [feature task template](https://github.com/yw0nam/YUI/blob/main/.github/ISSUE_TEMPLATE/feature_task.md), so a maintainer can agree that YUI ships this provider. Provider issues carry the `help wanted` label. To claim one, comment `/take`.

## 1. Name the provider

Add the id to the `TtsProviderName` union in [`src/contract/types.ts`](https://github.com/yw0nam/YUI/blob/main/src/contract/types.ts). Then add it to `TTS_PROVIDERS` in [`src/config/tts-provider.ts`](https://github.com/yw0nam/YUI/blob/main/src/config/tts-provider.ts).

`TTS_PROVIDERS` is the one list every consumer reads. The validator in `src/config/validators/endpoints.ts` accepts the new value through it, the `tts_provider` enum in `src/settings/backend/endpoints-settings.ts` stores it, and the Voice page's provider select builds its options from it.

The provider id is the only contract type a new provider touches; its voice direction needs no contract change, because the adapter publishes its own schema (step 4).

## 2. Declare the adapter

Create `src/io/voice/tts-providers/<provider>-adapter.ts` with one class that extends `TtsProviderAdapter`. It holds four things:

- `displayName`, the label on the picker and in the tuning note;
- `defaultUrl`, the server root without `/v1`;
- `defaultModel`, the model the picker fills in;
- `buildRequest(input, voice, parts)`, which returns a `SpeechRequest` with a `path` under the base URL, optional `headers` and an optional JSON `body`. Style-Bert-VITS2 puts query parameters on the path.

The base class makes the HTTP call. It adds `Content-Type` for JSON bodies and `Authorization` when an API key is set, applies the 30-second deadline in `TTS_SYNTH_TIMEOUT_MS`, reads the audio, and checks the cue's voice direction against the active voice schema. `buildRequest` receives the sentence, that voice if it passes or `undefined`, and `{ model, voice, params }`.

```ts
/** Vox: the /v1/speech endpoint and its built-in voices. */
export class VoxAdapter extends TtsProviderAdapter {
  readonly displayName = "Vox";
  readonly defaultUrl = "https://api.vox.example";
  readonly defaultModel = "vox-1";

  protected buildRequest(
    input: string,
    _voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const speed = parts.params.speed;
    return { path: "/v1/speech", body: { input, ...(speed !== undefined ? { speed } : {}) } };
  }

  async listVoices() {
    return { kind: "ok" as const, voices: [] };
  }
}
```

Follow [`openai-adapter.ts`](https://github.com/yw0nam/YUI/blob/main/src/io/voice/tts-providers/openai-adapter.ts) for a provider with no voice list of its own, and `fish-adapter.ts` for one that keeps the model in a header.

## 3. Carry its parameters

`paramsSpec` declares the synthesis parameters: a `TtsParamsSpec` with one property per parameter, each `{ type: "number" | "integer", minimum, maximum?, default }`. The base class keeps only stored values the spec admits, through `effectiveParams`.

The **{provider} tuning** group under **Advanced** on **Voice** (`src/features/quick-controls/ui/voice/tuning/tuning-section.tsx`) draws a slider when a parameter has a `maximum`, and a number field when it does not. Each parameter needs two strings in `src/ui/i18n/en.ts`, `ja.ts` and `ko.ts`: `voice_tuning.<name>.label` and `voice_tuning.<name>.sub`.

## 4. Declare the voice schema

`voiceSchema({ model?, serverVoiceSchema? })` returns the `VoiceSchema` the provider and model accept, or `null` when they take no per-sentence direction. The base method returns `serverVoiceSchema`, the schema the voice list refresh stored for the live provider and model, or `null` when none is stored.

A provider whose schema is fixed overrides `voiceSchema`, as Irodori, Fish and OpenAI-compatible do. Style-Bert-VITS2 does not override it: its schema comes from the server.

The voice list refresh stores the `voiceSchema` from `listVoices` in `voiceSchemaStore` (`src/io/voice/voices/voice-schema-store.ts`), keyed by `voiceSchemaScopeKey`. Synthesis reads the stored schema for the live scope as `serverVoiceSchema`.

A schema is one object with `properties`, `required` and `additionalProperties: false`. A property is a string with an optional `maxLength` and `enum`, or an array of enum strings with an optional `maxItems`. Each property carries a `description`.

The subset's rules are in [`client-context.md` § Voice schema](../reference/client-context.md#voice-schema). The public `voiceSpec({ model, serverVoiceSchema })` adds the `voice_spec_id`, so the adapter never computes it. The `generate_express` tool definition carries the schema, and the WebSocket `hello` and `vocabulary` frames carry `voice_schema` and `voice_spec_id`.

Optionally, `emotionVoices` gives this provider's voice for each of the ten emotions a filler line can carry: a `Record<EmotionId, Record<string, unknown> | null>`, with `null` for an emotion the model does not take. `voiceForEmotion` passes each value through the voice schema check. The default `null` declares no voices, as Qwen3-TTS does; its filler lines play plain.

On an OpenAI-compatible server, filler lines are spoken plainly. Directed speech needs a server and model that accept `instructions`.

## 5. List and change voices

`listVoices` is required. It returns `{ kind: "ok", voices: VoiceEntry[], voiceSchema?: VoiceSchema }`, or a `ServerFailure` from `src/io/http/server-check.ts`. `VoiceEntry`, `VoicesRequestOptions` and `UpsertVoiceOptions` are in `src/io/voice/voices/tts-voices.ts`, beside the vendor HTTP modules the adapters call.

`voiceSchema` is optional: return it when the server reports the listed model's voice direction. Style-Bert-VITS2 returns its `style2id` enum.

Optional members:

- `upsertVoice` uploads a clip and returns its id, and its presence turns on import; set `keepsVoiceId = true` as well when the provider keeps the caller's id, which turns on re-upload (as `irodori-adapter.ts` does). A provider with `requiresConsentId` gets an explicit upload form, and its re-upload stays off. Replacing a reference then requires a new import with its recording ID.
- `removeVoice` deletes a voice.
- Override `takesPastedVoiceId(baseUrl)` to let the user paste an id the list does not carry, as `fish-adapter.ts` does. By default it returns `true` whenever `voiceIdEndpoint(baseUrl)` returns an endpoint, so a local server that scopes picks per endpoint without pasted IDs overrides it to `false` (as `qwen3-tts-adapter.ts` and `style-bert-vits2-adapter.ts` do).
- Override `voiceIdEndpoint(baseUrl)` for a provider whose voice IDs belong to one server, as OpenAI-compatible does.
- Set `voicesByModel` to `true` when changing the model changes the speaker list. The selected speaker still belongs to the endpoint.
- `checkHealth` answers through `checkServer` in `src/io/http/server-check.ts`. `src/io/voice/voices/tts-server-check.ts` calls it; without it, the voice list refresh is the check.

`src/app/settings/wire-avatar.ts` reads `upsertVoice` to show or hide import, `takesPastedVoiceId(baseUrl)` to show or hide paste, and `canReuploadVoice` (`keepsVoiceId` without `requiresConsentId`) to show or hide re-upload.

## 6. Register the adapter

Add the instance to `TTS_ADAPTERS` in `src/io/voice/tts-providers/tts-adapters.ts`. The table is typed `Record<TtsProviderName, TtsProviderAdapter>`, so `pnpm typecheck:test` fails until the entry exists.

No Tauri capability changes: the app's fetch permission (`cors-fetch:default` in `src-tauri/capabilities/default.json`) names no host. The picker, the voice list, the tuning rows and the voice schema all follow the table.

## 7. Test at the adapter seam

The tests live in `src/io/voice/tts-providers/tts-provider-adapter.test.ts`. Add a `describe` block for the provider and call `TTS_ADAPTERS.<id>.synthesize` over a fake `fetch`. Assert the URL, the headers and the parsed JSON body, as the Irodori and Fish blocks do.

Add one row to the `voiceSpec` table: the provider, its snapshot (`{ model, serverVoiceSchema }`), and the schema as a literal object with `expect.any(String)` for each `description`. The row checks the id's hex shape. A provider that declares no schema gets its own case, as Qwen3-TTS does.

The public seams for the schema are `voiceSpec`, `TTS_ADAPTERS.<id>.synthesize` (a `serverVoiceSchema` on the target), `createVoiceSchemaStore()` with `createVoiceListRefresh({ voiceSchemaStore })`, `wireVocabulary({ voiceSchemaStore })`, and `createTtsProvider({ getServerVoiceSchema })`. Test through these, not the internals.

`tts-adapters.test.ts` covers `listVoices`, including its `voiceSchema`, and `checkHealth` over a fake `fetch`. Run these gates before you open the PR:

```bash
pnpm vitest run --project unit src/io/voice/tts-providers
pnpm typecheck:test
pnpm exec biome check src/io/voice/tts-providers src/config src/contract
```

## 8. Write the docs

- `docs/guide/tts-emotion/index.md` holds the provider table; add a row.
- A provider gets its own page beside `irodori.md`, linked from that table, only when its direction needs more than the table row.
- `docs/guide/voice.md` lists the providers and what each needs.
- `docs/reference/configuration.md` has a section per provider: setup, the voice fields it takes, and its synthesis parameters.

## What the PR needs

- **One purpose.** The adapter, its entry, its tests and its docs are one PR.
- **A conventional English title**, `feat:` for a new provider.
- **A test for the changed behaviour.** The adapter tests above satisfy the `test-guard` job.
- **Green CI.** Run `pnpm test`, `pnpm lint` and `pnpm typecheck:test`, or `pnpm gates` for every app check.
- **"Allow edits by maintainers"** left on.

The adapter is a file inside the `io/voice/tts-providers` part, so `pnpm map:check` needs no map edit. A maintainer finishes the label and the runtime evidence from a running app.
