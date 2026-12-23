# Noticing and speaking reasons

Two sections of Settings › Proactive. What she notices holds who helps her decide, a statement of what is sent and to whom, the key and the switch it unlocks, then the excluded apps and Delete the last hour; it applies to every character. Why she speaks up holds the edited character's reasons as rows that open in place, with her own marked.

They stand between How often she speaks up and What she reacts to: What she notices in `src/features/quick-controls/ui/proactive/noticing/`, Why she speaks up in `.../reasons/`. The page mixes both kinds, so each section title carries its scope at the right, in Text mute at the sub size (`.yui-sec__scope`): "Applies to every character" or "Applies to {name} only". Fields in both sections carry an inset Hairline at rest, as the key field does.

## What she notices

One group, top to bottom:

- **Who helps her decide:** the shared Select over the companies, and one line on what the picked one needs.
- **The statement:** when she decides, what is sent and to whom, what the company does with it, and what stays on the computer. It is Text at the sub size, above the key, and follows the picked company, the conversation switch and whether window titles can be read. The conversation's list item is set at 600 while its switch is on.
- **The address,** for a company that needs one, saved on blur only when a key may be sent to it.
- **The key:** `PasteKeyRow` with the way to a key beside its label. Check saves the key and asks the company one made-up question.
- **Remember open apps and windows:** locked until the key is accepted, with Pause or Resume as an inline link.
- **Send recent conversation too:** its own switch, off at first.

The Excluded apps group (`src/features/quick-controls/ui/excluded-apps/`) and Delete the last hour follow as groups of their own. Excluded apps is one list on this page and on Motion and desktop.

**The line under the key:**

- **Checking:** the checking line of `check-line.css`; the field, the address and the pill are locked.
- **Works:** a check in Ok.
- **Refused:** the error line in Danger with "Make a new key". A refused key and a key of another plan answer alike, so one text covers both.
- **Used up, or not reached:** a neutral notice on the hover fill with the warning glyph in Text dim, since it passes by itself. A daily quota names its hour in the user's time zone.
- **Not checked while she remembers:** one line in Text dim.

A failure while she remembers says that only speaking up first stops. An edited key shows no line until it is saved.

**No Screen Recording permission (macOS):** the same neutral notice under the remember row says what app names alone allow, with "Open screen settings". The switch stays usable. The page asks again when it opens and when the window takes focus.

**Delete the last hour:** an inline confirm that starts on Cancel. The row then says the hour is deleted, or that not everything was, in the error line.

## Why she speaks up

The reasons are rows in the cue row's look (`cue-list.css`): chevron, name, a preview of the timing and the situation, the switch and an × that always shows. One row is open at a time. An open row holds its name, when it applies and when it does not, each saved as the user types, then two segments: when she says it, and how readily.

- **New reason:** opens with the focus on its name and turns on once its name and situation are filled in. A reason with either one empty is off, and its switch is locked.
- **Her mark:** a reason she wrote or changed carries "Written by her" in Amber ink with its end ("until Sunday", "only once"). The open row says when it goes away, with "Keep it".
- **Limits:** the 30 rows, 80 characters of a name and 500 of a text are named only when reached.
- **At rest:** while remembering is off, paused or without a checked key, the line under the title says so and links to the next step.

Quiet for a while is a switch in a group of its own under the list. Deleting a reason uses the panel's `.yui-confirm`, starts on Cancel, and moves the focus to the next row.

**Motion:** the controls' own transitions and `.yui-check__fade` on result lines. Rows open at once.
