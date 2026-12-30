# Letters

A card window (`features/letters/ui/sheet/letters-sheet.css`, on the shared card-window chrome in `ui/controls/card-window/card-window.css`) 12px beside her body box on its roomier side (her pet window frame when no footprint is available), 380px wide inside a 24px transparent margin and capped at 500px at 100% text, paired with the 56px Letter mark (`features/letters/ui/mark/letter-mark.css`) at waist height beside her while an open letter is unread.

Korean text uses `word-break: keep-all` via `:lang(ko)`. Japanese and other locales keep default line breaking.

## Letter card

The card is 380px wide inside a 24px transparent margin (428px window), sharing the opaque Cloud puff plate, Hairline edge, group corners and Cloud shadow of `card-window.css`.

The head is tinted with `--yui-icon-blush` mixed into Cloud puff (36% in Dawn, 18% in Hearth) and carries the 60px `letter` sticker icon standing 12px over the top edge. Its first row holds a Back chevron on Past letters views, the title at the speech size (600) and a quiet close button. Pressing the head outside its buttons drags the window, and Escape calls `close`.

A second line in the head holds her 16px face, her name and the pager.

Open and past letter bodies sit directly on Cloud puff in plain paragraphs (`line-height: 1.65`, `0.75em` between paragraphs), with her name signed right in bold. At 100% text the card caps at 500px; larger text sizes expand to the window height.

When the text overflows, its bottom 48px fades out and a centred down-arrow button (`Read on`) steps through it. At the bottom of the scroll the arrow hides with `visibility: hidden` so the layout never jumps. The scrollable region carries `tabIndex={0}` and an accessible name.

## Pager, past list and throw away

With two or more open letters, the pager sits at the right end of the head's meta line from newest to oldest (`1/N` beside quiet small icon-only `‹` `›` buttons). Each end stays focusable as `aria-disabled="true"` at 35% opacity and ignores presses. An arrow leading toward an unread letter wears a 6px Accent dot and says so in its accessible name.

Past letters open on a list with Hairline dividers, two-line clamped previews at the body size (600), and relative times at the caption size in Text dim. With no open letter and some past letters, the card shows "No new letters." and Past letters. With no letter at all, it names the Things to do row and offers a soft Open Things to do button.

Throw away sits quiet (`sm`, weight 500) on the left of the foot, opposite Past letters. Its first press opens inline `Throw it away?` (`danger`, `sm`) beside `Cancel` (`quiet`, `sm`), moving focus to `Cancel` and hiding Past letters. A rewrite or close of the shown letter folds the confirm, and the card advances only once the store drops the letter.

## Letter mark

While any open letter is unread, a 56px `letter` sticker icon rotated `-8deg` floats beside her waist inside the pet window, on the side the card opens. Its accessible name states that a letter is unread, and an always-present visually hidden `role="status"` node announces each new arrival with her name.

While shown, the mark reads its target centre every 250ms, clamps inside the window with 8px margin, rises 8px above a visible speech bubble's tail puffs, and moves only when the target shifts by more than 6px. It fades out and takes no hits while the Character menu or Things to do is open.

## Showing and leaving

The card enters from scale `0.94` with its origin on the edge facing her over `--yui-dur` and closes back over `--yui-dur-fast`. Switching pages or views fades the new text in over `--yui-dur-fast`. The mark rises 10px from scale `0.92` over 320ms on arrival and leaves over `--yui-dur-fast`, with hover scale `1.05` on fine pointers and active scale `0.95`.

Under `prefers-reduced-motion: reduce`, the card and the mark keep their durations as opacity-only fades with no scale, rise or hover movement, and mark repositioning snaps without a glide.
