<div align="center">

# YUI

**Make your agent your waifu.**

*YUI gives the agent you already run a body on your desktop. She stands on your windows, follows your cursor, and talks when she has something to say.*

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-yw0nam.github.io%2FYUI-8A63D2)](https://yw0nam.github.io/YUI/docs/)
[![Discussions](https://img.shields.io/github/discussions/yw0nam/YUI?logo=github)](https://github.com/yw0nam/YUI/discussions)
[![CI](https://github.com/yw0nam/YUI/actions/workflows/ci.yml/badge.svg)](https://github.com/yw0nam/YUI/actions/workflows/ci.yml)

[Try it in your browser](https://yw0nam.github.io/YUI/) · [Quickstart](#quickstart) · [Demo video](https://youtu.be/dIOQdoAp0GE) · [Docs](https://yw0nam.github.io/YUI/docs/) · [Discussions](https://github.com/yw0nam/YUI/discussions) · [日本語](README.ja.md)

<a href="https://youtu.be/dIOQdoAp0GE"><img src="docs/public/yui-hero.gif" alt="YUI: a VRM character standing over a browser window as a transparent, always-on-top overlay. Her head and eyes follow the mouse cursor, then she answers a typed question about what is on screen in a speech bubble" width="820"></a>

</div>

_Named after [Yui from *Sword Art Online*](https://swordartonline.fandom.com/wiki/Yui): an AI who stopped being a program and became someone you come home to._

## Quickstart

You need a Mac with Apple Silicon or a Windows x64 PC. No terminal or coding agent is required.

Deprecated, removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)): the free Gemini key, the OpenAI, Ollama, LM Studio, Groq and Google Gemini presets, and the `responses` transport. The `push` and `chat_completions` transports stay: OpenClaw and Hermes Agent over `push`, and a backend typed by hand on Chat Completions.

1. Download the installer from the [Releases page](https://github.com/yw0nam/YUI/releases/latest). On a Mac, take the `.dmg`; it needs macOS 11 or later with Safari 16 or later, because the app's web view is the system WebKit. On Windows, take the `-setup.exe` or the `.msi`. The macOS build is signed ad hoc, so the first launch needs System Settings → Privacy & Security → Open Anyway.
2. Open YUI. She appears on your screen and tells you she is not connected yet. Choose **Connect**.
3. On the **Connection** page, pick the agent you already run, **OpenClaw** or **Hermes Agent**, and choose **Copy prompt**. Give the prompt to your agent and it sets up its side. When the agent asks, restart its gateway, run the command the page shows, and paste the key that command prints.
   - No agent yet? Choose **No agent yet**, then **If you don't want an agent, start with a free Gemini key**. Make a free key in Google AI Studio, paste it, and choose **Connect**. The free tier has a daily limit, and Google may use what you send to improve its products. This free key path is deprecated, removed in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)).
4. Press `/` (or `Cmd/Ctrl+Shift+Y`) and say hello. On a free key she greets you first in a new conversation. With OpenClaw or Hermes Agent her persona lives in the agent, so she waits for you to speak first.

An agent connected this way gives her the most: memory that lasts, background work, Ask cards, backend commands, and turns the agent starts on its own. A free Gemini key (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) or a plain OpenAI-compatible server is the lighter start. You get chat, plus expressions and YUI's tools when the model calls tools.

To have a coding agent install YUI, or to build it from source, see [Install](docs/guide/installation.md).

- To use another model or server, choose **Set it by hand** on the same page. You can reopen it any time: right-click her and choose **Settings**, then **Connection**.
- To talk by voice, set up a voice server on the **Voice** page and a speech recognition server on **Listening and bubble**, then pick her voice in **Settings → Voice**.
- On a Chat Completions server, pick a model that supports tool calling, such as `gpt-5-mini` on OpenAI or `llama-3.3-70b-versatile` on Groq.

## What she does

### She lives on your windows

<img src="docs/public/yui-locomotion.gif" alt="YUI walking along the bottom of the screen, climbing the side of the screen, jumping onto a window top and sitting on its edge, and falling to the floor after being dropped in mid-air" width="720">

She perches on a window top, peeks around a side edge, strolls the floor and window tops, and jumps between windows. Drop her in mid-air and she falls to the first surface below and lands.

### She reacts with her face, body, and voice

<img src="docs/public/yui-feature-cues.jpg" alt="YUI laughing with a hand raised to her mouth and her eyes closed in a happy expression, above a speech bubble that reads: The build passed. Want me to open the pull request for review?" width="360">

Her brain picks an expression, a gesture, and a tone of voice for each reply, so she laughs, sulks, or gets embarrassed while she talks. Her mouth moves with her speech, and she reacts when you tap or pat her.

### She speaks first, with restraint

<img src="docs/public/yui-feature-proactive.png" alt="The Proactive settings page: How often she speaks up (Less, Normal, More) over What she reacts to, one switch per source: Quiet for a while, Scheduled greetings, Screen changes, Thread reactions, and External signals" width="400">

She greets you at set times, checks in after you have been idle, and, if you turn it on, notices when you switch apps. You set how often she may speak up on her own, and she says nothing when nothing is worth saying.

### Several characters, one conversation

Each character keeps her own brain, persona, voice, VRM model, and history. Up to four can share your desktop.

One chat window holds the conversation and shows one line at a time. Pick who you are talking to, everyone at once, or type `@name`. Your voice goes to the same pick. They can also pass your message on to each other.

<a href="https://youtu.be/m8myp8pT4Yw"><img src="docs/public/yui-scenario-together.gif" alt="Yangyang and Suisui stand on the desktop beside a browser page; the user asks both of them to look themselves up, and each answers in turn in the chat window" width="400"></a> <a href="https://youtu.be/LQpZq9HcIuk"><img src="docs/public/yui-scenario-address.gif" alt="In the chat window, Yangyang passes the user's question to Suisui, and Suisui answers her" width="400"></a>

### Plugins and skills

Plugins give her new tools, such as a browser she looks things up in. Skills teach her brain new jobs, such as a daily briefing. Coding-agent plugins bring your coding agent's conversations into YUI as Threads you read, and teach a coding agent to build a plugin. See [Plugins](plugins/README.md), [Skills](skills/README.md), and [Coding agents](coding-agents/README.md).

And more:

- Characters: your own VRM model, Tavern Card import and export, how each feels about you and the others.
- Chat: voice you can interrupt, image attachments, a chat history, a Character menu on right-click, Ask cards and `/` commands from an agent brain.
- App: a terminal you share with your agent (its first read or write asks for your Allow), tools it can use on your computer, text size, Dawn and Hearth themes, English, Japanese and Korean UI.

See the [full feature list](docs/guide/features.md).

## How it works

YUI is the body, and the model or agent you connect is the brain. YUI notices what happens, such as a message from you, a quiet stretch, or a switch to another app, and passes it to the brain. The brain decides whether to answer and what to say, and YUI gives that answer a face, a voice, and a gesture.

YUI ships no model of its own, so pick the brain by what it can do. Her settings, your Threads, terminals and plugins all go through one tool, `yui_run`, where the brain writes a short script. Looking at the screen is a separate tool, `yui_look_screen`. Writing those scripts takes a model that is good at tool calling and code. Claude Sonnet 5.5 through Hermes Agent handled all 40 of our test turns. GPT-OSS-120B and Gemma-4-26B sometimes lost their results or made up calls, so these features are less reliable on them.

### An open-source agent (recommended)

The agent brings memory, its own persona, chat-history search and more, so it is the brain we recommend.

YUI supports [OpenClaw](integrations/openclaw/README.md) and [Hermes Agent](integrations/hermes/README.md) today. Another agent can join by implementing the [push contract](docs/guide/write-a-backend.md) ([every frame](docs/reference/push-transport.md) is in the reference), as the OpenClaw channel plugin and the Hermes platform plugin do, or through the Responses API if it only answers requests.

### Any OpenAI-compatible endpoint

This is the quickest start. You get chat, persona text you write in the app, and expressions when the model calls tools.

Memory needs an agent. Turns the brain starts on its own, Ask cards and backend commands need an agent that speaks push.

### Providers

Pick each provider in **Settings → Connection**.

| | Providers |
| --- | --- |
| Chat | [OpenClaw](integrations/openclaw/README.md) · [Hermes Agent](integrations/hermes/README.md) · any OpenAI-compatible endpoint (OpenAI · Ollama · LM Studio · Groq · Google Gemini; these presets are deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) |
| Voice (TTS) | [Irodori](https://github.com/Aratako/Irodori-TTS-Server) (Japanese) · OpenAI-compatible · [Fish Audio](https://fish.audio/) |
| Speech recognition | Any OpenAI-compatible transcription endpoint · Groq |

<details>
<summary>Provider details</summary>

#### Chat

| Provider | Protocol (`chat_api`) | Hosting | Example model |
| --- | --- | --- | --- |
| [OpenClaw](integrations/openclaw/README.md) | `push` | Self-hosted | The model the agent runs |
| [Hermes Agent](integrations/hermes/README.md) | `push`, `responses` (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | Self-hosted | The model the agent runs |
| OpenAI (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | `chat_completions` | Hosted, API key | `gpt-5-mini` |
| Ollama (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | `chat_completions` | Local | `qwen3` |
| LM Studio (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | `chat_completions` | Local | Any tool-calling model |
| Groq (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | `chat_completions` | Hosted, API key | `llama-3.3-70b-versatile` |
| Google Gemini (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)) | `chat_completions` | Hosted, API key, free tier | `models/gemini-3.5-flash-lite` |
| Custom endpoint | `chat_completions`, `responses` (deprecated, removed in v0.9.0, [#2499](https://github.com/yw0nam/YUI/issues/2499)), `push` | Any server that speaks the protocol | Tool-calling model on `chat_completions` |

#### TTS

| Provider | Hosting | Default model | Voices |
| --- | --- | --- | --- |
| [Irodori](https://github.com/Aratako/Irodori-TTS-Server) | Self-hosted | `irodori-tts` | The server's voices and imported reference clips, Japanese only |
| OpenAI-compatible | Your own server (vLLM-Omni, openedai-speech, Kokoro-FastAPI, …) | the model your server expects | voice IDs you paste on the Voice page |
| [Fish Audio](https://fish.audio/) | Hosted, API key | `s2.1-pro-free` | Your account's voice models, imported clips, and any library voice id |

#### STT

| Provider | Hosting | Setup |
| --- | --- | --- |
| Any OpenAI-compatible transcription endpoint (`/audio/transcriptions`) | Local or hosted | `stt_base_url` |
| Groq | Hosted, API key | `stt_base_url` and `stt_model`, for example `whisper-large-v3-turbo` |

The [connection guide](docs/guide/connect-a-backend.md) covers each setup. Missing a provider? Ask in [Discussions](https://github.com/yw0nam/YUI/discussions) or send a PR.

</details>

## Privacy

YUI has no telemetry, analytics, or crash reporting, and it does not update itself. New versions come from the Releases page.

What you say goes only to the brain you connect, at the address you set on the Connection page. Each turn also tells the brain the time, the app in front with its window title, and a few state notes such as do not disturb. Your recorded speech goes only to the speech recognition server you set, and her replies go only to the voice server you set. A hosted service you connect, such as Gemini, OpenAI, Groq or Fish Audio, handles what it receives under its own terms.

She sees your screen only when you allow it. Both screen switches under **Permissions** are off by default, and screen watch sends no pixels unless **Attach screenshot** is on. Screenshots go to the brain you connect. On macOS, capture also needs the Screen Recording permission.

On your computer, YUI keeps its settings and API keys in the app's local storage, in plain text. It keeps a 14-day log of the apps and window titles you have in front, and a 14-day record of each turn with the context sent to the brain. The local server that outside agents use to send her signals and Threads is off by default and listens only on 127.0.0.1.

The app contacts GitHub only for plugins: to read the plugin catalog when you open it, and to download a plugin you install from it. A plugin you add runs as a local program with your user account's access, so add only plugins you trust.

## Known limitations

- Intel Macs and Linux are not officially supported.
- Climbing up window sides and onto the monitor above is marked as in development in the app.
- Irodori TTS speaks Japanese only.

## Documentation

- Getting started: [Install](docs/guide/installation.md) · [Install with a coding agent](docs/guide/install.md) · [Connect a backend](docs/guide/connect-a-backend.md) · [Voice in and out](docs/guide/voice.md)
- Using YUI: [What she can do](docs/guide/capabilities.md) · [Features](docs/guide/features.md) · [Controls](docs/guide/controls.md) · [Settings](docs/guide/settings.md) · [Cards](docs/guide/cards.md) · [Plugins](docs/guide/plugins.md)
- Extending YUI: [Write a plugin](docs/guide/write-a-plugin.md) · [Contribute a plugin](docs/guide/contribute-a-plugin.md) · [Add a TTS provider](docs/guide/add-a-tts-provider.md) · [Send signals from a producer](docs/guide/signals-producer.md) · [Motions](docs/guide/motions.md) · [Voice direction](docs/guide/tts-emotion/)
- Developing YUI: [Build, run, and logs](docs/agent-guide/build-run.md) · [Project structure](docs/agent-guide/project-structure.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`AGENTS.md`](AGENTS.md) for coding agents · [`GLOSSARY.md`](GLOSSARY.md) glossary · [Backend contract](docs/reference/client-context.md)

## Community

- Feature ideas and requests: [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas)
- Questions and show-and-tell: [GitHub Discussions](https://github.com/yw0nam/YUI/discussions)
- Bugs: [open an issue](https://github.com/yw0nam/YUI/issues/new?template=bug.md)
- If YUI made your desktop a little warmer, a ⭐ helps others find her.

## Credits

Motions come from [Mate Engine](https://github.com/shinyflvre/Mate-Engine) by Shiny, necocoya's [EmoteSet_Free_v130](https://booth.pm/ja/items/1065089), [Mixamo](https://www.mixamo.com/), and clips made for YUI by AI. The default character is AvatarSample_A, a sample model of [VRoid Studio](https://vroid.com/en/studio) by pixiv Inc.

The demo videos and GIFs use other VRM models and voices, which YUI does not include. You can load your own VRM.

<details>
<summary>Full asset credits and terms</summary>

The motion assets (`public/motions/*.vrma`) come from three sources.

Most clips are extracted from the [Mate Engine](https://github.com/shinyflvre/Mate-Engine) project by Shiny, used under Mate Engine's non-commercial terms: free for personal, study, and non-revenue use with attribution to Shiny; commercial use requires separate permission from Shiny.

The necocoya clips are from `Emote詰め合わせ(無料版)` / EmoteSet_Free_v130 by the circle アンテナショップねここや ([https://necocoya.booth.pm/](https://necocoya.booth.pm/)): `suneru.vrma` as `sulk`, and sixteen more (`hi_01`, `hi_02`, `bow`, `excited`, `banzai`, `peace_01`, `peace_02`, `flustered`, `startled`, `stretch`, `gaow`, `peek_in`, `orz`, `shy_01`, `shy_02`, `sleep`). Distribution names the product, the circle and this Booth link. Modification, conversion and bundling with that credit are permitted; standalone resale of the raw file is prohibited.

The locomotion clips `walk`, `jump`, `falling`, `landing` and the climb set (`climb_up`, `climb_up_done`, `climb_down`, `climb_down_landing`) are from [Mixamo](https://www.mixamo.com/), royalty-free under the Mixamo terms.

The bundled default VRM model (`resources/vrms/AvatarSample_A.vrm`) is AvatarSample_A, a sample model of [VRoid Studio](https://vroid.com/en/studio) by pixiv Inc., distributed under pixiv's [AvatarSample conditions of use](https://vroid.pixiv.help/hc/ja/articles/4402394424089). It is not CC0; no credit is required. See [`resources/vrms/AvatarSample_A.PROVENANCE.md`](resources/vrms/AvatarSample_A.PROVENANCE.md) for the full notice.

The voice-activity detection files in `public/vad/` come from [@ricky0123/vad-web](https://github.com/ricky0123/vad) (ISC License), the [Silero VAD](https://github.com/snakers4/silero-vad) model (MIT License), and [ONNX Runtime Web](https://www.npmjs.com/package/onnxruntime-web) (MIT License). Their copyright lines and license texts are in [`public/vad/LICENSE-VAD.txt`](public/vad/LICENSE-VAD.txt).

</details>

## License

YUI is source-available. Its source code is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE): free for noncommercial use, modification, and redistribution with attribution. **Commercial use requires permission from the author** ([https://github.com/yw0nam](https://github.com/yw0nam)).

The bundled motion assets (`public/motions/*.vrma`) are not covered by this license. Each follows its original author's terms. See [Credits](#credits) above. The voice-activity detection files in `public/vad/` are not covered either; each follows its original license, listed under [Credits](#credits).
