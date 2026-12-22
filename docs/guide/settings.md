# Settings

The settings window opens from **Settings…** in the tray menu or from **Settings** in her Character menu. The preset header picks the character it edits, and the rail splits into two groups: that character's pages and every character's. The search box highlights the rows that match and dims a page with no match.

![Settings window, Connection page, Chat section with a provider and a model filled in](/shots/settings-connection.png)

| Page | What it is for |
| --- | --- |
| Connection | Her brain: the chat server for this character, with Reasoning effort, or the agent she runs on ([Connect a backend](connect-a-backend.md)) |
| Voice | How she speaks: the voice server, her voices, and her message window ([Voice in and out](voice.md)) |
| Persona | Her card ([Cards](cards.md)) |
| Body | The model that renders her, her relations, and the camera |
| History | The conversation, session by session, on this device, with the context meter and delegated tasks; a reset keeps the earlier turns |
| Together | Several characters at once, up to 4, with main always on; Relations off hides the sliders and keeps the stored values; Mood off hides her Mood and keeps the stored one |
| Listening and bubble | Her ears and speech bubble: the speech recognition server and key, voice input, the Push to talk shortcut, Bubble display (Recede, Keep until dismissed, Voice only), and the pronunciation list (case-sensitive, longest word wins) |
| Permissions | What she may see of your screen; both switches are off by default, and screen watch sends no pixels without Attach screenshot |
| Plugins | MCP servers and skills for every character's backend; install from the catalog, then Allow each one before it runs ([Plugins](plugins.md)) |
| Proactive | When she speaks first, and the workflows she fires on demand ([Features](features.md#proactive-and-context)) |
| Motion and desktop | How she enters on launch, moves, climbs, falls, and spends power; a motion you turn off drops out of her vocabulary |
| General | Language, Appearance, Text size, Your name, [Start at login](#start-at-login), Developer Tools with the context inspector and the motion preview, and Help with its guides and First conversation Replay, for this device |

## Start at login

**Start at login** on **General** starts YUI when you log in to your computer. On Windows it is called **Start at sign-in**. It is off until you turn it on.

YUI also asks once, in her speech bubble, whether to start at login. If you do not answer, she does not ask again.

The question comes after a line or a notice has left her bubble, and on a new install after the notice about the controls. It waits while her chat is in the message window or the unified window, during Rest, and while she is stepped aside or the screen is locked. In **Voice only** it can come later.

- The switch shows what the system reports, so a change you make in the system's own settings shows here too.
- When YUI is turned off in the system's settings, the row says so and links to them. On macOS, turn YUI on there. On Windows, the switch in YUI turns it on again.
- On macOS it needs macOS 13 or later.
- On Windows, an upgrade that uninstalls the old version first turns it off. Turn it on again after the upgrade.
- On Windows, turn it off before you uninstall a YUI that was installed from the `.msi` file. That uninstaller leaves the startup entry behind.

## Tips

- On **Connection**, the agent choice opens when nothing is connected. An empty field in **Set it by hand** uses the bundled default.
- **Reset** clears a section's fields: Reset Chat on **Connection**, Reset TTS on **Voice**, and Reset STT on **Listening and bubble**. Reset Chat and Reset TTS also clear their keys. Reset STT keeps the shared STT key.
- The **Voice** page's message window is off outside the desktop app and while unified chat shows.
- **Plugins** appears only in the desktop app, where the plugin host runs.
- The note line under the preset header says where a change shows: in main, in that character's own window, or when it opens.
- A language change reloads the panel.

## Next

- [Connect a backend](connect-a-backend.md)
- [Cards](cards.md)
- [Plugins](plugins.md)
- [Features](features.md)
