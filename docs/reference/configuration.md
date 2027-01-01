---
description: "The keys YUI reads from configs/*.json and .env.local, and what the settings window overrides."
---

# Configuration

YUI reads its settings from `configs/*.json` at boot. A dev run can also read API keys and logging settings from `.env.local`: `VITE_YUI_LOG_LEVEL` for frontend verbosity and `YUI_LOG_TZ` for native log timestamps.

The settings window overrides those files. It stores each value on the device and never writes to the checked-in files.

## Services

Every address in the bundled `configs/endpoints.json` is unset. An unset address turns its feature off. Every service address comes from this file or from the settings window.

| Service | Key | Without it |
| --- | --- | --- |
| Chat backend | `chat_base_url` | The character appears and idles. A chat turn answers "Not connected yet". |
| Chat API key | **Key** field on **Connection** | Only needed when the endpoint enforces one. |
| TTS | `tts_base_url` | The speech bubble works, but there is no audio. |
| STT | `stt_base_url` | Text input works, but there is no voice input. |
| Screenshot context | **Send my screen with every message** switch | The agent receives no screen context. |
| Plugins | the `plugins/` folder | No plugin capabilities, such as the browser. |

On a chat turn that answers "Not connected yet", the **Connect** button opens **Connection**.

## Chat

`configs/endpoints.json` holds these keys.

| Key | Shipped default | Purpose |
| --- | --- | --- |
| `chat_api` | `chat_completions` | Chat protocol: `chat_completions` or `websocket`. |
| `chat_base_url` | unset | API root or WebSocket base. See the list below the table. |
| `chat_model` | unset | Model ID sent to the backend |
| `chat_model_context_window` | `200000` | Token window: the length the client-side transcript is trimmed to |
| `chat_instructions` | expression prompt | System-level nudge on how to use `generate_express`; appended to the card and sent as the first system message on Chat Completions |

The meaning of `chat_base_url` depends on the mode:

- `chat_completions` mode: the API root, including `/v1`. The client appends `/chat/completions`.
- `websocket` mode: the WebSocket base, without `/v1`. The client opens `<chat_base_url>/ws`.

In the **Set up manually** group under **Advanced** on **Connection**, a provider preset (OpenClaw, Hermes Agent, or Custom) sets the endpoint. The agent presets fill in:

- `chat_base_url`, their socket address: OpenClaw `http://127.0.0.1:18647`, Hermes Agent `http://127.0.0.1:8646`.
- The protocol `websocket`.

