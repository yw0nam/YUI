# Ask window
A frameless always-on-top window (`features/ask/ui/window/ask-window.css`) 12px beside her pet window on its roomier side, 458px wide (a 350px card column inside the cloud) and as tall as its page. Her face, a "1/2" pager with ‹ › and 나중에 ride the head over one card at a time, inside an opaque cloud outline on the Cloud puff fill.

It shows the cards waiting for the user's answer: her Asks, Settings requests, Plugin requests and Local access requests. Its top sits at hers, and it stays 12px inside the work area. The outline takes the Cloud line edge and the Cloud shadow, padded 30px, with no tail and no frost.

A Local access request is the fourth card. Its head title reads "{name} wants to read files", "{name} wants to edit files" or "{name} wants to run commands", from the character's name on her speech bubble's plate. The card shows a folder path, or a command and its `in <cwd>` line, then the 60 s session scope, an optional `why`, a note field and Deny / Allow.

The head holds her face (32px) and the card title, then the pager and 나중에 in Text dim at the sub size. Request titles use the name on her speech bubble's plate. The pager's ‹ › are 28px round buttons; it shows only while two or more cards wait, and the arrow keys page too. An arrow toward a card under 10 s from its deadline carries a Danger dot.

A press on the head drags the window, and the spot it is dragged to holds until the window closes; the next open places it beside her again.

Each card keeps its own draft, ticks and typed keys while the user pages. A single-question Ask puts its prompt in the head. A multi-question Ask (2–4 questions) puts its `title` in the head and renders a question bar (dots, `Question 1/N`, `‹ ›`) over each question, keeping per-question drafts across flips until one Send submits all answers together.

On a multi-question Ask the arrow keys step its questions; the pager buttons page cards. When the shown card leaves, the next one shows, else the one before. 나중에, Escape and the native close hide the window and answer nothing. The window enters at scale 0.94 and fades in over `--yui-dur`; under reduced motion it only fades.

The transparent webview is created as she starts to point at an Allow card. At 1.1 s the pet sends the cards through the ready handshake, and the entrance starts once the page reports its height. She starts her line when the window shows.

An Ask opens at once, and so does a request unless she stands or strolls. Her line follows the show. If the cards empty before the point, the early window closes. A failed create leaves the Ask chip available to retry.
