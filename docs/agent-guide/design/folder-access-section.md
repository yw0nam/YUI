# Folder access section

The Folder access section of Settings › Permissions (`features/local-access/ui/permissions/local-access-section.css`), below Screen capture: the session's folder rows, each with Take back, and Take back all once two rows exist. It renders from `createLocalAccessSection` on the "Applies to every character" page (`features/quick-controls/ui/perms/`).

The section opens with the 0.875rem title "Folder access" at weight 600. A quiet "Take back all" button sits at its right and shows only while two or more rows exist. The Text-mute note reads "Allowed for this session only. Quitting YUI clears every row."

Each folder access is one row in the page's borderless group: "{name} · {preset}" over "{path} · Read", the label at the body size in weight 500 and the sub-line in Text mute at the sub size. The name and path wrap anywhere, and the path keeps the UI sans. The row's control is a `Take back` pill on the right in the `.yui-pill yui-pill--go` treatment, with `aria-label` "Take back {name}".

Taking one back moves focus to the next row's button, else the previous row's, else the title. "Take back all" returns focus to the title. When a Take back fails, the row stays and a Danger "Could not take back access." line shows above the group. The list follows the shell's `local-access-snapshot` at the highest revision, with the initial `local_access_snapshot` read as its first value; a snapshot revision never goes backwards.

With no row, the group shows the empty state: "No folders allowed in this session." over "Allow a folder when she asks to read files in it." Both lines are Text mute. The rows split by a Hairline, and the empty state pads the group by 0.75rem above and below and 0.875rem at the sides. The section follows the panel's text scale like every other settings section.