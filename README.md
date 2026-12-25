<div align="center">

# YUI

**Make your agent your waifu.**

*YUI gives the agent you already run a body on your desktop. She stands on your windows, follows your cursor, and talks when she has something to say.*

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-yw0nam.github.io%2FYUI-8A63D2)](https://yw0nam.github.io/YUI/docs/)
[![Discussions](https://img.shields.io/github/discussions/yw0nam/YUI?logo=github)](https://github.com/yw0nam/YUI/discussions)
[![CI](https://github.com/yw0nam/YUI/actions/workflows/ci.yml/badge.svg)](https://github.com/yw0nam/YUI/actions/workflows/ci.yml)

[Try it in your browser](https://yw0nam.github.io/YUI/) · [Install](#install) · [Demo video](https://youtu.be/dIOQdoAp0GE) · [Docs](https://yw0nam.github.io/YUI/docs/) · [Discussions](https://github.com/yw0nam/YUI/discussions) · [日本語](README.ja.md)

<a href="https://youtu.be/dIOQdoAp0GE"><img src="docs/public/yui-hero.gif" alt="YUI: a VRM character standing over a browser window as a transparent, always-on-top overlay. Her head and eyes follow the mouse cursor, then she answers a typed question about what is on screen in a speech bubble" width="820"></a>

</div>

_Named after [Yui from *Sword Art Online*](https://swordartonline.fandom.com/wiki/Yui): an AI who stopped being a program and became someone you come home to._

## Install

You need a Mac with Apple Silicon or a Windows x64 PC, and an agent or a model server for her to think with.

| | Download from the [Releases page](https://github.com/yw0nam/YUI/releases/latest) | First launch |
| --- | --- | --- |
| **macOS** 11 or later, with Safari 16 or later | `.dmg` | System Settings → Privacy & Security → **Open Anyway**, once |
| **Windows** x64 | `-setup.exe` or `.msi` | Allow the warning, once |

Then connect your agent:

1. Open YUI. She climbs up from the bottom of your screen and tells you she is not connected yet. Choose **Connect**.
2. Pick the agent you already run, **OpenClaw** or **Hermes Agent**, and choose **Copy prompt**. Give the prompt to your agent, and it sets up its side.
3. When the agent asks, restart its gateway, run the command the tab shows, and paste the key it prints.
4. Press `/` (or `Cmd/Ctrl+Shift+Y`) and say hello.

No agent yet? **No agent yet** links each agent's install guide. It also takes the address and key of any OpenAI-compatible server or API, which is the lighter start.

You can also [install with a coding agent or build from source](docs/guide/installation.md).

## What she does

**She lives on your windows.** She sits on a window's top edge, peeks around its side, strolls, climbs and jumps across. Drop her in mid-air and she lands on whatever is below.

<img src="docs/public/yui-locomotion.gif" alt="YUI walking along the bottom of the screen, climbing the side of the screen, jumping onto a window top and sitting on its edge, and falling to the floor after being dropped in mid-air" width="720">

**You see your agent work.** While it uses a tool, panels circle her and she taps the one in use. Then she tells you the result, with a face, a gesture and a tone of voice your agent picked.

<img src="docs/public/yui-tool-panels.gif" alt="YUI sits on a terminal window. The user types: Run the checkout tests. Panels circle her while she taps one, then she answers in a speech bubble that the tests pass and asks whether to open the PR" width="720">

**She keeps you company.** Start a Focus and she sits down in an armchair beside you, keeps watch, and dozes when it stays quiet. She speaks first when there is a reason to, as often as you allow, and says nothing when nothing is worth saying.

<img src="docs/public/yui-focus-chair.gif" alt="YUI sits in an armchair beside a document and dozes off. The user asks: Are you asleep? She wakes and answers: I was keeping watch. The whole time." width="720">

**Bring more than one.** Up to four characters share your desktop, each with her own agent, persona, voice and VRM model. They pass your message on to each other and answer in turn.

<a href="https://youtu.be/m8myp8pT4Yw"><img src="docs/public/yui-scenario-together.gif" alt="Two characters stand on the desktop beside a browser page. The user asks both of them to look themselves up, and each answers in turn in the chat window" width="400"></a> <a href="https://youtu.be/LQpZq9HcIuk"><img src="docs/public/yui-scenario-address.gif" alt="In the chat window, one character passes the user's question to the other, who answers her" width="400"></a>

**She minds when you leave.** Pick **Quit** and she takes the button and hugs it.

<img src="docs/public/yui-quit-hug.gif" alt="The user opens the menu around YUI and picks Quit. She takes the Quit button, hugs it to her chest, and says: You're leaving already?" width="720">

<details>
<summary><strong>Everything else she can do</strong></summary>

| | |
| --- | --- |
| **Talk** | Type, speak, or hold a push-to-talk shortcut in any app. Interrupt her mid-sentence. Send images. |
| **Look** | Load your own VRM model and `.vrma` motions. Import and export character cards. |
| **Remind** | Greetings, a morning briefing, and a reminder 5 minutes before a meeting, set up by asking her once. |
| **Notice** | Turn on **Remembers what I'm doing**, with your own Google or Alibaba Cloud key, and she speaks up when your work gives her a reason, such as an error that keeps coming back. |
| **Follow your coding agents** | A plugin shows the conversations of Claude Code and Codex as Threads you read in YUI. |
| **Use tools** | Plugins add tools such as a browser, and she shares a terminal with you after you press Allow. |
| **Fit in** | English, Japanese and Korean, a Day and a Night theme, and adjustable text size. |

The [feature list](docs/guide/features.md) has every item, and [What's new](docs/guide/whats-new.md) has the latest release.

</details>

## How it fits together

- **YUI is the body.** It notices what happens on your desktop, passes it to the brain, and gives the answer a face, a voice and a gesture. It ships no model and writes no replies.
- **Your agent is the brain.** [OpenClaw](integrations/openclaw/README.md) and [Hermes Agent](integrations/hermes/README.md) bring memory, a persona, background work and turns they start on their own. This is the setup we recommend.
- **A plain model server works too.** Any OpenAI-compatible endpoint gives you chat, and expressions when the model calls tools ([Connect a backend](docs/guide/connect-a-backend.md)).
- **Her voice is yours to pick.** Irodori, OpenAI, Fish Audio, Qwen3-TTS and Style-Bert-VITS2 speak for her, and any OpenAI-compatible transcription server listens ([Voice in and out](docs/guide/voice.md)).
- **Anyone can write a brain.** The [WebSocket contract](docs/guide/write-a-backend.md) is documented for agent authors.

## Privacy

YUI has no telemetry, analytics or crash reporting, and it does not update itself. What you say goes to the agent or server you connect, and speech goes to the voice servers you set.

She sees your screen only when you allow it. Two features that send more, **Send my screen with every message** and **Remembers what I'm doing**, are off until you turn them on. API keys are stored on your computer in plain text.

[Privacy](docs/guide/privacy.md) lists what is sent, to whom, and what stays on your computer.

## Documentation

| Goal | Start here |
| --- | --- |
| Connect an agent or a model | [Connect a backend](docs/guide/connect-a-backend.md) · [How YUI works](docs/guide/how-it-works.md) |
| Give her a voice and ears | [Voice in and out](docs/guide/voice.md) · [Voice direction](docs/guide/tts-emotion/) |
| Learn the controls and settings | [What she can do](docs/guide/capabilities.md) · [Controls](docs/guide/controls.md) · [Settings](docs/guide/settings.md) |
| Change her look, persona or motions | [Cards](docs/guide/cards.md) · [Motions](docs/guide/motions.md) |
| Add tools, skills and coding agents | [Plugins](plugins/README.md) · [Skills](skills/README.md) · [Coding agents](coding-agents/README.md) |
| Build something for YUI | [Write a plugin](docs/guide/write-a-plugin.md) · [Write a backend](docs/guide/write-a-backend.md) · [Add a TTS provider](docs/guide/add-a-tts-provider.md) |
| Work on YUI itself | [`CONTRIBUTING.md`](CONTRIBUTING.md) · [Build, run, and logs](docs/agent-guide/build-run.md) · [`AGENTS.md`](AGENTS.md) for coding agents |

## Known limitations

- Intel Macs and Linux are not officially supported.
- **Sit on windows**, her climbing up onto windows by herself, is marked **Experimental** in the app.
- Irodori speaks Japanese only, and needs a server that serves a v5 checkpoint.

## Community

- Ideas: [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas) · Questions and show-and-tell: [Discussions](https://github.com/yw0nam/YUI/discussions) · Bugs: [open an issue](https://github.com/yw0nam/YUI/issues/new?template=bug.md)
- If YUI made your desktop a little warmer, a ⭐ helps others find her.

## Credits and license

Motions come from [Mate Engine](https://github.com/shinyflvre/Mate-Engine) by Shiny, necocoya's [EmoteSet_Free_v130](https://booth.pm/ja/items/1065089), [Mixamo](https://www.mixamo.com/), Bandai Namco Research's [Motiondataset](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset), and clips made for YUI by AI. The default character is AvatarSample_A from [VRoid Studio](https://vroid.com/en/studio) by pixiv Inc. Only the tool-panel, armchair and Quit clips show the default character. The demo videos and the other clips use VRM models and voices that YUI does not include. [`CREDITS.md`](CREDITS.md) has the full terms.

YUI is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE): free for noncommercial use, modification and redistribution with attribution. **Commercial use requires permission from the author** ([https://github.com/yw0nam](https://github.com/yw0nam)). The motions made for YUI are under the same terms. The other motions, the default character, the armchair and the voice-activity detection files keep their own licenses, listed in [`CREDITS.md`](CREDITS.md).
