# Start at login row

The Start at login row in Settings › General (`src/features/start-at-login/ui/start-at-login-row.tsx`), above Developer Tools: a switch that shows what the system reports, with one line and a link when the system holds it off or refuses a change. It renders from `createStartAtLoginRow` (`src/features/start-at-login/settings-window.ts`), which every settings window injects in the desktop app; the browser build leaves it out.

The row uses `Row` and `Switch` from `src/ui/controls`: the label over a one-sentence description on the left, the switch on the right. Label, description and the names of the system's settings follow the system: "log in" and Login Items on macOS, "sign in" and Startup settings on Windows. YUI stores no on or off value. The row reads the system on mount and on every focus of the settings window.

**States:**
- **On, off:** the switch alone.
- **Turned off by the system:** switch off, and under the description a line in Text dim ("Turned off in System Settings.") with a `.yui-link-btn` that opens the system's own page.
- **Refused:** the switch returns to where it was, and the shared error line of `check-line.css` (warning glyph, `role="alert"`) says YUI could not be added or removed, with "Try the switch again." and the same link. The next read clears it.
- **Change pending:** the switch is disabled until the system answers.
- **Not supported (macOS before 13):** switch disabled, with "Needs macOS 13 or later." in Text dim.
- **Development build, or before the first read:** no row.

**The question:** `wireLoginQuestion` (`src/features/start-at-login/wire/wire-login-question.ts`) asks once per device as a speech-bubble notice, "Start YUI when you log in?" with **Yes** and **No thanks**. It asks 1000 ms after a line or a notice left her own bubble, when the bubble is still off the screen, she is free and not held (Rest, stepped aside, screen locked), the chat is on her own bubble and not in the message or unified window, and the system reports off. Yes shows one line that says where the setting lives; a refusal shows one line and **Open Settings**. Neither replaces a line of hers: the first is skipped, the refusal waits as the question does. When she is busy as the answer comes in and the question is still up, the question hides.

**Motion:** the switch's own transition and the error line's `.yui-check__fade`; the row adds none.
