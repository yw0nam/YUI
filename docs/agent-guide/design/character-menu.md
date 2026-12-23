# Character menu
A right-click on the character opens the Character menu around her. The menu draws in its own window, the Character menu window, beside her, and the pet window never changes size for it. It renders with React, in its own root. Left click stays the tap gesture, and there is no long-press. Esc, a click outside the menu, a click in another app, or a closing action closes it. It never times out.

Two pill columns flank her, 88px from her centre, under one shared top. Talk, Rest, Step aside, Click-through, Listen and Settings sit on the right. Body, Voice, Pace and More sit on the left. Pills in a column share one width, and the gap between pills is 8px. Near a screen edge, the menu folds to one column on the open side.

A second plate under her name carries one line while the menu shows: the heart-count attitude icon and her attitude toward the user, in the name plate's material, its hairline edge and one Float shadow. The accessible name reads the reasons card's words, such as "Yui: warm to you".

A target not rated yet reads the five faint outlines and "Not rated yet". While Relations are off, the line is absent.

The plate and the line are one block whose bottom sits 8px above her head. The menu window reaches high enough that the block never clips above it.

The columns' top is set once when the menu opens, from the tallest list it can show, so swapping lists never moves the columns. It sits at her head, unless that would bring a column within 8px of the window bottom or the work-area bottom, whichever is higher. Then both columns shift up together.

When the shifted columns would start less than 8px below her window's top, the menu window also reaches above hers. The menu window is hidden when the menu closes. Body ›, Voice ›, Pace › and More › replace their column in place with their list and a "‹ Back" row. A second level never opens as a column outward.

Each pill is an icon and a label of one or two words. Pills follow an 8px grid: 36px tall, with a 24px icon for an item, an 18px glyph for an operation (‹ Back, the dots of More ›, the out arrow of More…, End now) and a 13px label at weight 600. The accessible name is the glossary term, so Rest is named "Do-not-disturb".

The top level holds Talk, Rest ›, Step aside, Click-through, Listen, Body ›, Voice ›, Pace ›, Settings and More ›. More holds Threads with its waiting count, Unified chat, Terminal, Reset chat, and then Turn off in a bound pet window or Quit in the main window. An item that cannot act in a window is hidden: Listen shows in the main window only, Turn off shows only in a bound pet window, and Quit shows only in the main window. The system tray's Quit YUI is unconditional. The Threads chip on the character opens Threads while something waits.

Rest › replaces the right column with its list, and a "‹ Back" row returns to the top level. While a Rest or Focus runs, the list opens with a status row, such as "Resting until 08:00" or "Focus · 18 min left", then End now. The running choice is not listed again.

The choices follow: For 1 hour, Until tonight, Until tomorrow morning, Until I turn it off, a divider, then Focus 25 min and Focus 50 min. Until tonight is not offered from 00:00 to 07:59. No row shows an end time: the Rest pill does, as "Rest · 08:00" or "Focus · 18 min", "Break · 3 min" in the break after a Focus, and "Quiet · 12:00" in a quiet span. A break and a quiet span keep the pill's off look, and a break shows over a quiet span.

In a break the Rest list holds the status row, such as "Break · 3 min left", End now, a divider and both Focus rows. End now ends the break.

A Focus row starts that Focus at once and closes the menu once her window is restored; the other Rest picks apply and return the list to the top level.

Body › lists her bodies, and Voice › lists the voices, at most five each with the current one always among them, so no list column exceeds seven rows. Each list marks the current choice with a check and ends with a "More…" that opens that settings page. Pace › sets the base pace, which GLOSSARY.md defines: Less, Normal or More. A pick applies at once. The menu then returns to the top level and stays open. Toggles inside More keep More open. Talk, Step aside, Click-through, Settings, a trailing "More…", Threads, Terminal, and a confirmed Turn off or Quit close the menu. Step aside is a one-way action whose close does not refocus her window; Resume lives in the tray and on the summon hotkey only. Click-through is a toggle backed by the window's per-label store: picking it updates the store and closes the menu.

Reset chat and Turn off morph in place into "Sure?" and "Cancel", with focus on Cancel, unless a resisted pick below bypasses them.

Quit asks the character first. It falls back to "Sure?" and "Cancel" (focus on Cancel) when etiquette, reduced motion, busy state, or clip failure blocks the take, or while she is perched, seated, peeking, or moving (walking, climbing, falling, dragging).

Zoomed views (0.5 to 3.0) play the standing take; if projection leaves her window, the take drops back to the menu.

While playful reactions are on and the gate allows it, a first pick on a resistible item (Turn off, Reset chat, Step aside and Rest) resists instead of running. The pill plays a one-shot 320 ms spring (`is-resisted`) on a pointer click, the character shows a brief sulky face, and the pick does not run. A second click on the same item within 320 ms is ignored. After that the next click runs as usual: a resisted Turn off or Reset chat runs at once with no "Sure?" step, and that bypass is disarmed once used. Keyboard activation skips the spring, keeps focus on the pill, and announces the resistance on a polite `role="status"` line outside the menu. Under reduced motion nothing resists, so the "Sure?" step stays.

When she takes Quit, the Quit row stays the same element and becomes a slot with a 1.5 px dashed Accent edge ("Put it back", the pill's own fill, no shadow, no glyph) keeping focus in place, while every other live pill dims to 50% opacity and becomes `inert`. A label-only Quit pill flies from the slot to her hands in 180 ms (`--yui-ease`) and fades out in 80 ms, while the polite `role="status"` line announces the hold. Once she hugs it, a transparent `Quit?` button (at least 44 by 36 px about her pill's centre, with the menu's focus ring and pointer-fine hover wash) sits after the columns and takes click-through hit testing; picking it closes the menu and quits. Picking the slot or pressing Esc returns the pill (80 ms fade in, 180 ms flight back) and restores focus to Quit; a drop restores the menu at once with no flight. While she reaches or holds Quit, Tab, Shift+Tab and arrows cycle between the slot and `Quit?`, Enter and Space activate natively, Esc puts it back, and every other key is swallowed.

Focus goes to the first pill when the menu opens, and focus stays inside the menu while it is open. Arrows, Tab and Shift+Tab move in reading order, and Home and End also work. Enter or Space picks. In a second level, ← or Esc goes back, and Esc at the top level closes the menu. Keys act at once, with no motion. The menu adds no global shortcut.

The plate is opaque, with a hairline edge and one Float shadow, and it has no glass. Accent marks ON states, focus and the edge of the Put it back slot. Both columns enter together from her chest, scaling up from 0.92 as they fade in over 200ms, with no stagger, and her name and the attitude line only fade in. A state change that moves her attitude morphs the hearts in place and swaps the word. A click outside it or in another app sends everything back toward her chest at once in 140ms, and the window restores after. A right-click on her during that exit takes it back. Esc and a closing pick close it at once.

A list swap by the mouse crossfades. The old column fades out in 140ms, moving 8px away, while the new one fades in over 200ms, moving 8px in: from the right for a list, from the left for Back or a pick that returns to the top level. Under reduced motion the menu only fades, at the same durations. In the transparent pet window, the pills and the held `Quit?` target take pointer input, but not those of an old column or of a menu in its exit, and the area around them passes clicks through.