Who keeps the conversation: the client on Chat Completions, the backend on WebSocket. [WebSocket transport](../reference/websocket-transport.md#what-each-chat-transport-carries) lists what each transport carries, row by row.

### Chat Completions

Any tool-calling OpenAI-compatible `/v1/chat/completions` endpoint drives expression on its own. Under **Advanced** on **Connection**, **Set up manually** takes its URL and model; the same keys can be set in `configs/endpoints.json`.

The client declares `generate_express` with the emotion, motion and voice vocabulary baked into the tool schema, runs the call locally, returns the result, and keeps the transcript client-side, trimmed to `chat_model_context_window`.

Any model that calls tools works, such as [`gpt-5-mini`](https://platform.openai.com/docs/models/gpt-5-mini) on OpenAI, [`qwen3`](https://ollama.com/library/qwen3) on Ollama (pull it first with `ollama pull qwen3`), or [`llama-3.3-70b-versatile`](https://console.groq.com/docs/tool-use) on Groq.

1. Stand up or pick a Chat Completions endpoint.
2. In `configs/endpoints.json`, set:

   ```json
   "chat_api": "chat_completions",
   "chat_base_url": "<API root including /v1, e.g. http://localhost:8000/v1>",
   "chat_model": "<model id served by that endpoint>",
   "chat_model_context_window": 200000
   ```

3. Provide the endpoint's API key if it needs one ([Keys](#keys)).

`generate_express` tool-call deltas are accumulated from the `chat.completion.chunk` stream. Each call's cue plays when a chunk carries a `finish_reason` or the stream ends.

A model that stops on its cue calls without speaking gets the tool results back and re-requests, so the turn still reaches speech in up to eight round trips. A model that speaks alongside its cues finishes in one request.

See [The messages array](../reference/client-context.md#the-messages-array) and [Tool-call round trip](../reference/client-tools.md#tool-call-round-trip).

### Reasoning effort

The **Thinking depth** control offers `Default`, `None`, `Minimal`, `Low` and `Medium`, the depth of thought before an answer.

`Default` is the starting value. It sends no effort, so the model's own default applies. Under `Default`, a model that rejects some values (GPT-OSS rejects `none`) still answers.

Any other value is sent as the top-level `reasoning_effort` on Chat Completions.

The control shows on Chat Completions. On WebSocket one line stands in place of the model and this control and says that the agent decides both.

The card rows work the same way: their fields stay in place, disabled, with a reason line, because a WebSocket backend uses its own persona. **Import…** and **Export…** stay usable, with **Export card only (PNG)…** inside **Export…**.

## Voice

`configs/endpoints.json` holds these keys.

| Key | Shipped default | Purpose |
| --- | --- | --- |
| `stt_base_url` | unset | STT server base URL |
| `stt_model` | unset | `model` sent to the STT server; omitted when unset |
| `stt_language` | unset | `language` sent to the STT server, an ISO-639-1 code such as `ja`; omitted when unset or `auto`, and the server detects the language |
| `tts_provider` | `irodori` | TTS engine at `tts_base_url`: `irodori`, `openai`, `fish`, `qwen3-tts`, or `style-bert-vits2` |
| `tts_base_url` | unset | TTS server root without `/v1` |
| `tts_model` | `irodori-tts` | The request's `model` field for Irodori, OpenAI and Qwen3-TTS, the `model` header for Fish, or the model folder name for Style-Bert-VITS2 |
| `tts_speaker` | unset | Voice id the client starts with when the server lists it, until another is picked in the panel |
| `tts_default_voices` | `en` Shinobu, `ja` Tokai Teio, `ko` Sylvia | One `{ "id", "name" }` per app language, each a Fish Audio voice; when the key is present, all three languages need a non-blank `id` and `name` |
| `tts_max_inflight` | `3` | Concurrent TTS synthesis requests. If omitted, YUI uses `1`. |

The **Voice** tab's **Voice server** row reads `tts_default_voices` through `getDefaultVoices`. When voice is turned on, it adds the voice for the app language to the voice list and selects it.

Each provider has its own endpoint shape. Each adapter decides how the cue's `voice` rides in the request, and where the voice list comes from.

Once `tts_base_url` is set, the **{provider} tuning** group under **Advanced** on **Voice** has one row for each synthesis parameter of the active provider, showing the character's stored value or the provider's default. Every speech request carries every parameter of the active provider: the stored value or the default.

The values are per character in `yui.tts-params`, copied when a character is made from another, and never in a card. A character made by importing a card or a preset file is made from the character of the window that imports, so it starts with that character's values, as it does with the provider and the voice.

| Provider | Parameter | Sent as | Type | Range | Default |
| --- | --- | --- | --- | --- | --- |
| Irodori | `speed` | `speed` | number | 0.5–2.0 | 1.0 |
| Irodori | `num_steps` | `irodori.num_steps` | integer | 1 or more | 40 |
| Fish Audio | `speed` | `prosody.speed` | number | 0.5–2.0 | 1.0 |
| Fish Audio | `temperature` | `temperature` | number | 0–1 | 0.7 |
| Fish Audio | `top_p` | `top_p` | number | 0–1 | 0.7 |
| Style-Bert-VITS2 | `style_weight` | `style_weight` | number | 0–20 | 1.0 |
| Style-Bert-VITS2 | `length` | `length` | number | 0.1–2.0 | 1.0 |
| Qwen3-TTS Base | `speed` | `speed` | number | 0.25–4.0 | 1.0 |
| OpenAI | `speed` | `speed` | number | 0.5–2.0 | 1.0 |

### Irodori

[Irodori TTS Server](https://github.com/Aratako/Irodori-TTS-Server) is the reference deployment. It must serve a v5 checkpoint, and its default is `Aratako/Irodori-TTS-v5-Small`. Follow that repo's README to run it (default port 8088).

YUI writes the voice's `tags` and `scope` into the text and sends its `style_caption` as `irodori.style_caption`. Its synthesis parameters are `speed` and `irodori.num_steps` (see [Voice](#voice)). Irodori serves Japanese only, so instruct your backend agent to respond in Japanese.

```json
"tts_provider": "irodori",
"tts_base_url": "http://localhost:8088",
"tts_model": "irodori-tts",
"tts_speaker": "<voice-id>"
```

`tts_model` must match the name the server is configured under, or the server answers 400.

The TTS server decides which voice IDs are available (`GET /v1/audio/voices`). YUI ships no bundled catalog. The panel's voice section lists them. `tts_speaker` picks the one used until you choose another there.

Voices live in the server's `voices/` directory. The panel uploads imported reference clips with `POST`/`PUT /v1/audio/voices` and removes them with `DELETE /v1/audio/voices/{voice_id}`.

If the server does not list the voice that a local clip was imported under, the voice list refresh uploads that clip again.

### OpenAI

1. Create a key at [https://platform.openai.com/api-keys](https://platform.openai.com/api-keys).
2. On **Voice**, open **Advanced**, then the **Voice server** row under **Speech synthesis**, and pick **OpenAI** as the **Provider**. The server URL becomes `https://api.openai.com` and the model `gpt-4o-mini-tts`.
3. Paste the key into the **TTS API key** field.

At `https://api.openai.com`, the voice section lists OpenAI's 13 built-in voices: `alloy`, `ash`, `ballad`, `coral`, `echo`, `fable`, `nova`, `onyx`, `sage`, `shimmer`, `verse`, `marin`, `cedar`.

For a custom OpenAI-compatible URL, [enter the server's voice IDs on the Voice tab](../guide/voice.md#use-an-openai-compatible-tts-server). The list starts empty there, and YUI sends the selected ID as a string in `voice` and remembers the list and the character's pick for that URL.

Importing and re-uploading voices is off for this provider; a pasted voice ID is removed from the local list only. YUI sends the spoken text as `input` and sends the voice's `instructions` beside it. Its synthesis parameter is `speed` (see [Voice](#voice)).

The `tts-1` and `tts-1-hd` models ignore `instructions` and speak only `alloy`, `ash`, `coral`, `echo`, `fable`, `nova`, `onyx`, `sage`, and `shimmer`.

### Style-Bert-VITS2

Choose `style-bert-vits2` for the [Style-Bert-VITS2 FastAPI server](https://github.com/litagin02/Style-Bert-VITS2/blob/2.7.0/server_fastapi.py). Set `tts_base_url` to the server root (default `http://localhost:5000`) and `tts_model` to a model folder name (default `jvnv-F1-jp`).

The **Voice** tab lists the model's speakers from `GET /models/info`. Choose one there or set `tts_speaker` to its exact name. YUI sends `text`, `model_name`, `speaker_name`, `style_weight` and `length` as query parameters on `POST /voice`, and `style` when the cue's voice carries one (a `style2id` name). Without it, the server uses its default `Neutral` style.

For sentences longer than the default 100 characters, set `server.limit` to `-1` in the server's `config.yml` and restart the server.

### Qwen3-TTS

Choose `qwen3-tts` for vLLM-Omni 0.34.0. The preset uses `http://localhost:8091` and `Qwen/Qwen3-TTS-12Hz-0.6B-Base`. Match the URL and model to your server. Speech requests contain the named reference, `task_type: "Base"`, WAV output and speed. The adapter declares no per-sentence direction.

On **Voice**, drop a clip or choose **Add from file**. The registration sends the audio, name, consent recording ID and any reference transcript. vLLM-Omni stores the supplied ID as metadata. YUI asks for it on each upload. A preset file carries no consent ID, so import its voice separately. [vLLM-Omni speech API](https://github.com/vllm-project/vllm-omni/blob/v0.34.0/docs/serving/speech_api.md)

### Fish Audio

Fish Audio is a hosted service. To set it up:

1. Sign in at [https://fish.audio/](https://fish.audio/) and create an API key.
2. On **Voice**, open **Advanced**, then the **Voice server** row under **Speech synthesis**, and pick **Fish Audio** as the **Provider**. The server URL becomes `https://api.fish.audio` and the model `s2.1-pro-free`.
3. Paste the key into the **TTS API key** field.

The model field takes a [Fish model id](https://docs.fish.audio/developer-guide/models-pricing/models-overview), such as `s3-pro-free`. Fish serves and bills an unknown id as `s3-pro`. The free models accept only the default **Speed**. On `s3-pro`, **Variation** and **Top P** have no effect.

The voice section lists the models in your Fish account (`GET /model?self=true`) by their titles.

Importing an audio file uploads it as a voice model (`POST /model`, fast training) and selects the model Fish creates. Deleting a voice removes the model from your account.

A voice from Fish's public library that is not in your list can still be used. Paste its voice id, or its voice page URL such as `https://fish.audio/m/<id>`, into the field under the voice list. The voice then becomes the active voice. Deleting a pasted voice only takes it off the list.

Imported and pasted voices belong to the provider they were added under, so they are listed only while that provider is selected.

YUI sends the spoken text as `text` to `POST <tts_base_url>/v1/tts` and the model as a `model` HTTP header. The voice's `direction` rides in one `[...]` pair ahead of the sentence. Its parameters are `prosody.speed`, `temperature` and `top_p` (see [Voice](#voice)).

### STT

Serve any OpenAI-compatible transcription server at the configured URL, then set:

```json
"stt_base_url": "http://localhost:5517/v1"
```

YUI sends audio to `<stt_base_url>/audio/transcriptions`.

If the server requires auth, set `VITE_YUI_STT_KEY` in `.env.local` for a dev run. In any build, set the **STT API key** under **Speech recognition** on **Voice** instead. YUI sends the key as `Authorization: Bearer`.

A hosted API such as Groq also needs a model. You can set it as `stt_model` here (for example `"stt_model": "whisper-large-v3-turbo"`) or in the **STT model** field under **Speech recognition** on **Voice**, which overrides the file. To fix the spoken language, set `stt_language` the same way.

The **STT language** field under **Speech recognition** on **Voice** suggests Auto, English, and Japanese and takes any other ISO-639-1 code.

The address, model, and language entered under **Speech recognition** on **Voice** are one setting for every character, stored as `yui.stt-server`. A character created from another does not copy them; it reads the same ones.

## Keys

`VITE_YUI_*_KEY` values are read from `.env.local`, which is gitignored. This fallback applies to dev runs only. A release build reads only the keys entered in the settings window.

| Variable | Service | Where the panel field sits |
| --- | --- | --- |
| `VITE_YUI_CHAT_KEY` | Chat | **Connection**, **Advanced**, **Key** |
| `VITE_YUI_STT_KEY` | STT | **Voice**, **Speech recognition**, **STT API key** |
| `VITE_YUI_TTS_KEY` | TTS | **Voice**, **TTS API key** |

The key set in the panel wins. The environment value is the fallback, used when the panel field is empty. YUI sends each key as `Authorization: Bearer`.

The environment value is read at build time, so restart the dev server after editing it. Copy `.env.example` to `.env.local` to start.

## Character

`configs/avatar.json` holds the model and its framing.

- `vrm_url` is what the app loads at boot, and the bundled default is `/vrms/AvatarSample_A.vrm`.
- `framing.margin` and `framing.fov` set the per-model framing. The shipped `framing.margin` is `0.2`.
- `hit_test.alpha_threshold` sets the hit-test alpha threshold.
- `tap.touch_cue_cooldown_ms` sets the gap between touch cues to the agent. The shipped value is `60000` ms, one cue a minute, shared by every touch region and the head pat.
- Every tunable section in the file is required. The client reads each value from it and fails the load, naming any key the file leaves out.

`available` lists the models the **Character** tab's **Look** row offers. Each entry has `id`, `label`, `url` and `source` (`"bundled"`), and `id` is limited to `[A-Za-z0-9._-]`.

**Add from file…** under **Look** on **Character** copies the file into the app data directory and adds it to the model list. Nothing in the repo changes.

From the repo (`pnpm dev` or `pnpm tauri dev`), drop the file into `resources/vrms/`. Vite serves `/vrms/*` from there. That folder is gitignored, except for the bundled default.

Then set `vrm_url` to `/vrms/<file>.vrm` and add a matching `available` entry.

### Settings stage

`stage` in `configs/avatar.json` tunes her travel onto the settings stage and her entry there.

- She is picked up and held still for `pickup_hold_ms`, then carried in `carry_ms`, plus up to `carry_extra_ms` by distance, all of it at `carry_full_pt` logical points. A longer move vanishes and appears.
- While her Mood is `angry`, a fresh open keeps her on the desktop instead of visiting the stage; she kicks the Settings window aside when she can. Otherwise she plays `sulk` on the desktop, if she is standing and free and reduced motion is off.
- `entry_sets` names each Entry set's `emotions` and entry `clips`. `plain` is required and takes any emotion no entry set lists.
- `edge_entries` pins an entry clip's hips `inset` × her height beyond her window's right edge. An optional `play_ms` returns her to idle at that play time, and the pin eases back over `edge_release_ms`.

### Playful reactions

`playful` in `configs/avatar.json` tunes the playful gate and the window push.

- `resist_cooldown_ms` (`1800000`) is how long she waits before she pushes a button away again.
- `control_reaction_cooldown_ms` (`1800000`) is the minimum time between reactions to the same control.
- `look_away_cooldown_ms` (`30000`) is the minimum time between Look-aways.
- `window_kick_cooldown_ms` (`1800000`) is the gap between Settings window kicks.
- `window_push_wait_min` (`[20, 40]`) is the shortest and longest wait, in minutes, between idle pushes.
- `window_push_idle_ms` (`10000`) is how long the user must be idle before an idle push.

### Entrance

`entrance` in `configs/avatar.json` stages her launch Entrance from the monitor's bottom edge.

- `wide_width_ratio` (`1`) and `wide_height_ratio` (`1`) size the wide staging canvas as fractions of the monitor work area in `(0, 1]`.
- `peek_zoom` (`2`) scales her peek framing against that canvas.
- `clip_floor_y` (`0`) is the world-space Y of the clip floor matching `entrance_peek` and `entrance_pop`.

## Hotkeys

`configs/hotkeys.json` holds the global shortcut accelerators.

| Key | Shipped default | Purpose |
| --- | --- | --- |
| `summon_global` | `CmdOrCtrl+Shift+Y` | OS-wide: brings the window forward and opens the text input from any app |
| `push_to_talk` | `""` (off) | OS-wide, requires `stt_base_url`: hold to record speech, release to submit; holds under 200 ms are ignored and a 60 s hold auto-submits |

An empty string disables a shortcut. If the system refuses a shortcut, registration fails and a notice names it.

A Push to talk shortcut set or cleared in the **Push to talk** row on **Voice** wins over `push_to_talk`. A cleared one stays off.

## Filler

`configs/filler.json` holds the lines YUI speaks while a reply is pending, the lines for a turn that times out or cannot reach the backend, and the timing between them.

- `gap_ms` (`7000`), `gap_jitter_ms` (`1500`) and `gap_growth` (`2`) space the repeat lines.
- `max_repeats` (`3`) caps the repeats before one long-wait line.
- `long_wait_ms` (`40000`) is the silence before that long-wait line.
- `pools` holds the default lines for each language (`ja`, `en`, `ko`): a first line, repeat lines, a long-wait line, per-tool lines with a `_default`, a timeout line, an unreachable line, the Threads lines `threads_open` and `threads_raise`, and the Ask lines `ask_allow` and `ask_choose`.
- The break-off lines sit in the same pools: `ask_allow_interject` and `ask_choose_interject` for an Ask card that arrives while she speaks, and `resume` for the line she picks her speech up with.
- The quit-confirm line sits in the same pools: `quit_confirm` is the line she says while she holds the Quit pill and asks before YUI quits.
- The doze lines sit there too: `sleep_talk` as she starts a doze in the Focus armchair, and for a message that finds her asleep; then `wake_light` or `wake_deep`, by depth, once her eyes are open.

**Fillers while thinking** on **Voice** edits these lists per language, grouped by situation. Press a kind's name for its phrases; empty uses the default.

Her agent can rewrite them, except per-tool lines, for her current filler language through `yui_run` (`voice.filler.phrases.<tier>`, up to 10 lines of 80 characters).

### The emotion of a line

`emotions` gives a kind of line its emotion, for every language. A key is one of the `pools` lists above, with `tool` for all the per-tool lines. A value is `neutral`, `happy`, `angry`, `sad`, `relaxed`, `surprised`, `thinking`, `curious`, `sleepy` or `embarrassed`.

As shipped, every kind has one. The TTS provider's adapter turns the emotion into its own [voice direction](../guide/tts-emotion/index.md); a kind with no emotion has none. The two wake entries also pick the face she wakes with.

When a filler line's first sound starts, she shows that emotion on her face through every sentence, until the last sentence's sound ends or that sentence is skipped. She asks for the face once per line, only while no other face is held; a refused request gives the line no face.

A line that makes no sound, such as one written only, skipped or failed, asks for no face. `sleep_talk`, `wake_light` and `wake_deep` show no line face, as the Focus armchair owns her face from doze to wake. The Quit scene shows `quit_confirm`'s emotion from the pill at her chest, before the line sounds; with none, her own face.

### Editing and trying emotions

Each character may have her own emotion for a kind, picked in **Fillers while thinking** or written by her agent through `yui_run` at `voice.filler.emotions.<kind>`. Her value wins over this file, `"none"` (**No emotion**) means no emotion, and picking the shipped value or writing `null` clears it. **Reset emotions** clears all stored emotions while keeping custom phrases.

**Try** beside each kind says its first phrase in her window with that emotion's voice and face, also while fillers are off, and reads **Stop** until it ends. The emotion holds for every filler language, and an exported card carries it in `extensions.yui.filler.emotions`.

## Screen changes

`configs/screen.json` holds the screen-watch timings. The **On app switches and long stretches** row on **Talk first** edits them.

| Key | Shipped default | Meaning |
| --- | --- | --- |
| `prev_dwell_ms` | `600000` (10 min) | The departed app must have held the foreground this long for a switch to count |
| `settle_ms` | `90000` (90 s) | The new app must hold the foreground this long before the switch fires |
| `long_session_ms` | `2700000` (45 min) | One app held this long marks a long session, re-marked each period |

## Guardrails

`configs/guardrails.json` holds the guardrails: per-source debounce, hourly caps and attachment limits. The hourly cap fields under **Advanced** on **Talk first** override the caps, and the chain cap is set by **Max replies between characters** under **Advanced** on **Talk first**. An empty field uses the file.

| Setting | Shipped default | Meaning |
| --- | --- | --- |
| `rate_limit.window_ms` | `3600000` (1 h) | Length of the rolling window every cap counts in |
| `rate_limit.tier2_max` | `24` | Times each character speaks up per hour: proactive, schedule, agent, signal, milestone and addressed turns together |
| `rate_limit.urgent_max` | `120` | Urgent signal turns per hour for each character, counted apart from `tier2_max` |
| `rate_limit.addressed_chain_max` | `2` | Answers to another character in a row, before you speak again |

The **Wait after a conversation** field under **Advanced** on **Talk first** sets the proactive gap: the wait after any turn of that character starts before a proactive source speaks up on her own. Its default is `600000` ms (10 minutes), and `0` disables it. It is a per-character setting, `yui.proactive-pacer-gap`, not a key in this file.

The **How often she speaks up** control at the top of **Talk first** is the device-wide base pace, `yui.base-pace` (`low`, `normal` or `high`, default `normal`).

In each pet window the proactive gap and the idle cue minutes are multiplied by the base pace times the current span's pace from that character's active hours (per character store `yui.active-hours`, card key `extensions.yui.active_hours`).

Each pace is a factor: Less 3, Normal 1, More 0.5. An Off span contributes 1, so only the base pace applies while it holds.

`debounce_ms` holds a per-source window: `5000` for `os_event_watcher`, `0` for `user_input_source`, and `5000` for `screen_watcher`. `attachments` caps one turn at `max_count` `6` images and `max_image_bytes` `5242880` (5 MiB) per image.

## Noticing

These are the device and per-character settings that noticing reads. Through `yui_run` the agent writes the `character.speaking_reasons` row directly, and the `privacy.` rows only after you allow it. The rules are in [Noticing](noticing.md) and [Activity record](activity-record.md).

### Noticing rows

| Row | Shipped default | Meaning |
| --- | --- | --- |
| `privacy.noticing.enabled` | `false` | Turns noticing and the activity record on, under **Remembers what I'm doing** on **Talk first**. It stays off until a decision model key is accepted for the chosen provider |
| `privacy.noticing.paused` | `false` | Stops both without turning them off |
| `privacy.noticing.send_conversation` | `false` | Adds the last 10 messages of the current chat session to each decision request, oldest first, cut at 500 characters. The switch is **Send recent chat too**; while off the key is absent |
| `privacy.noticing.picture_interval_ms` | `180000` (3 min) | No second picture of the same window within this wait. 1 to 60 whole minutes, or `0` for the default |
| `privacy.noticing.settle_ms` | `20000` (20 s) | A window counts as settled after this long. 5 to 600 whole seconds, or `0` for the default |
| `privacy.noticing.away_ms` | `300000` (5 min) | `came_back` counts after being away this long; the shared lull keeps its own 5 minutes. 1 to 60 whole minutes, or `0` for the default |
| `privacy.noticing.break_wait_ms` | `1800000` (30 min) | A reason waiting for a break is dropped after this wait. 1 to 240 whole minutes, or `0` for the default |
| `privacy.noticing.response_timeout_ms` | `8000` (8 s) | The decision model may take this long. 3 to 30 whole seconds, or `0` for the default |
| `privacy.excluded_apps` | empty | Apps the activity record never writes or returns, that noticing skips, and that screen capture refuses: front-window and full-monitor capture both, while one is in front |
| `character.speaking_reasons` | eight seed rows per language | One character's list of speaking reasons, at most 30, under **Why {name} speaks up** on **Talk first** |

The window-picture switch is stored in `yui.noticing` as `sendWindowImage` (default `false`), with `windowImageSetUp` marking that it was turned on once. It has no agent row.

The five timing rows are allow rows stored in `yui.noticing-timing`, and can be changed under **Remembers what I'm doing › Timing** on **Talk first**; they accept 0 or a whole number of the unit shown, inside their range. The shared lull's 60 seconds and 5 minutes are not settings.

Each `character.speaking_reasons` row holds `{ id, label, applies, skips, does, timing, readiness, enabled, by?, until?, rest_until?, once? }`, with `timing` `urgent`, `now` or `break`. `applies`, `skips` and `does` hold up to 500 characters, and `until` and `rest_until` are local dates (`YYYY-MM-DD`).

Agent writes to `character.speaking_reasons` mark each new or changed row `by: "agent"`. Rows past their `until` date, and one-use rows once spoken, are removed. A `rest_until` date of today or earlier is dropped when the list is read.

An agent write may leave a row `urgent` only if the row was already `urgent` under the same id, its `applies`, `skips` and `readiness` are unchanged, and the write does not turn the row on.

The decision model's provider, address and key are not agent rows. They are set in Settings only.

**Thread turns** (`privacy.thread_turns`, default `off`) also shapes noticing. With it `off`, a Thread's arrival is no moment, and its title still goes out with the next moment as a waiting Thread.

## Ingress

The loopback listener takes external signals and the avatar RPC routes.

| Setting | Shipped default | Meaning |
| --- | --- | --- |
| **Signals from other programs** | off | Turns the listener on; a change applies at the next launch |
| **Local notification port** | `8770` | Port the listener binds on loopback |
| Request limits | Not configurable | 5 s to read the headers, 10 s to read the body, a 64 KiB body, and 64 connections at once |

Bare paths (`/signals`, `/avatar/state`, `/avatar/perch-targets`, `/avatar/command`, `/relations`) reach the active character in the main window. The `/presets/<id>/` paths reach the pet window bound to preset `<id>`. The route table, the replies and the envelope are in [Signals ingress](../reference/signals-ingress.md).

## Platform notes

- Idle watching works on both platforms. `os_idle_ms` polling is implemented on macOS and Windows, so idle-triggered and co-working proactive cues fire on either.
- Screenshot context needs Screen Recording permission on macOS, granted in System Settings → Privacy & Security. When macOS denies it, YUI skips the screenshot image and the status label offers Open screen settings.
- CI builds the Windows bundles, and they are tested on Windows.
