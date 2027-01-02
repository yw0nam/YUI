---
description: "Every feature of YUI, the VRM desktop companion for your AI agent, grouped by area."
---

# Features

Everything YUI does, grouped by area. [What she can do](capabilities.md) covers the same in prose.

## Character

| Feature | What it does |
| --- | --- |
| Models | VRM 1.0 and 0.x with hot-swap, the bundled AvatarSample A, and imports you can rename or delete |
| Faces | The photo you pick for a character, or a portrait rendered from her model when you pick none |
| Emotions and motions | Every expression, reaction and ambient clip she plays ([catalog](motions.md)) |
| Cursor gaze | Her head and eyes follow the cursor on screen, with small eye movements at rest and while she tracks a target |
| Lipsync | Mouth movement that follows speech amplitude, with a gain slider |
| Idle liveliness | Blinking, swaying, breathing, looking around, and small eye movements at rest, quieter under reduced motion |
| Camera | Auto-framing, zoom with the wheel, orbit with Shift+drag, and a reset to the front view |
| Speaking stance | She stands calmly while she speaks and gestures at about half of the sentences that carry no motion |
| Relations | Her feelings toward you and the other characters, set by hand or by the backend |
| Requests | She may accept or negotiate any request, or turn one down and say why in her own words |

The backend can pick all 10 emotions and the motions each character allows (9 shipped, plus the user's custom motions). Each emotion has a fallback.

## Desktop pet

| Feature | What it does |
| --- | --- |
| Overlay | Transparent, frameless, and always on top, with clicks passing through empty pixels |
| Drag and resize | Native dragging across monitors, and resizing with Ctrl+wheel at her feet |
| Perch and peek | She follows a moved or resized host window. She falls when it closes, when another window covers her seat, when it shrinks past her seat, or when her seat leaves the screen. Peek still ends when its window moves |
| Locomotion | Walking, window-top jumps, falls that end in a landing, and climbing |
| Touch | Taps on the head, chest, and hips, plus a head pat. Together they send her backend at most one touch cue a minute |
| Playful reactions | She pushes a button away once, hugs **Quit** when you pick it, turns from an unwanted cursor, and sometimes pushes a window aside, kicking Settings when angry. **Push other apps' windows** adds other apps. **Let her act up** on **Movement** turns all of this off, along with mouth tape and paper bubble; **Excluded apps** keeps it out of listed apps |
| Tool panels | While tools run, panels circle her and she works on one, standing, seated on a window, or in the armchair |
| Focus armchair | During a Focus she sits in an armchair, keeps watch, and dozes when it stays quiet. She talks in her sleep, and a message wakes her |
| Launch entrance | She climbs up from the bottom of the screen when YUI starts |
| Summon and tray | A global summon shortcut, and a tray menu with Settings, Terminal, and Quit |

## Conversation and voice

| Feature | What it does |
| --- | --- |
| Speech bubble | Streaming markdown at 40 ms per character, with **History**. A long reply turns its pages with her voice, and a code block or a table is shown but not read aloud |
| Text input | Up to 6 image attachments by paste, drag, or picker |
| Things to do | A list beside the text input for Focus together, a morning briefing, a reminder 5 min before a meeting, and Free time for her own interests |
| Voice input | Voice detection through any OpenAI-compatible STT endpoint, with barge-in, or Push to talk: hold a shortcut in any app while you speak |
| Voice output | Sentence-by-sentence TTS on Irodori, an OpenAI-compatible server, Fish Audio, Qwen3-TTS, or Style-Bert-VITS2 ([voice direction](tts-emotion/)) |
| Answering in writing | While her voice cannot speak, she wears tape on her mouth and holds a Notepad, and her reply shows on a paper bubble. **Tape her mouth when muted** on **Movement** turns it off |
| Pronunciation list | `word=reading` pairs that change the voice, never the bubble |
| Waiting filler | A thinking motion and short lines while a reply is pending, editable per language |
| History and message window | History on the device with every Signal, and an optional message window |
| Unified chat window | One window for every open character, with a cast row |
| Threads | Outside conversations from coding agents, read in the Threads window; the Waiting for you chip marks those that need you, and Attach to chat hands one to her with your next send |
| Ask window | A WebSocket backend's question in her own window beside her, answered by choice or text; a timed one shows the time left. When one arrives while she talks, she finishes her sentence, points at it, and resumes afterwards |
| Artifact window | Text, code, a table, or a visual report from her backend, in a window beside her (desktop app) |
| Letters | What she wants to do in her own time, written to you. An envelope beside her marks a new one; read, page through and throw away letters from there or from **Letters** under **More** in the Character menu (desktop app) |

## Backend

| Feature | What it does |
| --- | --- |
| Chat protocols | WebSocket for an agent (OpenClaw, Hermes Agent), or Chat Completions, set on Connection ([WebSocket transport](../reference/websocket-transport.md)) |
| Express cues | `generate_express` for emotion, motion, and voice direction ([contract](../reference/client-context.md)) |
| Browser tool | Web pages in ego lite, in a task space per character, from the official `browser` plugin |
| Provider presets | OpenClaw and Hermes Agent, and a custom endpoint set by hand on Chat Completions |
| Per-turn context | The time, the frontmost app, a screenshot, posture, and the last outcome ([format](../reference/client-context.md)) |
| Silence | An empty reply or a bare `[SILENT]` token, taken as a silent turn |
| Delegated tasks | On WebSocket, a chip for background work, with saved history |
| Backend commands | Slash commands a WebSocket backend offers, run from the text input |
| Agent setup | The **Connection** tab connects OpenClaw or Hermes Agent through a copied setup prompt |
| Thinking depth | How deeply the model thinks, set on Connection; a WebSocket backend decides it itself |

## Proactive and context

| Feature | What it does |
| --- | --- |
| Greetings and Quiet for a while | Greetings at 09:00, 12:00, 18:00, and 23:00, and reactions after 5, 10, or 30 quiet minutes |
| Rest and Focus | Holds her own turns during a Rest or a 25- or 50-minute Focus, with a break after a Focus. When a Focus starts and she can speak aloud, she asks whether to turn her voice off for it |
| Screen changes | App switches after 10 minutes, and every 45 minutes in one app; shows a still eye icon on the status label while on; off by default |
| First activity of the day | A cue on your first activity of the day; part of Greetings, and off when they are off |
| Guardrails | Per-source debounce, hourly caps, a 2-turn chain cap, and a 10-minute proactive gap |
| Active hours | Per-character time spans that make her speak up first more or less often, or not at all |
| Loopback ingress | A local listener for hooks, signals, and avatar RPC; off by default |
| Signals ingress | `POST /signals` for batches of external signals ([envelope](../reference/signals-ingress.md)). News that can wait reaches her at a lull, or after 30 minutes |
| Daily briefing | Speaks dated briefings on first activity or on request, with Greetings on; ask her for a morning briefing in one sentence to set one up ([skill](https://github.com/yw0nam/YUI/blob/main/skills/yui-daily-briefing/SKILL.md)) |
| Meeting reminders | A reminder five minutes before a meeting on your calendar, set up by asking her in one sentence; a meeting added, moved or cancelled less than an hour ahead can be missed or announced at its old time ([skill](https://github.com/yw0nam/YUI/blob/main/skills/yui-routine/SKILL.md)) |
| Noticing | Off by default, under **Remembers what I'm doing**. She speaks first when your work matches one of her reasons, such as a recurring error. A Google or Alibaba Cloud model on your own key picks it from app names and titles, plus recent chat if you allow it. The record stays on this device, encrypted, for 14 days ([reference](../reference/noticing.md)) |
| Workflows | Saved endpoints fired from a button under **Workflows** in **Advanced** on **Talk first**; the first run is a connection test |

## Extensibility

| Feature | What it does |
| --- | --- |
| Plugins | MCP servers and skills from [official and community plugins](https://github.com/yw0nam/YUI/tree/main/plugins) |
| Plugin catalog | Installs catalog plugins and starts their servers once you approve them ([Plugins](plugins.md)) |
| Terminal | Shells on this device, opened from the Terminal tab or by her backend |
| Integrations | Wiring for one backend agent under `integrations/`, such as OpenClaw and Hermes |

On a terminal, her first read or write needs you to press **Allow**. That approval lasts until you press **Take back**.

## Platform

| Feature | What it does |
| --- | --- |
| Languages | English, Japanese, and Korean UI, with the OS language first |
| Appearance | **Day** and **Night** themes, following the OS by default |
| Text size | Bubbles, chips, Threads, and settings scale; the terminal keeps its own size |
| Configuration | Settings validated at load, with hot-reload in development |
| Logs | One file per day, with frontend and Rust lines together ([convention](../reference/logging.md)) |
| Platforms | macOS Apple Silicon and Windows x64; Intel Mac and Linux are not officially supported |

For each release, see [What's new](whats-new.md).
