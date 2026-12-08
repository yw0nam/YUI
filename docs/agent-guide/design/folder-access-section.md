# Local files and commands section

The Local files and commands section of Settings › Permissions (`features/local-access/ui/permissions/local-access-section.css`), below Screen capture: the session's folder access rows and Command allowance rows, each with Take back, and Take back all once two rows exist. It renders from `createLocalAccessSection` on the "Applies to every character" page (`features/quick-controls/ui/perms/`).

The section opens with the 0.875rem title "Local files and commands" at weight 600. A quiet "Take back all" button sits at its right and shows only while two or more folder and command rows exist combined. The Text-mute note reads "Allowed for this session only. Quitting YUI clears them all."

Folder access rows render first in the page's borderless group: "{name} · {preset}" over "{path} · <scope>" ("Read, subfolders included" for `read`, "Read (dropped)" for `read_dropped`, or "Read & edit, subfolders included" for `read_write`), the label at the body size in weight 500 and the sub-line in Text mute at the sub size. The name and path wrap anywhere, and the path keeps the UI sans.

Command allowance rows follow the folder rows. Each row sets the exact command alone in `.yui-local-access__command` (`--yui-font-mono` at the sub size, weight 500, `overflow-wrap: break-word` so commands wrap at spaces first, with `title` holding the full command) over "{preset} · this exact command in {folder}" in UI sans on the sub-line.

Each row's control is a `Take back` pill on the right in the `.yui-pill yui-pill--go` treatment, with `aria-label` "Take back {name} for {preset}" (using the command as `{name}` on command rows) and calling the same `takeBack(id)`. Both `Take back` and `Take back all` dim to 0.5 opacity with default cursor and no hover fill while disabled.

Taking one back moves focus to the next row's button across the combined list, else the previous row's, else the title. "Take back all" returns focus to the title. When a Take back fails, the row stays and the shared `.yui-check__err.yui-check__fade` alert "Could not take back access. Try again." shows above the group, inset with the note. The list follows the shell's `local-access-snapshot` at the highest revision, with the initial `local_access_snapshot` read as its first value; a snapshot revision never goes backwards.

When both folder and command lists are empty, the group shows one Text-mute line at the sub size: "No folders or commands allowed yet. Allow one when she asks, or drop a file onto her window." The rows split by a Hairline, and the empty state pads the group by 0.625rem above and below and 0.875rem at the sides. The section follows the panel's text scale like every other settings section.