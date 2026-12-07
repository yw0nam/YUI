# Permissions page
The Permissions page (`features/quick-controls/ui/perms/`) is the "Applies to every character" page for screen capture and local access. The screen capture switches sit in the first section; **Local files and commands** renders below them from `createLocalAccessSection` (`src/features/local-access/ui/permissions`).

The section opens with a 0.875rem title at weight 600. A quiet `Take back all` button sits at its right and shows only while two or more grants exist. The Text-mute note reads "Shared or allowed for this session only. Quitting YUI clears every row."

Each grant is one row in the page's borderless group: a label "{name} · {preset}" over a Text-mute sub-line "{path} · {scope}". An exec grant reads "Commands · {preset}" over "Non-interactive commands · Your OS permissions". Folder scopes are "Read (dropped)", "Read" and "Read & edit". The name and path wrap anywhere, and the path keeps the UI sans. The row's control is a `Take back` pill on the right in the `.yui-pill yui-pill--go` treatment, with `aria-label` "Take back {name}".

Taking one back moves focus to the next row's button, else the previous row's, else the title. `Take back all` returns focus to the title. The list follows the shell's `local-access-snapshot` at the highest revision, with the initial `local_access_list` read as its first value; a snapshot revision never goes backwards.

With no grant, the group shows the empty state: "No local files or commands allowed in this session." over "Drop a file onto her window to let her read it, or allow a folder when she asks." Both lines are Text mute. The rows and the empty state share the page's row padding and Hairline split, and the section follows the panel's text scale like every other settings section.
