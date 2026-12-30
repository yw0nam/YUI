---
description: "YUI draws a VRM character on your screen, gives her a voice and moves her. The model or agent you connect writes what she says."
---

# How YUI works

YUI draws the character on your screen, gives her a voice, and moves her. The model or agent you connect writes what she says.

```mermaid
flowchart TB
  you(["You"])
  producers["Producers: hooks and scripts"]
  yui["YUI, the body"]
  voice["STT and TTS servers"]
  brain["Backend agent, the brain"]
  plugins["Plugins on your computer"]

  you <-->|"talk and tap / face and voice"| yui
  producers -->|"POST /signals, PUT /threads"| yui
  yui <-->|"speech / voice"| voice
  yui <-->|"what happened / words and tool calls"| brain
  yui -->|"runs"| plugins
  brain -.->|"yui_run"| yui
```

YUI sends the brain what happened — over the WebSocket, or as a Chat Completions request — and turns the answer into a face, a voice and gestures.

## One turn

```mermaid
sequenceDiagram
  actor You
  participant YUI
  participant Brain as Backend agent (brain)
  participant TTS
  You->>YUI: Send a message
  YUI->>Brain: Message with the client context
  Brain-->>YUI: Text and an optional generate_express cue (emotion, motion, voice direction)
  YUI->>TTS: Text and voice direction when supported
  TTS-->>YUI: Voice
  YUI-->>You: She speaks, and her face and body follow the cue
```

## What decides what

YUI notices events and picks who gets a turn.

The brain decides whether to speak and what to say. YUI renders whatever arrives.

With **Remembers what I'm doing** on, YUI also asks a small decision model, on your own Google or Alibaba Cloud key, whether a moment is worth a turn. It writes no words. It is off by default ([Noticing](../reference/noticing.md)).

## Go deeper

- [Client Context](../reference/client-context.md): the per-turn block YUI sends.
- [Client Tools](../reference/client-tools.md): the tools the brain calls.
- [WebSocket transport](../reference/websocket-transport.md): the contract for a backend that speaks first.
