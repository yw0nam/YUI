# Local access request card
The card in the Ask window (`features/ask/ui/local-access-request/local-access-request-card.css`) on which the user answers a character's folder access request (`folder_read`, `folder_write`) or `yui_exec` command request (`exec`). The window's letter card is its chrome, and it takes the fact box, the risk line and the answers of [`ask-window.md`](ask-window.md). It shares the Settings request card's note field, and adds no selected state or checkbox.

## Folder access (`folder_read` and `folder_write`)

Its head title is "{name} wants to read files" for `folder_read` and "{name} wants to edit files" for `folder_write`, the name through `oneLine`, so a hostile preset name stays on one line. The section's `aria-label` is "Folder access request waiting for your answer".

The fact box holds the folder path at weight 600, wrapped anywhere. A target path under the folder shows only its relative suffix under it at the sub size in Text dim (else the full path; omitted when equal). The scope is the risk line: "Read files in this folder and its subfolders for this session" for `folder_read` and "Read and edit files in this folder and its subfolders for this session" for `folder_write`. An optional `why` follows in Text dim, quoted in curly quotes, then the note field.

The answers are Deny (soft) and Allow (outline). Under them stand `Add a note` and "Take back any time in Settings › Permissions." in Text dim.

"Add a note" opens the shared field, capped at 200 code points and four lines. Enter sends Deny, Shift+Enter breaks the line, and Enter during IME composition sends nothing. The hint names Deny. A typed note rides whichever button sends.

## Command request (`exec`)

Its head title is "{name} wants to run a command" through `oneLine`, and the Ask window places initial keyboard focus on that active head title (`tabIndex={-1}`, never on an approve button) when an `exec` frame becomes current. The section's `aria-label` is "Command request waiting for your answer".

The folder the command starts in, "in {folder}", stands on its own line at weight 600 behind the `folder` icon. The command follows in the fact box, in `--yui-font-mono` at the sub size with `white-space: pre-wrap`; it wraps at spaces first and breaks only inside an overlong token. Then come the risk line ("This command runs with your account's permissions. It can change or delete files outside this folder and use the network."), the optional `why`, and the note field.

"Add a note" opens the same note field, with its hint always visible while open: "Sent only with Deny. Enter sends Deny, Shift+Enter starts a new line". The note travels only with Deny (`denied` or `denied: <note>`), never with Run once or session allow.

The answers keep the least privilege first:

1. `Deny` (soft, sends `"deny"` with the optional note) and `Run once` (outline, sends `"once"` with no note).
2. `Allow this command here for this session` (a text button, sends `"allow"` with no note), described by the Text-dim line under it: "Runs again without asking, only this exact command in this folder, until you quit YUI."
3. `Add a note` at the left, and `Allow every command until I quit…` at the right with a Danger-soft underline. The second never appears on folder cards.

Each answer runs once behind the busy guard.

`Allow every command until I quit…` swaps the card in place (140 ms opacity fade via `yui-check-fade`, instant under reduced motion) to an `alertdialog` warning step. The head takes the `warn` icon and the title "Allow all commands for {name}?", which also names the dialog, and keeps the live countdown and Later. The window holds which cards show their warning, since its head and the card both draw it.

The warning shows the account-permissions risk line and the scope paragraph (file tools still ask; turn off from the status label or Settings › Permissions). "Also runs now" lists this character's other waiting `exec` frames in the Ask window, each folder line above its command, and is absent when there is none. The answers are a soft `Cancel` (initial focus) and a danger `Allow until I quit YUI`. Cancel and Escape return to the command card with focus back on the link that opened the warning, without calling Later; while the `allow_all` confirm is in flight both buttons disable (re-enabling on rejection) and Escape does nothing.

## Lifecycle and frame

For both kinds, the card counts down Rust's 60 s deadline and queues behind the cards already open. Deny answers `denied` (or `denied: <note>` with a note), expiry answers `denied: no answer in 60 s`, and a stopped turn answers `error: turn stopped`. When Rust expires the request, the card fades in (`yui-check-fade`, `--yui-dur-fast`, `--yui-ease`) as one line in Text dim with no buttons and leaves after 2,200 ms: "Time ran out, so access was not granted" for folder requests, "Time ran out, so it was not run" for `exec` requests, and "Time ran out. Allow all commands was not turned on, and nothing ran. Ask her again if you still want to run it." when an `exec` request expires while the allow-all warning step is open. The frame is `LocalAccessRequestFrame` (`src/contract/local-access.ts`): `request_id`, `name`, `kind` (`folder_read`, `folder_write`, or `exec`), `folder_path`, `target_path`, optional `command`, optional `why` and `expires_at`, and the optional `phase` while it shows the expiry.