# Character menu
A right-click on the character opens the Character menu around her. The menu draws in its own window, the Character menu window, beside her, and the pet window never changes size for it. Round pills bow around her in two columns, each an icon and a label; a small value line under a label shows what is chosen or On, and no name the user gave widens a column. The notebook on the status label opens a menu of its own in the same window: one column that pauses remembering, toggles window pictures, deletes memories, leaves out the app in front, or opens Settings.

The menu renders with React, in its own root. Left click stays the tap gesture, and there is no long-press. Esc, a click outside the menu, a click in another app, or a closing action closes it. It never times out.

Two pill columns flank her, 88px from her centre, under one shared top. The top level holds six pills: Talk, Things to do and Listen on the right, and Rest, Step aside and More on the left. More fills both columns with the rest. The columns bow around her: the first and sixth pills lean 10px toward her, the second and fifth 2px, the third and fourth stand 4px out, and a later pill leans 18px in. The gap between pills is 8px.

Near a screen edge, where the columns do not both fit around her, both stand side by side on the open side with the same bow, 24px apart. The right column stands next to her and the left one beyond it, each as tall as mid-screen. On a screen too narrow for both beside her, they slide over her and stay whole on the screen.

A column keeps one width at every level: the right one holds its own pills at the top level and in More, and the left one takes the widest of the locale's own words in any column. A value line and a name the user gave never count, so no body or voice name widens or moves a column.

Her name plate carries a second line while the menu shows: the heart-count attitude icon and her attitude toward the user. A longer name ends in an ellipsis at 240px, with the whole name in `title`. Beside a column raised to its height, a wide plate ends clear of it and grows to the free side; between two raised columns it holds her name and the hearts alone. The accessible name reads the reasons card's words, such as "Yui: warm to you".

A target not rated yet reads the five faint outlines and "Not rated yet". While Relations are off, the line is absent.

The plate's bottom sits 8px above her head. The menu window reaches high enough that the plate never clips above it.

The columns' top is set once when the menu opens, from the tallest list it can show, so swapping lists never moves the columns. It sits at her head, unless that would bring a column within 8px of the work-area bottom. Then both columns shift up together.

The menu window reaches past hers wherever a pill, its bow or its shadow would clip: 36px beside a column, 24px above it and 40px below it. The menu window is hidden when the menu closes. More › replaces both columns in place. Rest ›, and More's Body ›, Voice › and Pace ›, replace the left column in place, and the right one stays. Every left column below the top level starts with a "‹ Back" row, which goes up one level: from Body, Voice and Pace to More, and from More and Rest to the top level. No level opens as a column outward.

Each pill is a 24px icon for an item, or an 18px glyph for an operation (‹ Back, the dots of More ›, the out arrow of More…, End now), and a label of one or two words at the body size and weight 600. The accessible name is the glossary term, so Rest is named "Do-not-disturb". A pill is 46px tall, or as tall as two lines of text at a larger text size, with or without a second line; Back is 38px. A pointer press shrinks a pill to 97%.

The value line is the one second line a pill may have, at the caption size in Text dim, and in Text on an ON pill. It shows what is chosen or what runs now:

- Body, Voice and Pace show the current body, voice ("None" without one) and base pace. A change made anywhere, such as in Settings, updates an open menu.
- Click-through, Listen and Unified chat show "On" while on.
- Rest shows its end or its time left.
- Threads shows its waiting count in the main window, such as "2 waiting".
- Letters shows its unread count, such as "1 new", and More shows "New letter", while any open letter is unread. Both carry a 7px Accent dot after the text, before a chevron; it is decorative, as the value says it in words.

A value longer than its pill ends in an ellipsis, with the whole value in `title`. A body or voice row in a list does the same with its name.

