# Files and commands row

The Files and commands row of Settings › Connection (`features/local-access/ui/permissions/local-access-section.css`), under the two screen switches: a caution row whose title says what is allowed, over the session's All commands rows, folder access rows and Command allowance rows, each with Take back, and Take back all once two rows exist. It is a `CautionRow` and renders from `createLocalAccessSection` in the "What you allow" group (`features/quick-controls/ui/perms/`), which applies to every character.

The title reads "Files and commands · none allowed", "Files and commands · 2 allowed", or, while any character's All commands is on, "All commands run without asking".

All commands rows (`all_commands`) render first behind it: "All commands · {preset}" over "Any command in any folder, with your account's permissions · file tools still ask, but commands can reach any file", with the same small danger `Button`, `Take back`, calling `takeBack(row.id)` and `aria-label` "Take back All commands for {preset}". Taking back an All commands row leaves any already-running command running and makes the next `yui_exec` call ask again.

Folder access rows follow the All commands rows: "{name} · {preset}" over "{path} · <scope>" ("Read, subfolders included" for `read`, "Read (dropped)" for `read_dropped`, or "Read & edit, subfolders included" for `read_write`), the label at the body size in weight 500 and the sub-line in Text mute at the sub size. The name and path wrap anywhere, and the path keeps the UI sans.

Command allowance rows follow the folder rows. Each row sets the exact command alone in `.yui-local-access__command` (`--yui-font-mono` at the sub size, weight 500, `overflow-wrap: break-word` so commands wrap at spaces first, with `title` holding the full command) over "{preset} · this exact command in {folder}" in UI sans on the sub-line.

Each row's control is a small danger `Button`, `Take back`, on the right, with `aria-label` "Take back {name} for {preset}" (using "All commands" on All commands rows and the command on command rows) and calling the same `takeBack(id)`. Both take the disabled `Button` look: Text mute, with the Selected fill on `Take back` and no change in opacity.

Taking one back moves focus to the next row's button across the combined list, else the previous row's, else the row's title. "Take back all" returns focus to the title. When a Take back fails, the row stays and the shared `.yui-check__err.yui-check__fade` alert shows above the rows: "Could not take back access. All commands is still on for {preset}. Try again, or quit YUI to clear it." for an All commands row, and "Could not take back access. Try again." for folder or command rows. The list follows the shell's `local-access-snapshot` at the highest revision, with the initial `local_access_snapshot` read as its first value; a snapshot revision never goes backwards.

Under the rows a Text-dim line reads "Allowed for this session only. Quitting YUI clears them all.", with a link `Button`, "Take back all", at its end while two or more rows exist. When all three lists are empty, one line stands there: "Allow one when she asks, or drop a file onto her window."
