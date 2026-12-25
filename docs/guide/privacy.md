# Privacy

YUI has no telemetry, analytics or crash reporting, and it does not update itself. It runs no server of its own: what you say goes to the services you connect.

A hosted service you connect, such as OpenAI, Groq or Fish Audio, handles what it receives under its own terms.

## What is sent

| Data | Goes to | When |
| --- | --- | --- |
| Your messages and images | The agent or server on **Connection** | Each time you send one |
| The time, the app in front with its window title, and state notes such as do not disturb | The same agent or server | With each turn |
| A picture of your screen | The same agent or server | Only when a screen switch is on |
| Your recorded speech | The speech recognition server on **Voice** | While **Listen on the mic** or push to talk is in use |
| The text of her replies | The voice server on **Voice** | When she speaks |
| App names, window and message titles | Google or Alibaba Cloud, on your own key | Only while **Remembers what I'm doing** is on |

An app on the **Excluded apps** list is never recorded or sent by **Remembers what I'm doing**.

## Your screen

Both switches are under **What you allow** and are off by default:

- **Let her look at my screen** lets her take a look when she needs one. Each time, a sign beside her says so.
- **Send my screen with every message** attaches a picture to every message you send.

On macOS, capture also needs the Screen Recording permission.

## Remembers what I'm doing

This feature is off by default. It decides when she should speak first, and it asks a model at Google or Alibaba Cloud with a key you enter.

Each question carries the time, the app names and titles of your recent windows, the titles of waiting messages, and her character card. Your name is in it when the card uses it. **Send recent chat too** adds the last 10 messages of the current chat.

Every character on your desktop asks on its own. **Pause** stops the recording and the questions. [Noticing](../reference/noticing.md) has the full list.

## What stays on your computer

- **Settings and API keys** are in the app's local storage, in plain text.
- **The window record** holds app names and window titles for 14 days. It is encrypted, and it exists only while **Remembers what I'm doing** is on. **Delete now** clears it ([Activity record](../reference/activity-record.md)).
- **Turn records** hold what YUI told the brain with each turn, for 14 days. They keep app names and leave window titles out.

## Other programs

The local address that coding agents and other programs send signals and Threads to is off by default. It listens only on 127.0.0.1 and has no password, so any program on your computer can use it while **Signals from other programs** is on.

YUI contacts GitHub to read the plugin catalog when you open it, and to download a plugin you install from it. A plugin runs as a local program with your account's access, so add only plugins you trust.
