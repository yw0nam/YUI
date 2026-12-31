# Reaction marks

A single camera-facing canvas mesh beside her head (or cheek height for blush) renders ten manpu-derived symbols (`anger`, `exclamation`, `ellipsis`, `blush`, `sweat`, `zzz`, `note`, `heart`, `question`, `bulb`) on the hit-test-skipped layer. Speech, touch, Look-away, Window push and armchair marks enter in 0.2 s, hold 1.2 s, and exit in 0.16 s; Express cues override Puzzled marks.

## Placement and arbitration

Marks anchor to the live head bone (`yRatio` 0.24 for head, 0.66 for cheek) and clamp 12 px inside the window (`topMin` 54 px). When the preferred hand side has under 14 px clearance, the mark flips to the opposite side. If neither side clears the head, it lifts above the crown.

One mark shows at a time. Cue marks (speech, touch, the Look-away, the Window push's `anger` on a kick and `sweat` on a push, and the armchair's doze and wake) replace any active mark and auto-exit after the 1.2 s hold. Puzzled marks (`question`, `bulb`) keep their latched ring hand and yield whenever a cue mark owns the slot, including its fade-out.

## Reduced motion and switch

A device-wide switch (`yui.reaction-marks`, default on) hides and suppresses every Reaction mark, including Puzzled's `question` and `bulb`, while Puzzled's motion and face continue. Under the OS reduced-motion preference, marks fade opacity only with no rise, scale, or tilt, and bulb rays draw at once.

## Reaction mark exception

Reaction marks bend the fill, palette, and stroke rules at point scale (minimum 21 px glyph height): filled gradient glyphs carry a dark under-stroke, drop shadow, inner rim, and specular glint. Anger uses a local red constant, blush and heart use `--yui-heart-rose`, and all other marks use the theme accent.
