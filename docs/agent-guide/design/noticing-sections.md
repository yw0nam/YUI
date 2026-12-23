# Noticing and speaking reasons

Two Disclosure rows in one group of Settings › Talk first. Remembers and speaks first holds the setup until it is first turned on, then the switch, the AI and its key, the excluded apps, the two deletes and a Caution row on what is sent; it applies to every character. Why {name} speaks up holds the edited character's reasons, each a name and a switch that opens in place.

The group stands after When she speaks up and has no heading, so it keeps a heading's distance itself. The code is in `src/features/quick-controls/ui/proactive/noticing/` and `.../reasons/`, with `noticing-rows.tsx` composing both. At rest a row is its name and its value: Off, On, Paused or Needs a look for the first, the number of reasons that are on for the second. Needs a look takes the Disclosure row's danger tone.

## Remembers and speaks first

**Before it is first turned on,** the row holds the setup and one button, with no switch:

- **The AI that picks the moment:** a Segment over the companies and one line on what the picked one costs.
- **The address,** for a company that needs one, saved on blur only when a key may be sent to it.
- **The key:** `PasteKeyRow` with the way to a key beside its label. Check saves the key and asks the company one made-up question. A working key shows a check in Ok, and Check turns soft.
- **The Caution row,** then Start remembering at full width, disabled until the key is accepted.

**From then on,** also after it is turned off:

- **Remember open apps and windows:** the switch, with Pause or Resume as an inline link. While it is off or paused, one line says that what she remembers is deleted after 14 days, with Delete it now.
- **The AI that picks the moment:** a Disclosure row whose value is the company, over the same fields.
- **Excluded apps:** a Disclosure row whose value names the apps, over the shared list (`excluded-apps/`), the same list as on Movement.
- **Delete memories:** Last hour and Everything. Each asks once more in a `ConfirmBox` (`sections/confirm-box/`) that starts on Cancel, and Escape answers Cancel. A double-click's second click is dropped. The result is the row's value.
- **The Caution row.**

**The Caution row** carries the fact in its closed title, with the company's name. Inside, a list of terms states when she asks, what is sent, what is not, what the company does with it, what stays on this computer, and what the agent gets. It follows the company, the quiet switch and whether window titles can be read. [Noticing](../../reference/noticing.md#what-is-sent) names the source of each line; a change to what is sent changes the statement in the same PR.

**What is wrong** is one line under the row it is about (`trouble-line.tsx`): an icon, the fact, its fix as a link, and a Toggletip with what still works. It stands on Danger faint with the `warn` icon when it holds until the user acts, and on the Hover fill with the `focus` icon when it passes by itself.

| State | Stands under | Fill | Fix |
| --- | --- | --- | --- |
| Key refused | The AI | Danger | Change key, or Make a new key during setup |
| Key not checked | The AI | Danger | Check the key |
| Limit used up | The AI | Hover | Use another key, or Open Alibaba Cloud |
| No answer | The AI | Hover | Check again |
| Agent not connected | The switch | Danger | Connect, which opens Connection |
| Window titles blocked (macOS) | The switch | Danger | Open screen settings |
| Not everything deleted | Delete memories | Danger | Try again, which asks once more |

A key being edited shows no line until it is saved. No answer leaves the row's value at On.

One live region outside the rows reads the result of a delete out. It is always in the page and only visually hidden.

**Landing:** `focus=noticing` opens the row on its switch, or on the key while there is no switch to turn; `focus=noticing_key` opens it on the key.

## Why {name} speaks up

- **A reason** is its name and its switch. The name opens what it says: when it applies, when it does not, and when she says it with its end. Edit and Delete stand under it.
- **Edit** swaps the text for the fields, saved as the user types, until Done.
- **Delete** asks in a `ConfirmBox`, then moves the focus to the next row.
- **Her own reason** has "{name} added this" as its value, and Keep it beside its end.
- **A new reason** opens on its name and turns on once its name and situation are filled in. A reason with either one empty is off, and its switch is locked.
- **Limits:** the 30 rows, 80 characters of a name and 500 of a text are named only when reached.
- **At rest:** while remembering is off, paused or cannot ask, one line at the top says so, with the next step where there is one.

## The rows it stands in for

While noticing takes over, Quiet for a while and On app switches and long stretches show "Remembering does this now" as their value, with the switch off and locked. The stored states stay and come back.

Check in when it has been quiet is a switch at the top of Quiet for a while, shown while remembering is on.

**Motion:** the controls' own transitions and `.yui-check__fade` on result lines. Rows open at once.