The top level holds what the user does with her: Talk, Things to do, Listen, Rest ›, Step aside and More ›. More holds Back, Body ›, Voice ›, Pace ›, Click-through and Settings on the left, and Threads, Letters, Unified chat, Terminal, a wider gap, Reset chat, and then Turn off in a bound pet window or Quit in the main window on the right. Neither level has a column of more than seven pills. While a turn runs, Things to do is dimmed: its text in Text mute and its icon at 40% opacity, with no hover wash or press; a pick on it does nothing, the arrow keys still reach it, and it comes back as the turn ends. An item that cannot act in a window is hidden: Things to do leaves while the unified chat window shows, Listen shows in the main window only, Turn off shows only in a bound pet window, and Quit shows only in the main window. The system tray's Quit YUI is unconditional. The Threads chip on the character opens Threads while something waits.

Rest › opens its list in the left column. While a Rest or Focus runs, the list opens with a status row, such as "Resting until 08:00" or "Focus · 18 min left", in a lower pill with no icon and no shadow, then End now. The running choice is not listed again.

The choices follow: For 1 hour, Until tonight, Until tomorrow morning, Until I turn it off, a wider gap, then Focus 25 min and Focus 50 min. Until tonight is not offered from 00:00 to 07:59. No row shows an end time: the Rest pill does, as "Rest" over "Until 08:00", "Focus" over "18 min left", "Break" over "3 min left" in the break after a Focus, and "Quiet" over "Until 12:00" in a quiet span. A Rest with no end shows "On". A break and a quiet span keep the pill's off look, and a break shows over a quiet span.

In a break the Rest list holds the status row, such as "Break · 3 min left", End now, a wider gap and both Focus rows. End now ends the break.

A Focus row starts that Focus at once and closes the menu once her window is restored; the other Rest picks apply and return the list to the top level.

Body › lists her bodies, and Voice › lists the voices, at most five each with the current one always among them, so no list column exceeds seven rows. Each list marks the current choice with a check and the ON look and ends with a "More…" that opens that settings page. Pace › sets the base pace, which GLOSSARY.md defines: Less, Normal or More. A pick applies at once. The menu then returns to More and stays open. Unified chat and Reset chat keep More open. Things to do closes the menu and opens the [list beside the input](things-to-do.md). Talk, Step aside, Click-through, Settings, a trailing "More…", Threads, Letters, Terminal, and a confirmed Turn off or Quit close the menu. Letters closes the menu and opens the Letters window. Step aside is a one-way action whose close does not refocus her window; Resume lives in the tray and on the summon hotkey only. Click-through is a toggle backed by the window's per-label store: picking it updates the store and closes the menu.

Reset chat and Turn off morph in place into one row of "Sure?", in the Danger-faint tint with a Danger-soft edge, and "Cancel", with focus on Cancel, unless a resisted pick below bypasses them.

Quit asks the character first. It falls back to "Sure?" and "Cancel" (focus on Cancel) when etiquette, reduced motion, busy state, or clip failure blocks the take, or while she is perched, seated, peeking, or moving (walking, climbing, falling, dragging).

Zoomed views (0.5 to 3.0) play the standing take; if projection leaves her window, the take drops back to the menu.

While playful reactions are on and the gate allows it, a first pick on a resistible item (Turn off, Reset chat, Step aside and Rest) resists instead of running. The pill plays a one-shot 320 ms spring (`is-resisted`) on a pointer click, the character shows a brief sulky face, and the pick does not run. A second click on the same item within 320 ms is ignored. After that the next click runs as usual: a resisted Turn off or Reset chat runs at once with no "Sure?" step, and that bypass is disarmed once used. Keyboard activation skips the spring, keeps focus on the pill, and announces the resistance on a polite `role="status"` line outside the menu. Under reduced motion nothing resists, so the "Sure?" step stays.

