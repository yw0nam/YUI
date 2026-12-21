# Mouth tape

An X of two off-white strips with a dark outline on her mouth, drawn on the hit-test-skipped layer as a flat mesh on her head bone, so it follows her head and not her lips. It is the same in both themes.

## When it shows

The tape shows while one of her lines (a reply, a greeting, a filler or a break-off line) is on the character window's speech bubble, her voice reads `off` or `unreachable`, and the Playful etiquette allows. Her voice and the etiquette are read when the line shows and every 250 ms while it stays, because a voice server that stopped answering is known only once a sentence is synthesized. The tape leaves when the bubble starts to recede, is dismissed, is cleared by the user's quote or shows an app notice. A reply shown in the unified chat window or a popped-out message window gets no tape.

## Size and motion

The tape is a square 1.2 times the width of her mouth, between 3 cm and 5.5 cm, 4 mm in front of her lips, and no wider than 38 % of the width her eyes span, so a wide jaw morph on a narrow face does not reach her cheeks. Her mouth is found from the vertices her `aa` expression moves, and her eyes from those `blink` moves; a model with no `aa` expression gets no tape, and one with no `blink` expression keeps the 5.5 cm bound alone. The tape fades in and out over `--yui-dur-fast` on `--yui-ease` with no movement. Under `prefers-reduced-motion` the Playful etiquette is closed, so no tape shows.

## The Mouth tape exception

The strips use fixed hex colours (`#fdfbf5` fill, `#2b211b` outline, `#fffdf8` highlight) and not theme tokens: the tape is an object on her face and keeps one look in both themes.
