---
description: "What YUI sends, to whom, and what stays on your computer. YUI has no telemetry, analytics or crash reporting."
---

# Privacy

YUI has no telemetry, analytics or crash reporting. It does not update itself, and new versions come from the [Releases page](https://github.com/yw0nam/YUI/releases). It has no online service of its own: what you say goes to the services you connect.

A hosted service you connect, such as OpenAI, Groq or Fish Audio, handles what it receives under its own terms.

## What is sent to her brain

This goes to the agent or server on **Connection**.

| Data | When |
| --- | --- |
| Your messages, and the images, files and Threads you attach | When you send them |
| Her character card, your name and the recent chat | With each turn, on a server that speaks Chat Completions |
| The time, the app in front with its window title, the window she sits on, and state notes such as do not disturb | With each turn |
| The opening words of each open letter she wrote, when she wrote it, and whether you have read it | With each turn |
| The opening words of a letter you throw away | When you throw it away |
| The name of another app whose window she pushed aside | With each turn, for 30 minutes after the push |
| Signals from plugins and other programs | With a later turn, or at once when urgent. Other programs need **Signals from other programs** on |
| Files, command output, terminal text, Threads and YUI settings she reads | When she uses a tool |
| App names and window titles from the activity record | When she looks something up while **Remembers what I'm doing** is on. She does not ask first |
| The app and title of a similar window from an earlier day | When she speaks first because of one of her reasons |
| A picture of your screen | When a screen switch is on |
| A picture of the window you are using | When **Send a picture of the window you're using** is on and a settled window asks the decision model; her agent gets the larger copy only when a turn is sent to her right then, even if she stays silent, not for a reason that waits for a lull |

With more than one character, each one's agent also hears the latest lines you exchanged with the others.

## What is sent to other services

| Data | Goes to | When |
| --- | --- | --- |
| Your recorded speech | The speech recognition server on **Voice** | While **Listen on the mic** or push to talk is in use |
| The text of her replies | The voice server on **Voice** | When she speaks |
| A voice clip you import | The voice server on **Voice** | When you import it |
| App names, window and message titles | Google or Alibaba Cloud, on your own key | While **Remembers what I'm doing** is on and not paused |
| A picture of the window you are using | Google or Alibaba Cloud, on your own key | While **Remembers what I'm doing** is on and not paused, with **Send a picture of the window you're using** on; the smaller copy goes to the model, and the larger copy reaches her agent only when a turn is sent to her right then, even if she stays silent |

With a free Fish Audio key, sent text may be used to train Fish Audio.

An image in a reply loads from the site it links to.

## Your screen

**Let her look at my screen** and **Send my screen with every message** are under **What you allow** and are off by default:

- **Let her look at my screen** lets her take a look when she needs one. Each time she looks, a sign beside her shows it.
- **Send my screen with every message** attaches a picture to every turn: each message you send, and each time YUI prompts her to speak first.

**Send a picture of the window you're using** is under **Remembers what I'm doing** on **Talk first**, off by default. It adds a picture of the front window to a settled noticing question, and a larger copy to her agent's turn when the picked reason is sent at once.

On macOS, capture also needs the Screen Recording permission.

## Other apps' windows

**Push other apps' windows** is off until you turn it on. On macOS, turning it on asks for the Accessibility permission. YUI uses that permission only to find which of an app's windows it may move and to move that window sideways.

Through that permission YUI does not read other windows' text or titles.

To find a window to push, YUI reads a window list that includes titles, but the push never puts them in a turn or the log.

Turning the switch off stops the checks and the pushes; a window already sliding finishes its slide of under a second. A push made before that still names its app in the next turns, for up to 30 minutes. Putting an app under **Excluded apps** stops its windows from being pushed and keeps its name out of the turns.

## Remembers what I'm doing

This feature is off by default. It decides when she should speak first, and it asks a model at Google or Alibaba Cloud with a key you enter. With a free Google key, what is sent may be used to improve Google's products.

Each question carries:

- the time, whether you have been working for a long stretch without a break, and whether this window was open on many days
- the app names and titles of your recent windows, and of similar ones from earlier days
- the titles of waiting messages, where they came from and how often
- her character card, with your name when the card uses it, and her reasons to speak
- a picture of the window you are using on a settled question, while its switch is on and the model has not read it in the last 3 minutes by default

**Send recent chat too** adds the last 10 messages of the current chat. Each character on your desktop asks on her own and keeps her own wait (3 minutes by default). [Noticing](../reference/noticing.md) has the full list.

**Excluded apps** keeps an app out of the record, the questions and the notes about the app in front while **Remembers what I'm doing** is on; playful reactions skip those apps either way. An excluded app in front stops a screen picture, though one visible behind another window can still appear in a picture of a display.

## What stays on your computer

- **Settings, API keys and chat history** are in the app's local storage, in plain text. So are the signals she received and the letters she wrote you.
- **Keys you give a plugin** are in plain text in a file in the app's data folder.
- **Threads** are plain-text files kept for 14 days.
- **Turn records** hold what YUI told the brain with each turn, for 14 days. They keep app names and leave window titles out.
- **The activity record** holds app names, window titles and when you were away, for 14 days. It is encrypted, and it is written only while **Remembers what I'm doing** is on.
- **The window picture** lives in memory until its turn reads it or noticing drops or forgets it; it is not written to disk.

Turning **Remembers what I'm doing** off or pausing it keeps the stored records until their 14 days pass. **Delete memories** clears the last hour or everything, and **Delete now** appears while the feature is off or paused. What was already sent cannot be deleted ([Activity record](../reference/activity-record.md)).

## Other programs

Coding agents and other programs send signals and Threads to an address on your computer. It is off by default and opens at launch when **Signals from other programs** is on. Turning the switch off closes it at the next launch.

The address listens only on 127.0.0.1 and has no password, so any program on your computer can use it while it is open.

YUI contacts GitHub to read the plugin catalog, and to download a plugin you install from it. A plugin runs as a local program with your account's access, so add only plugins you trust.
