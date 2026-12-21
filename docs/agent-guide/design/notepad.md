# Notepad

An opaque paper sheet with a binding along the top and a few scribble strokes that read as handwriting and carry no letters, drawn on the hit-test-skipped layer as a flat plane she holds in both hands at her chest. It is 22 cm wide and 28 cm tall, sized to sit between her palms, shows while her voice cannot speak and one of her lines is on the speech bubble, and fades in over 0.14 s from halfway through the raise and out over 0.14 s when it lowers.

## Clips and placement

Three authored clips carry it: `note_raise` brings it in from her right until both hands take it at her chest, `note_hold` loops while she holds it, and `note_lower` drops her left arm while her right hand takes it out to her right. The raise joins the hold and the hold joins the lower with an 80 ms blend.

In the hold the plane sits at her wrists' midpoint facing her front, 4.7 cm above the midpoint so her hands sit at its lower third and 2 cm in front of her hands. While raising and lowering it sits at her right wrist and blends to the hold position with the opacity.

An 80 ms replacement of the clip it waits on drops the Notepad at once and hides it; it raises again only after `set(false)` then `set(true)`. A model swap hides it and the wanted state does not survive. It raises only with a VRM that has both hands, all three clips loaded, and no other body clip playing.

## Art

The paper, binding and scribble use the `--yui-panel-bg` surface token, the `--yui-edge` token and the `--yui-text` token, and repaint when the theme changes.