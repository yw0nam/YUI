# Noticing and speaking reasons

Two Disclosure rows in one group of Settings › Talk first. Remembers what I'm doing holds the setup until it is first turned on, then the switch, the AI and its key, excluded apps, timing, the two deletes, the recent chat and window-picture switches and a Caution row on what is sent; it applies to every character. Why {name} speaks up holds the edited character's reasons, each a name and a switch that opens in place.

The group stands after When she speaks up and has no heading, so it keeps a heading's distance itself. The code is in `src/features/quick-controls/ui/proactive/noticing/` and `.../reasons/`, with `noticing-rows.tsx` composing both. At rest a row is its name and its value: Off, On, Paused or Needs attention for the first, the number of reasons that are on for the second. Needs attention takes the Disclosure row's danger tone.

## Remembers what I'm doing

**Before it is first turned on,** the row holds the setup and one button, with no switch:

- **AI that decides when to speak:** the shared Select, one item per provider with its company and model name, and one line on what the picked one costs. Names, models and key pages live in `src/settings/noticing/decision-providers.ts`.
- **The address,** for a company that needs one, saved on blur only when a key may be sent to it.
- **The key:** `PasteKeyRow` with the way to a key beside its label. Check saves the key and asks the company one made-up question. A working key shows a check in Ok, and Check turns soft.
- **Send recent chat too:** a switch, off at first, for the device.
- **Send a picture of the window you're using:** a switch directly under recent chat, off at first. When screen recording permission is off it stays as set with "Needs screen recording permission" under it; where capture is unsupported it is `aria-disabled`, shown off, with "Needs macOS 14 or newer.".
- **The Caution row,** then Start remembering at full width, disabled until the key is accepted.

**From then on,** also after it is turned off:

- **Remember open apps and windows:** the switch, with Pause or Resume as an inline link. While it is off or paused, one line says that what is stored is deleted after 14 days, with Delete now.
- **AI that decides when to speak:** a Disclosure row whose value is the company and its model, over the same fields.
- **Excluded apps:** a Disclosure row whose value names the apps, over the shared list (`excluded-apps/`), the same list as on Movement.
- **Timing:** a closed Disclosure row after Excluded apps whose value reads "Default" or "{n} changed", over five `NumberRow`s drawn from `NOTICING_TIMING_FIELDS` (picture interval, settle time, away time, break wait, and AI answer wait). While window pictures are off or unsupported, the picture interval row is disabled with its reason. An out-of-range or empty commit keeps the last value and shows the allowed range as the row's hint. **Reset to default** appears while any value differs, restores all five defaults, announces the reset, and moves focus to the first enabled field on a keyboard press only. Not shown in setup.
- **Delete memories:** Last hour and Everything. Each asks once more in a `ConfirmBox` (`sections/confirm-box/`) that starts on Cancel, and Escape answers Cancel. A double-click's second click is dropped. The result is the row's value.
- **Send recent chat too** and **Send a picture of the window you're using:** the two switches directly above the Caution row.
- **The Caution row.**

**The Caution row** names what is sent, and to which company, in its closed title. Inside, a list of terms (no weight above 600) states when it is sent, what is sent, what is not, what the company does with it, what stays on this computer, and what the agent gets. Picture lines are added while the picture switch is on, permitted and supported; pause never changes it. [Noticing](../../reference/noticing.md#what-is-sent) names the source of each line; a change to what is sent changes the statement in the same PR.

**What is wrong** is one line under the row it is about (`src/ui/controls/trouble-line/trouble-line.tsx`): an icon, the fact, its fix as a link, and a Toggletip with what still works. It stands on Danger faint with the `warn` icon when it holds until the user acts, and on the Hover fill with the `focus` icon when it passes by itself.

| State | Stands under | Fill | Fix |
| --- | --- | --- | --- |
| Key refused | The AI | Danger | Change key, or Create a new key during setup |
| Key not checked | The AI | Danger | Check the key |
| Limit used up | The AI | Hover | Change key, or Open Alibaba Cloud |
| No answer | The AI | Hover | Check again |
| Record did not open | The switch | Danger | None |
| Agent not connected | The switch | Danger | Connect, which opens Connection |
| Screen recording off (macOS) | The switch | Danger | Open screen settings (`perm.rest_titles` behind `?`) |
| Not everything deleted | Delete memories | Danger | Try again, which asks once more |

A key being edited shows no line until it is saved. No answer leaves the row's value at On. Check again shows Checking… in its line, then what it found: Key checked, or the trouble.

One line stands under the switch at a time: the record first, then the agent, then the titles. While the record is not open, no line says that she remembers.

Two live regions outside the rows read results out, one for a delete and one for a timing reset. They are always in the page and only visually hidden.

**Landing:** `focus=noticing` opens the row on its switch, or on the key while there is no switch to turn; `focus=noticing_key` opens it on the key; `focus=noticing_picture` opens it on the window-picture switch.

## Why {name} speaks up

- **A reason** is its name and its switch. The name opens what it says: when it applies, when it does not, what she does, and when she says it with its end. Edit and Delete stand under it.
- **Edit** swaps the text for the fields, saved as the user types, until Done. Timing is Right away, As usual or On a break, and Right away adds a line on what it is for.
- **A reason that rests** after the user turned it down has Back tomorrow as its value, with a sentence on why and Turn back on when open. A later day reads "Back on {day}", without the sentence.
- **Delete** asks in a `ConfirmBox`, then moves the focus to the next row.
- **Her own reason** has "Added by {name}" as its value, and Keep it beside its end.
- **A new reason** opens on its name and turns on once its name and situation are filled in. A reason with either one empty is off, and its switch is locked.
- **Limits:** the 30 rows, 80 characters of a name and 500 of a text are named only when reached.
- **At rest:** while remembering is off, paused or cannot ask, one line at the top says so, with the next step where there is one.

## The row it stands in for

While noticing takes over, On app switches and long stretches shows ""Remembers what I'm doing" handles this" as its value, with the switch off and locked. The stored state stays and comes back. Quiet for a while keeps its own switch.

**Motion:** the controls' own transitions and `.yui-check__fade` on result lines. Rows open at once.
