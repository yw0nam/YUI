---
description: "What each tab of the YUI settings window does: Talk first, Voice, Character, Movement, Connection and General."
---

# Settings

The settings window opens from **Settings…** in the tray menu or from **More**, then **Settings**, in her Character menu. It has six tabs beside her stage: **Talk first**, **Voice**, **Character**, **Movement**, **Connection** and **General**.

Each row shows its name and its value, and opens in place. Less common settings sit under **Advanced** at the end of a tab. The search box highlights the rows that match.

![Settings window, Connection tab](/shots/settings-connection.webp)

| Tab | What it holds |
| --- | --- |
| Talk first | When she speaks up: **Greetings**, **Quiet for a while**, **On app switches and long stretches**, and **Sit on Threads when they pile up**, with **How often she speaks up** and **Active hours** above them. **Remembers what I'm doing** and **Why {name} speaks up** hold [noticing](../reference/noticing.md). **Advanced** holds the counts and pauses, and **Signals from other programs** with **Workflows** |
| Voice | **Speak replies aloud**, **Voice**, **Fillers while thinking**, **Listen on the mic** and **Push to talk**. **Advanced** holds the speaking server with its tuning, the listening server, and the pronunciation list ([Voice in and out](voice.md)) |
| Character | **Name**, **Look**, **Personality** and **How she feels**. Then **Characters with you**: a switch per character, **Add or manage characters**, **Group chat** (**One chat for everyone**, **One voice at a time**) and **Mood and relations** (**Show mood**, **Build relations**). **Advanced** holds **{name}'s details** (the card, **Dominant hand**, **Viewpoint**, **Detach the bubble and input**), **Places by situation** and **Motion files** ([Cards](cards.md)) |
| Movement | **Follow cursor**, **Sit on windows** (where available), **Fall when let go**, **Hide while presenting** (Windows), **Playful reactions** and **Bubble**. **Push other apps' windows**, inside **Playful reactions**, is off until you turn it on; macOS then asks for Accessibility, and Windows skips apps run as administrator. **Advanced** holds **Expression and motion** and **Don't disturb** |
| Connection | The connect card, or the connected agent. **What you allow** holds the screen switches and **Files and commands**. **Plugins** lists installed plugins ([Plugins](plugins.md)). **Advanced** holds **Set it by hand** ([Connect a backend](connect-a-backend.md)) |
| General | **Theme**, **Text size**, **Language**, **What they call me**, **Start at login**, **Past conversations** (with the context meter and delegated tasks), **New conversation** and **Help**. **Advanced** holds **Developer Tools** |

## Start at login

**Start at login** on **General** starts YUI when you log in to your computer. On Windows it is called **Start at sign-in**. It is off until you turn it on.

YUI also asks once, in her speech bubble, whether to start at login. If you do not answer, she does not ask again.

The question comes after a line or a notice has left her bubble, and on a new install after the notice about the controls. It waits while her chat is in the message window or the unified window, during Rest, and while she has stepped aside or the screen is locked. In **Voice only** it can come later.

- The switch shows what the system reports, so a change you make in the system's own settings shows here too.
- When YUI is turned off in the system's settings, the row says so and links to them. On macOS, turn YUI on there. On Windows, the switch in YUI turns it on again.
- On macOS it needs macOS 13 or later.
- On Windows, an upgrade that uninstalls the old version first turns it off. Turn it on again after the upgrade.
- On Windows, turn it off before uninstalling YUI if you installed it from the `.msi` file. That uninstaller leaves the startup entry behind.

## Tips

- On **Connection**, the connect card shows when nothing is connected. An empty field in **Set it by hand** uses the bundled default.
- **Reset** clears a section's fields: **Reset the connection** on **Connection**, and **Reset TTS** and **Reset STT** on **Voice**. Reset the connection and Reset TTS also clear their keys. Reset STT keeps the shared STT key.
- **Detach the bubble and input** is in **Character**, under **{name}'s details**. It is hidden outside the desktop app. While the unified chat window shows, it is off and locked.
- The **Plugins** group under **Connection** appears only in the desktop app, where the MCP host runs.
- A language change redraws the settings window.
- With two or more characters, the strip above the tabs picks which one you edit. Up to 4 can be on the desktop, and the main window's character is always on.
- **Start fresh** on **General** opens a new conversation and keeps the earlier ones.

## Next

- [Connect a backend](connect-a-backend.md)
- [Cards](cards.md)
- [Plugins](plugins.md)
- [Features](features.md)
