---
description: "Every key, click and menu that moves your YUI character."
---

# Controls

Every key, click, and menu that moves her.

## Keyboard

| Keys | What happens |
| --- | --- |
| `CmdOrCtrl+Shift+Y` | Shows her and opens the text input from any app ([change it](../reference/configuration.md)) |
| `/` | Opens the text input while her window has focus |
| `Enter` | Sends the message |
| `Shift+Enter` | Starts a new line |
| `Esc` | Closes the text input; cancels a confirmation, goes Back, or closes the Character menu |

## Mouse on the character

| Action | What happens |
| --- | --- |
| Drag | Moves her anywhere on screen, across monitors |
| Drop on a window's top edge | She sits there |
| Drop behind a window's side edge | She peeks out |
| Click | She reacts, and the reaction differs when you tap her head, chest, or hips |
| Press and hold on the head | A head pat |
| Click the letter mark, the envelope beside her | Opens the Letters window |
| Wheel | Zooms in and out, except while she is on the settings stage |
| `Ctrl` + wheel | Resizes her, feet in place, except while she is on the settings stage |
| `Shift` + drag | Orbits the camera, except while she is on the settings stage |
| Right-click | Opens the Character menu around her: Talk, Things to do, Listen, Rest (Do not disturb), Step aside, and **More** (Body, Voice, Pace, Click-through, Settings, Threads, Letters, Unified chat, Terminal, Reset chat, then Quit on the main character or Turn off on another character) |

## Text input

![The message window after a pop-out, with one message and her reply](/shots/message-window.png)

| Action | What happens |
| --- | --- |
| The bubble | A dialogue box, with her name on its edge while another character is open; **Bubble** on **Movement** picks Recede, Keep until dismissed, or Voice only, and × closes it for that reply |
| Type | Sends a message; the send button turns into stop while she replies |
| Attach | Images by the paperclip button, paste, or drag-and-drop, up to 6 |
| **Backlog** | Opens the current session's earlier lines |
| Pop-out | Moves speech and typing to a draggable message window; the dock button returns them |
| Hover on a long reply | Pauses its auto-hide so you can read it |
| Reasoning | Folds open at the top of a reply in the message window |
| Ask window | A question from a WebSocket backend, with its choices, in her own window beside her until you answer; a timed one shows the time left, and **Later** hides it |
| Slash command | Type `/` and a command name, then send, to run a command the backend offers |
| Skill command | Type `/` and pick a skill: `/add-plugin` to add a capability, or `/<plugin>:<skill>` for a plugin's skill, then the rest of your message; she gets the skill with it. Works on every connection |

## Unified chat

![The unified chat window with two characters, a message to everyone and one reply](/shots/unified-chat.png)

| Action | What happens |
| --- | --- |
| Turn on | **One chat for everyone**, in the **Group chat** row on **Character**, gives one window, once two or more characters are open |
| Pick a speaker | A cast chip, the everyone chip, or a leading `@name` that you type |
| Speak | Your voice goes to the picked recipient |
| Move the window | Drag by the cast row's grip, its empty space, or the name plate |
| Stop | The stop button ends the reply in every window |

## Voice

| Action | What happens |
| --- | --- |
| Listen | Listen in her Character menu, main window only, or **Listen on the mic** on **Voice** |
| Push to talk | Hold your shortcut in any app, speak, and let go to send; set it in the **Push to talk** row on **Voice** ([how](voice.md#push-to-talk)) |
| Barge-in | On by default; speaking while she talks cuts her off |
| Pronunciation list | Changes only the text sent to the voice, never the bubble |

## Tray and chips

| Item | What it does |
| --- | --- |
| Tray menu | Step aside or Resume (the first item), Rest (a check that follows the Character menu's Rest), Click-through (a check), Settings…, Terminal, and Quit YUI |
| Waiting for you chip | Threads that wait for you; tap it to open the Threads window |
| Status label | The tool she is running; a moon while Do not disturb is on, and a muted speaker while her voice is off in a Focus |
| Signal chip | One per Signal group; tap it for details, the cross dismisses it, and **+N** unfolds the rest |
| Delegation chip | Lists background work; tap to open it, hold to fold it away |

## Step aside

| Action | What happens |
| --- | --- |
| Step aside | The Character menu's **Step aside**, or the tray's first item: she leaves the screen. Her windows, and any message, Character menu and Ask windows she has open, leave the screen and keep their places; she stops moving and talking, and her own turns wait |
| Resume | The tray's first item while she has stepped aside, or `CmdOrCtrl+Shift+Y`: she comes back where she was |

Step aside does not start or end a Rest, and it is not kept when YUI restarts. On Windows, **Hide while presenting** on **Movement** also steps her aside while a presentation runs; it ends when the presentation does, or on Resume. It is not shown on macOS.

When the screen locks she stops moving and talking until it unlocks, and her windows stay where they are.

## Click-through

| Action | What happens |
| --- | --- |
| Click-through | **Click-through** under the Character menu's **More**: her window ignores the mouse, so clicks reach the app behind her. It is kept across restarts |
| Tray check | **Click-through** in the tray turns it on or off for every character window at once |

While it is on, the status label reads "Click-through". The mouse cannot reach her, so press the summon hotkey to type: `CmdOrCtrl+Shift+Y` by default ([change it](../reference/configuration.md)). It shows and focuses her window. `/` works only while her window already has focus.

Next: [Settings](settings.md), [Cards](cards.md), [Plugins](plugins.md).
