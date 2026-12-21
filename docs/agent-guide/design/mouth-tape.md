# Mouth tape

An X of two off-white strips with a dark outline on her mouth, drawn on the hit-test-skipped layer as a flat mesh on her head bone, so it follows her head and not her lips. It is the same in both themes.

## When it shows

The tape shows while her voice cannot speak and the Playful etiquette allows, whether or not one of her lines is on the speech bubble. Her voice cannot speak while it reads `off` or `unreachable`. Before the voice pipeline exists, her voice reads as able to speak.

The rule reads her voice and the etiquette once when it starts and every 250 ms after. A voice server that stopped answering is known only once a sentence is synthesized, and the etiquette has no change signal. So `body.mouth` can trail `output.voice` by up to 250 ms.

The tape stays through a reply, the bubble's recede and its dismissal. It leaves when her voice can speak again or the Playful etiquette closes. A model whose VRM gives no mouth shows no tape, as does the moment before a VRM loads.

A device-wide switch (`yui.mouth-tape`, default on) under Playful reactions turns the tape off; the tape leaves within 250 ms and the Notepad within 250 ms more, and her next line begins in the cloud look.

A reply in the unified chat window or the popped-out message window does not change the tape on her mouth.

## Size and motion

The tape is a square 1.2 times the width of her mouth, between 3 cm and 5.5 cm, 4 mm in front of her lips, and no wider than 38 % of the width her eyes span, so a wide jaw morph on a narrow face does not reach her cheeks. Her mouth is found from the vertices her `aa` expression moves, and her eyes from those `blink` moves; a model with no `aa` expression gets no tape, and one with no `blink` expression keeps the 5.5 cm bound alone. The tape fades in and out over `--yui-dur-fast` on `--yui-ease` with no movement. Under `prefers-reduced-motion` the Playful etiquette is closed, so no tape shows.

## The Mouth tape exception

The strips use fixed hex colours (`#fdfbf5` fill, `#2b211b` outline, `#fffdf8` highlight) and not theme tokens: the tape is an object on her face and keeps one look in both themes.
