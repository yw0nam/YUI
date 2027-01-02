# Ask window
A frameless always-on-top window (`features/ask/ui/window/ask-window.css`) 12px beside her body box on its roomier side (her pet window frame when no footprint is available), 458px wide and as tall as its page. It shows one letter card at a time inside a 24px margin: a head in the tint of what the card asks for, the card's middle, and its answers.

It shows the cards waiting for the user's answer: her Asks, Settings requests, Plugin requests, folder access requests and command requests. Its top sits at hers, and it stays 12px inside the work area. Korean text uses `word-break: keep-all` via `:lang(ko)`, while Japanese and other locales keep default line breaking so kana and kanji wrap with kinsoku rules.

## Card

The card shares its plate, head box, tint mix, standing icon, meta line and pager with the Letters window through `src/ui/controls/card-window/card-window.css`. It is opaque: Cloud puff with a Hairline edge and group corners. Its shadow is the Cloud shadow, which ends inside the 24px margin; Float reaches past it and would be cut at the window's edge.

The head carries the kind of the card. Its icon and title name the kind, and the tint repeats it (`ask-kind.ts`).

| Card | Icon | Tint |
|---|---|---|
| Ask | `ask` | Icon butter, mixed into Cloud puff |
| Settings request | `gear` | Icon lilac, mixed into Cloud puff |
| Plugin request | `plugin` | Icon sky, mixed into Cloud puff |
| Folder access request | `folder` | Icon sky, mixed into Cloud puff |
| Command request | `term` | Danger faint |
| The allow-all warning | `warn` | Danger faint |

The mix is 36% in Dawn and 18% in Hearth, where Text, Text dim and Danger hold 4.5:1 on every tint. The icon is 60px and stands 12px over the card's top edge.

Beside the icon sit the title at the speech size (600) and 나중에, a quiet small `Button`. One line follows at the sub size: her 16px face, the time left, then the pager. A request's title names her, by the name on her speech bubble's plate. An Ask's title does not, so its line adds her name, which ends in an ellipsis when long. In its last 10 s the time left turns Danger and takes the `warn` icon.

The pager's ‹ › are quiet small icon-only `Button`s, 28px round. It shows only while two or more cards wait. An arrow toward a card under 10 s from its deadline carries a Danger dot.

A press on the head drags the window, and the spot it is dragged to holds until the window closes; the next open places it beside her again.

## Shared parts

Every card draws these from `features/ask/ui/card/ask-card.css`:

- **Fact box** (`.yui-ask-card__fact`): what the request is about, on Field with a Hairline edge and row corners.
- **Risk line** (`RiskLine`): what an allowed request can do, in the body size at 500 behind the `warn` icon.
- **Answers** (`.yui-ask-card__actions`): two columns of 40px buttons. Deny comes first and is the filled one (soft), and allowing is an outline. What lasts longer than this request is a text button in Text dim. No allow action takes the Accent fill.

The answers stay over the bottom of the page's scroll box, so a card taller than its window keeps its head and its answers in view while the middle scrolls. While more of the middle sits below, it fades out over 32px above the answers. The up and down arrow keys scroll it. A field the keyboard focuses scrolls clear of the answers. Another card, and the allow-all warning, starts at its top.

## Asks

A single-question Ask puts its prompt in the head. A multi-question Ask (2–4 questions) puts its `title` in the head and a question bar over each question: one 28px `Button` per question with its number. An answered question's number is filled and says so in its accessible name, and the shown one has an Accent ring. A screen reader hears "Question 2/N" as the shown question changes. Drafts stay per question until one Send submits all answers together.

A choice is a row with its number in a circle, on Group with a Hairline strong edge. The picked one takes an Accent edge on Accent faint. A danger choice takes Danger instead. Send is a primary `Button` across the card, or a danger one while a danger choice is picked. A failed send stands over it in the answers. Send reads the picked choice, which can scroll out of view above it.

The left and right arrow keys page the cards. On a multi-question Ask they step its questions, with the focus when it is on a number, and the pager buttons page the cards.

## Requests

A folder access or command request follows [`local-access-request-card.md`](local-access-request-card.md), and a Plugin request follows [`plugin-request-card.md`](plugin-request-card.md).

A Settings request lists its changes, then why, "Applies to every character" and the note field. One change stands in the fact box. Several are rows with a checkbox each, in the look of an Ask's choices, and Allow counts the checked ones. While one is checked, Enter in the note field allows them, and a line under the field says so. Deny and Allow follow, then Add a note.

## Showing and leaving

Each card keeps its own draft, ticks and typed keys while the user pages. When the shown card leaves, the next one shows, else the one before. 나중에, Escape and the native close hide the window and answer nothing. The window enters at scale 0.94 and fades in over `--yui-dur`; under reduced motion it only fades.

The transparent webview is created as she starts to point at the card, whatever its kind. At 1.1 s the pet sends the cards through the ready handshake, and the entrance starts once the page reports its height. The page reports the shown card's key and the frame revision; `focusKey` moves focus onto the answerable card when a new performance starts over a phased page.

When the confirmed shown card opens, she speaks its own text as a tierless aside: `why` for a Settings request, local-access request or Plugin request, `prompt` for a single-question Ask, and `title` for a multi-question Ask. The line is normalized to one line and capped at 200 code points, with no filler face emotion, filler voice direction or filler audio cache. A raw `[SILENT]` keeps her silent; missing or blank text falls back to `ask_allow` or `ask_choose`, or `ask_allow_interject` or `ask_choose_interject` on a break-off.

A card opens at once, with no point, unless she stands or strolls. Her line follows the show; if her reply starts before the window shows, she says none over it. If the cards empty before the point, the early window closes. A failed create ends a break-off with no resume line and leaves the Ask chip to retry through the performance. An unvoiced aside keeps its reading-time dwell in the bubble while the card stays readable until answered; the existing Reconnect outage notice applies to tracked utterances only.

A card that arrives while she is speaking starts a break-off, including when an utterance is open partway: the sentence playing finishes, her speech waits, and the point, the window and her line follow as above. She speaks the card's line directly, with no client-invented prefix; the break-off pool line `ask_allow_interject` or `ask_choose_interject` stands in only when the card has no spoken text of its own. Her speech bubble shows the line and keeps the interrupted line aside. Once no card waits, or 나중에 hides the window, she lowers her hand; if her speech still has more to say, she says a `resume` line, the interrupted line shows again whole, and the rest plays. A card that arrives before she has gone back to her speech keeps the break-off going. Stop, a new turn or the user talking over her ends the break-off with no resume line.
