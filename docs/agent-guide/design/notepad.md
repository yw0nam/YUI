# Notepad

An opaque paper sheet with a binding along the top and a few scribble strokes that read as handwriting and carry no letters, drawn on the hit-test-skipped layer as a flat plane she holds in both hands at her chest. It is 22 cm wide and 28 cm tall, sized to sit between her palms, shows while a reply she began with her mouth taped is on her bubble and she is free to hold it, and fades in over 0.14 s from halfway through the raise and out over 0.14 s when it lowers.

## When she holds it

While a line in the paper look occupies her bubble, she holds the Notepad whenever she can perform. She can perform while she is standing and her body is free. The rule reads that when the line starts to occupy the bubble and every 250 ms while it does, and asks the renderer to raise the Notepad each time it holds. The renderer raises it only from rest; another motion taking her body hides the Notepad itself, and she raises it again once she is free while the line is still on her bubble.

The three clips are preloaded before the first ask of a line, and her words never wait for them. A line that ends or changes to the cloud look while the preload runs gets no ask, and a failed preload means no Notepad for that line.

While she cannot perform the paper bubble shows alone. When the line ends or changes to the cloud look, the rule stops reading and asks the Notepad off. Under `prefers-reduced-motion` the Playful etiquette is closed, so there is no tape, no paper look and no Notepad.

## Clips and placement

Three authored clips carry it: `note_raise` brings it in from her right until both hands take it at her chest, `note_hold` loops while she holds it, and `note_lower` drops her left arm while her right hand takes it out to her right. The raise joins the hold and the hold joins the lower with an 80 ms blend.

In the hold the plane sits at her wrists' midpoint facing her front, 4.7 cm above the midpoint so her hands sit at its lower third and 2 cm in front of her hands. While raising and lowering it sits at her right wrist and blends to the hold position with the opacity.

Another motion starting while she raises, holds or lowers it hides the Notepad at once. She raises it only from rest (no clip, or an ambient one), with a VRM that has both hands and all three clips loaded; a model swap hides it and the wanted state does not survive. `set(true)` raises only from idle and does nothing while raising, holding or lowering; `set(false)` lowers only while raising or holding.

## Art

The pad matches the speech bubble's left-bound ruled sheet: an opaque `--yui-paper` sheet with a `--yui-paper-edge` outline, five left wire rings (`--yui-paper-ring`) looping through `--yui-paper-hole` punch holes, a `--yui-paper-margin` vertical margin rule, five `--yui-paper-rule` horizontal lines, and five fixed uneven wavy script lines drawn in `--yui-paper-ring` at 74% opacity with no letters or randomness. It reads those tokens with Dawn and Hearth fallbacks and repaints when the theme changes.