When she takes Quit, the Quit row stays the same element and becomes a slot with a 1.5 px dashed Accent edge ("Put it back", the pill's own fill, no shadow, no glyph) keeping focus in place, while every other live pill dims to 50% opacity and becomes `inert`. A label-only Quit pill, in the shape of the pill she holds, flies from the slot to her hands in 180 ms (`--yui-ease`) and fades out in 80 ms, while the polite `role="status"` line announces the hold. Once she hugs it, a transparent `Quit?` button (at least 44 by 36 px about her pill's centre, with the menu's focus ring and pointer-fine hover wash) sits after the columns and takes click-through hit testing; picking it closes the menu and quits. Picking the slot or pressing Esc returns the pill (80 ms fade in, 180 ms flight back) and restores focus to Quit; a drop restores the menu at once with no flight. While she reaches or holds Quit, Tab, Shift+Tab and arrows cycle between the slot and `Quit?`, Enter and Space activate natively, Esc puts it back, and every other key is swallowed.

Focus goes to the first pill when the menu opens, to the current choice or the first pill under Back when a list or More opens, and to the pill that opened it on the way back. Focus stays inside the menu while it is open. ↑ and ↓ move in a column, ← and → to the column on that side, and Home and End to the ends of a column. Tab and Shift+Tab run through the right column, then the left one. Enter or Space picks. Below the top level, Esc goes up one level, as ← does in the column with Back, and Esc at the top level closes the menu. Keys act at once, with no motion. The menu adds no global shortcut.

## The notebook's menu

A press on the notebook above her head ([`status-label.md`](status-label.md)) opens a second menu in the same window: one column beside her, on her right, or on her left where the right has no room. It has no name plate. The column's top is level with the notebook, and it grows from it. The width is 236px at 100% and scales with the text size, and labels wrap.

A small line over the pills tells the state: "Remembering apps and windows", "Remembering apps and windows · with window pictures", "Paused", or live notice that every-message screen sharing stays on when pictures or remembering are off. After a picture was read, a muted subline reads "Last picture: {app}, {ago}". While something is wrong, a pill with a Danger-soft edge takes the line's place: what is wrong, with its fix as an underlined Accent-ink line. A press closes the menu and runs the fix. After no answer in time that pill leads with the stopwatch.

| Pill | Icon | Does |
| --- | --- | --- |
| Pause, or Resume | `pause`, `play` | Pauses or resumes remembering in every window; the menu stays open |
| Window picture | `capture` | Until first enabled, "Off · Set up in Settings" closes the menu and opens Settings at the switch; after that, a `menuitemcheckbox` toggling pictures in place (`true` takes the rose fill; `"mixed"` is on globally but Paused, Not for {app}, or Needs permission). Absent where unsupported |
| Delete memories | `bin` | Turns into "Last hour" and "Everything" in its place |
| Exclude this app, or Remember this app again | `hide` | Leaves out the app that was in front before the menu opened, named in the value line; absent when none was seen |
| Settings | `gear` | Closes the menu and opens the page that holds the noticing settings |

Each delete choice turns into a card that asks once more: the question, "What was already sent can't be deleted.", Cancel first with the focus, and Delete in the Danger look. The pill is back at once with "Deleting…" as its value line, then "Deleted the last hour", "Deleted everything", or "Some of it couldn't be deleted" in Danger. The result goes when the menu closes; one that arrives after that shows at the next open.

A polite `role="status"` line reads each result out once: a delete's end, a pause, and an app left out or taken back. The second click of a double-click does nothing. ← and → move between the two choices or the two answers, ↑ and ↓ leave them, and Esc goes back one step.

## Look and motion

The plate is opaque, with a hairline edge and one Float shadow, and it has no glass. Accent marks ON states, as an Accent-faint tint with an Accent edge, focus and the edge of the Put it back slot. Both columns enter together from her chest, scaling up from 0.92 as they fade in over 200ms, with no stagger, and her name plate only fades in. A state change that moves her attitude morphs the hearts in place and swaps the word. A click outside it or in another app sends everything back toward her chest at once in 140ms, and the window restores after. A right-click on her during that exit takes it back. Esc and a closing pick close it at once.

A list swap by the mouse crossfades the columns that change, both at once for More. An old column fades out in 140ms, moving 8px away, while the new one fades in over 200ms, moving 8px in: from the right for a list, from the left for Back or a pick that goes up a level. Under reduced motion the menu only fades, at the same durations. In the transparent pet window, the pills and the held `Quit?` target take pointer input, but not those of an old column or of a menu in its exit, and the area around them passes clicks through.
