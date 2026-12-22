# Notepad

An opaque paper sheet with wire rings along its left edge and a few scribble strokes that read as handwriting and carry no letters, drawn on the hit-test-skipped layer as a flat plane she holds in both hands at her chest. It is 22 cm wide and 28 cm tall, sized to sit between her palms, shows while a reply she began with her mouth taped is on her bubble, her mouth is still taped and no other motion has taken her body, and fades in over 0.14 s from halfway through the raise and out over 0.14 s when it lowers; she takes it up only while standing with her body free.

## When she holds it

While a line in the paper look occupies her bubble, the rule reads whether the Mouth tape is on her mouth and whether she can perform: she is standing and her body is free. It reads when the line starts and every 250 ms while it does. When the tape is on and she can perform, she takes the Notepad up; the first ask is made once the clips are loaded, not when the line starts. When the tape leaves, she puts it away. When she cannot perform, a menu hold or a busy body does not lower it, and another motion taking her body hides it itself. She raises it again once she is free while the line is still on her bubble.

Each ask first awaits the clips' preload, and her words never wait for them. A line that ends or changes to the cloud look while the preload runs gets no ask, and a failed preload means no Notepad for that line.

While she cannot perform the paper bubble shows alone. When the line ends or changes to the cloud look, the rule stops reading and asks the Notepad off. Under `prefers-reduced-motion` the Playful etiquette is closed, so no tape shows; a line already on show keeps its paper look until it ends, and the Notepad follows the tape within 250 ms.

## Clips and placement

Three authored clips carry it: `note_raise` brings it in from her right until both hands take it at her chest, `note_hold` loops while she holds it, and `note_lower` drops her left arm while her right hand takes it out to her right. The raise joins the hold and the hold joins the lower with an 80 ms blend.

In the hold the plane sits at her wrists' midpoint facing her front, 4.7 cm above the midpoint so her hands sit at its lower third and 2 cm in front of her hands. While raising and lowering it sits at her right wrist and blends to the hold position with the opacity.

Another motion starting while she raises, holds or lowers it hides the Notepad at once. She raises it only from rest (no clip, or an ambient one), with a VRM that has both hands and all three clips loaded; a model swap hides it and the wanted state does not survive. `set(true)` raises only from idle and does nothing while raising, holding or lowering; `set(false)` lowers only while raising or holding; before the Notepad shows in the raise it gives the raise up, and she returns to rest with no lower.

## Art

The pad shares the paper tokens of the speech bubble's left-bound ruled sheet: an opaque `--yui-paper` sheet with a `--yui-paper-edge` outline (the bubble's sheet wears the Cloud line), five left wire rings (`--yui-paper-ring`) looping through `--yui-paper-hole` punch holes, a `--yui-paper-margin` vertical margin rule, five `--yui-paper-rule` horizontal lines, and five fixed uneven wavy script lines drawn in `--yui-paper-ring` at 74% opacity with no letters or randomness. It reads those tokens with Dawn and Hearth fallbacks and repaints when the theme changes.
