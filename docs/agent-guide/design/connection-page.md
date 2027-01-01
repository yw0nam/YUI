# Connection group
The Connection tab opens on its state. Not connected, it shows the connect card: three picture cards, OpenClaw, Hermes Agent and No agent yet, none picked at first, and only the picked one's path opens under them. Connected, one row names the connection with its state and Change, over a release row while the backend names another release than the app's. The chat fields are in Advanced.

What the user allows and the plugins join under the connect card once a chat server is set, or while a screen is sent or a plugin is installed.

**What you allow** (`perms/`) holds the two screen switches. While "Send my screen with every message" is on, **Screen to send** lists "Window you're using" (`aria-disabled` with its macOS 14 line when unsupported) and each display, in Danger when permission is off. Either switch on also shows the permission `TroubleLine` when denied and **Excluded apps**.

**The connect card** (`connection/setup/connect-card.tsx`) is a group titled "Who do you want to connect with?", with the reason to pick an agent behind the "?" beside it. Three cards of the shared `Segment` (`setup.css`) carry a 34px icon over a name: OpenClaw, Hermes Agent, No agent yet. Each card sits on the panel fill at the row radius; the picked one takes a 2px Accent edge on Accent faint. None is picked at first. A name wraps inside its card. A pick opens its path in the same group: rows rise 6px over `--yui-dur` as they fade in, result and error lines fade over `--yui-dur-fast`, and under reduced motion every one of them fades alone.

**An agent's path** (`connection/agent/agent.css`) is two rows. "1. Let {name} set up its side" holds a small soft `Button`, Copy prompt, and a Read the steps link; the button keeps its width and reads Copied in Ok, and only then a sub-line says to paste the prompt to the agent. A clipboard that refuses shows the prompt as selectable text across the row. While another server is set, a note on Accent faint says that connecting replaces it. "2. Paste the key" holds where to run the command, the command in the mono stack with its Copy link, the masked field with its reveal toggle, and a primary small `Button`, Connect. A waiting line with a pulsing dot follows; after a minute the dot stops and the line adds Try again and Copy for your agent. A refused key shows a Danger line with the next step, and the field takes focus.

**No agent yet** (`connection/quick-start/`) is a form: Server address, Key (optional), Connect, and the two official install guides at the end of Connect's line. Connect reads the server's model list first and writes the address, the key and a model only once the server has answered. One line over Connect says how it went, and focus goes to what fixes it:

| Outcome | Focus |
| --- | --- |
| No address, or one that does not start with http:// or https:// | The address |
| Waiting | Fields and Connect are disabled |
| The key is refused | The key |
| No answer, or an error; the line names the host and what to check | Connect |
| No model list | A Model name field that joins the form |

The model is the stored one while the address stays or the server lists it, else the first one listed. A field-specific outcome marks that input invalid, ties it to the alert line with `aria-describedby`, and clears when that field is edited.

**The connection in use** (`connection/connected/`) is one row under "Connected agent" or "Connected server": a 34px icon, the agent's name or "Your server", its state under it, and a small soft `Button`, Change. The state is the status line's dot and words: "Connected · host", with the model's name on Chat Completions, Connecting…, Reconnecting in a number of seconds, or the failure; Reconnect or Connect now follows the words. Change shows the connect card above the row with the present choice picked and reads Keep this one, which closes the card again. Right after a connect, a done line ("Connected. You can start talking now.") stands over the row, and a "What's next?" row holds Give her a voice and a primary Talk to her, which shows her window with the input open. Both leave when the tab is entered again.

While the WebSocket is ready and its backend names a release other than the app's, "The versions differ" joins as a disclosure row. It opens on both releases, the next step, and for an agent preset the Copy prompt `Button`. A ready that names the app's release replaces it with the done line "Hermes Agent's YUI plugin is now 0.8.2.".

**Advanced** holds "Set up manually" (`connection/chat/chat-fields.tsx`): connection type, provider, address, model, thinking depth, context length, key and Reset the connection. On WebSocket the model and the thinking depth are one row that reads "The agent decides". A sub-line stands under the model only when the server does not list its name, lists none, or a name is still to be picked.

The **Voice** row, under "{name}'s voice" on the Voice tab, works before a chat server is connected. While no voice server is set, it opens on a Caution row and the voice step: Make a Fish Audio key with its key page link, then Paste the key with a primary small Turn on voice, with the checking, refused and failed lines spanning the row. A confirmed key sets the server and turns voice on, and one voice-is-on sentence shows, with, while no chat server is set, a note that she will speak once her brain is connected and a Connection link. Advanced holds the **Speech synthesis** group, whose Voice server row (`voice/server/voice-server-section.css`) reads the provider and "connected", or "No server", and opens on provider, URL, model, key, Reset TTS and the server line (the refused line carries Change key). The **Speech recognition** group's Speech recognition server row holds the STT fields and the STT key, one setting for every character.
