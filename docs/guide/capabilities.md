---
description: "What you can do together with YUI, a VRM character who lives on your desktop."
---

# What she can do

## She lives on your screen

She stands over your other windows as a transparent character who breathes, blinks, and follows your cursor. She can sit on a window's top edge or peek out from behind it. She reacts to taps and to a held head pat.

## Talk to her

Type or speak to her, and attach images by pasting, dragging, or clicking the paperclip button. You can stop a reply, or cut her off by speaking.

She answers in a speech bubble or the message window. With two or more characters on the desktop, **Unified chat** gives you one window for all of them.

## How she feels about you

Each character keeps a Relation toward you and toward every other character. Her backend moves it with the `rate_relation` tool, and you can also set it by hand on **Character**, under **How she feels**. With **Build relations** off, her backend cannot change a Relation and is not told about it. The stored values are kept.

Her backend can also give her a lasting Mood with the `set_mood` tool. It fades by itself, shows under her name on the Settings stage, and colours her resting face. The **Show mood** switch, in the **Mood and relations** row on **Character**, turns it off.

## Her voice and expressions

She speaks her replies aloud in a voice you choose or import, and her mouth, face, and body follow her words. Her agent can rewrite the short lines she says while a reply is pending — and her timeout, connection-lost, Threads, and Ask lines — in her own words.

When a Focus starts and she can speak aloud, she asks in her speech bubble whether to turn her voice off for it: "Turn voice off during a Focus? Replies still show as text." **Turn voice off** writes her replies as text until the Focus ends. **Keep it on**, or no answer within 60 seconds, leaves her voice on.

## She speaks first

She can:

- greet you at set times
- check in after idle time
- welcome your first activity of the day
- stay silent

If you turn on **On app switches and long stretches**, she can also comment when you switch apps or stay in one app for a long time.

## Your coding agents

With **Signals from other programs** on and the yui-notify plugin installed on the machine where the agent runs, Claude Code and Codex conversations post view-only Threads you follow in the Threads window; you answer the agent at its own terminal. A Thread starts a turn for her only when Thread turns is on; it is off by default.

## On the web

With the official `browser` plugin installed and turned on, she can search and read web pages in [ego lite](https://github.com/yw0nam/YUI/blob/main/plugins/browser/README.md), the only browser this works with.

While it is on, a script runs with your account's access. It can read your files, run programs, and reach every site you are signed in to in ego lite's YUI profile.

## Everyday routines and local help

Her backend agent runs the routine; she is the face of it. Ask her to start a 25- or 50-minute **Focus**: if she agrees, she asks you to press Allow in her Ask window before the countdown starts. When it ends, the main character greets you and a short break starts. After the break she asks once about another.

A reminder you asked for reaches you at its time, in a **Focus** or a **Rest** too, and stays in her speech bubble until you press **Got it** or she says something else.

When you have sent her away or locked the screen, she tells you on your return. Other scheduled messages do not interrupt a Rest or a Focus.

Ask her for a morning briefing or a meeting reminder in one sentence. She checks what your agent can read, asks at most two questions, runs a trial, and asks whether to keep it. If a source is missing, she says what to connect.

An item that needs a decision, such as a schedule conflict, becomes a **Thread** you open from the chip.

Ask her to look at your screen, or to read a page you are signed in to in [ego lite](https://github.com/yw0nam/YUI/blob/main/plugins/browser/README.md). The skill tells her to ask you before she sends, submits, or pays anything; YUI itself does not approve single page actions. When a job needs a local app, she proposes a plugin for it and you decide.

The skills behind these routines are in the [skills folder](https://github.com/yw0nam/YUI/blob/main/skills/README.md).

## Delegated work

When her backend runs work in the background for you, a chip near her lists that work, and you can tap it to see the list.

When her backend needs an answer from you, her Ask window opens beside her with the question and its choices until you answer. A timed one shows the time left.

For a Settings or Plugin request, she points to the window as it opens if she is standing or strolling. She does not point while she sits on a window, peeks or climbs.

If you are dragging her, she waits until she comes to rest; on the floor she points from there, and the window opens beside her. She says a short line from her filler phrases.

She can also use a Terminal on this device. Her first read or write in each terminal needs you to press **Allow**. That access lasts until you press **Take back**.

## Conversation history

**Past conversations** under **General** keeps your past conversations and every Signal on your device, and you can start fresh at any time.

## Choose her mind

She uses whichever backend you connect, from a plain chat model to a full agent. The card you write, or the agent itself, decides who she is.

## Languages

The app speaks English, Japanese, and Korean.

For the full list of every feature, see [Features](features.md).
