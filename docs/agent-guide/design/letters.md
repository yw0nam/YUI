# Letters

A folded paper sheet (`features/letters/ui/sheet/letters-sheet.css`) 12px beside her pet window on its roomier side, 320px wide inside a 24px transparent margin and capped at 500px at 100% text, paired with the 56px Letter mark (`features/letters/ui/mark/letter-mark.css`) at waist height beside her while an open letter is unread.

Korean text uses `word-break: keep-all` via `:lang(ko)`. Japanese and other locales keep default line breaking.

## Letter sheet

The sheet is 320px wide inside a 24px transparent margin, tilted `-0.6deg` over the Cloud shadow so the shadow and corners never clip at the window edge. Its paper ground uses `--yui-paper` with `--yui-paper-ink` text, a `1px` `--yui-paper-edge` inset border, and a 30px dog-eared top-right fold mixed from `--yui-paper` and `--yui-paper-hole`.

The head sits above a `--yui-paper-margin` hairline with right clearance for the fold. It carries a Back chevron on Past letters views, the title at the speech size (600), and a quiet close button. Pressing the head outside its buttons drags the window, and Escape calls `close`.

Open and past letter bodies are ruled at `1.75em` pitch with `--yui-paper-rule`, attached to local scroll. Subsequent paragraphs indent `1em`, and her name signs the bottom right in bold after a blank line. At 100% text the box caps at 500px; larger text sizes expand to the window height.

When the text overflows, its bottom 48px fades out and a centred down-arrow button (`Read on`) steps through it. At the bottom of the scroll the arrow hides with `visibility: hidden` so the layout never jumps. The scrollable region carries `tabIndex={0}` and an accessible name.

## Pager, past list and throw away

With two or more open letters, a pager row spans the foot from newest to oldest (`1/N`). Each end stays focusable as `aria-disabled="true"` at 35% opacity and ignores presses. An arrow leading toward an unread letter wears a 6px Accent dot and says so in its accessible name.

Past letters open on a plain unruled body with hairline dividers, two-line clamped previews at the body size (600), and relative times at the caption size. With no open letter and some past letters, the sheet shows "No new letter." and Past letters. With no letter at all, it names the Things to do row and offers a soft Open Things to do button.

Throw away sits quiet at the caption size on the left of the foot. Its first press opens inline `Throw it away?` (danger, on `--yui-scrim-strong` so it reads cleanly on paper) beside `Cancel`, moving focus to `Cancel` and hiding Past letters. A rewrite or close of the shown letter folds the confirm, and the sheet advances only once the store drops the letter.

## Letter mark

While any open letter is unread, a 56px `letter` sticker icon rotated `-8deg` floats beside her waist inside the pet window, on the side the sheet opens. Its accessible name states that a letter is unread, and an always-present visually hidden `role="status"` node announces each new arrival with her name.

While shown, the mark reads its target centre every 250ms, clamps inside the window with 8px margin, rises 8px above a visible speech bubble's tail puffs, and moves only when the target shifts by more than 6px. It fades out and takes no hits while the Character menu or Things to do is open.

## Showing and leaving

The sheet enters from scale `0.9` with its origin on the edge facing her over `--yui-dur` and closes back over `--yui-dur-fast`. Switching pages or views fades the new text in over `--yui-dur-fast`. The mark rises 10px from scale `0.92` over 320ms on arrival and leaves over `--yui-dur-fast`, with hover scale `1.05` on fine pointers and active scale `0.95`.

Under `prefers-reduced-motion: reduce`, the sheet and the mark keep their durations as opacity-only fades with no scale, rise or hover movement, and mark repositioning snaps without a glide.
