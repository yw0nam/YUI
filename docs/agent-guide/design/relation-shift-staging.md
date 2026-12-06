# Relation shift staging
When her attitude toward the user crosses into another attitude, her pet window plays one effects-only staging around her, one per transition, in two click-through layers behind and in front of her drawing. A jump runs the step before quickly first, a newer shift cuts the running staging, and the status label steps aside while one plays. Under reduced motion each staging holds its clearest frame and fades.

A staging has no word, number, chip or sound. The shift detector (`src/features/relation-shift/ambient/relation-shift.ts`) hands each shift to the player (`src/features/relation-shift/ui/staging/staging.ts:49`), which `src/features/relation-shift/wire/wire-shift-staging.ts:8` mounts in the pet window. The repo mock `mocks/character-window/relation-growth.html` plays every staging and the relation shift storyboard.

## Layers
Two layers hold every piece, both `pointer-events: none` and clipped to the window (`staging.css`), so clicks pass through to the desktop and to her as before; neither joins the interactive overlay's selector list. The behind layer is the first child of `.yui-stage`, before her canvas, and the front layer sits in the pet root right under `.yui-ui` (`layers.ts:16-17`). Her canvas is positioned so it paints over the behind layer (`staging.css:14`). The speech bubble and the chips stay above both. Bloom, wistful and chill also rim her drawing with a glow: a `drop-shadow` filter animated on the canvas itself (`staging-primitives.ts:302`), removed when the staging ends or is cut.

## Colours
Every colour is a `--yui-shift-*` token in `src/ui/tokens.css`, the same in Dawn and Hearth, because the pieces sit on the desktop beside her like her own render; the drawings name them through `data-fill`, `data-stroke` and `data-stop` and their line widths through `data-line` (`staging.css`). The colours, glows, filled drawings, line widths, shake and lengths fall under DESIGN.md's Relation Expression exception.

## Placement
Each staging is placed around two points in the window's CSS px, from the same renderer reads the Character menu uses: the top of her head and her chest (`anchors.ts:14`). The head top is the top of her drawing's opaque box, else her head bone's height, else 9% of the window's height; it sits at her head bone's x, else the box's centre, else the window's centre. The chest is her chest bone, else 30% of the window's height at the head's x.

## The eight stagings
One staging per transition (`transitions.ts`), with its length:

| Transition | Staging | Length |
|---|---|---|
| hostile → cold | thaw: a cracked grey heart over her head half-heals with a faint light; small and slow | 3.4 s |
| cold → neutral | clear: a dark cloud over her parts and a sunbeam comes down on her | 3.0 s |
| neutral → warm | pop: a heart speech bubble pops over her head, hops twice, three sparkles | 2.0 s |
| warm → close | bloom: a heart rises from her chest, fills, swells to 1.45× and bursts into hearts and petals, with a pink glow, a gold ring and a light band behind her | 4.4 s |
| close → warm | wistful: her glow fades slowly while petals and a small heart drift down | 3.4 s |
| warm → neutral | sigh: a heart over her head drains to a grey outline with a breath puff, then sinks away | 2.8 s |
| neutral → cold | chill: a blue-slate cloud drops onto her head, rain and a cool blue shade around her | 3.4 s |
| cold → hostile | shatter: a dark ring around her, a storm cloud, lightning strikes a heart that shatters, a short shake | 3.8 s |

Every beat is one Web Animation with an absolute start on the staging's clock. Shatter's shake moves `.yui-stage` and the front layer with the same keyframes, 880–1150 ms and at most 6 px, so the effects move with her; `.yui-ui` and the native window stay still.

## Jumps and cuts
A shift across two or more attitudes is one staging: the step before the destination runs at 0.6× its length, and the destination's staging starts at 70% of that run (`staging.ts:34-47`). Neutral → close runs pop and starts bloom at 840 ms. A newer shift cuts the running staging at once: its animations are cancelled, both layers are emptied and the new one starts. Turning the Relations switch off and closing the window cut it too.

## Manual changes
Only slider previews stage by-hand crossings. The user slider sends `{from, to}` on the preset-scoped `yui://relation-preview` channel. Each endpoint is an attitude or `none`. The first crossing starts from the stored attitude, and later crossings start from the last attitude sent. Release sends the committed attitude after the store write. Teardown sends nothing (`relation-row.tsx:64–90`).

The pet stages from the message's `from` to its `to`. Equal endpoints and changes to or from `none` settle silently. Manual writes update only the stored attitude, so preview staging is independent of when the write reaches the pet. Backend writes and replacements stage from the previous stored attitude (`shift-detector.ts:35–45`).

## The shown attitude
The attitude the Character menu line shows changes when the latest staging ends (`relation-shift.ts:62-65`); a cut staging settles nothing.

## The status label
While a staging plays, the pet root carries `data-relation-shift` with the staging's name, and the whole status label steps aside, the screen-watch and capture cues included: it fades out over 140 ms (`status-label.css:253-259`) and the hit test drops its screen-watch button, capture button and action (`interactive-overlay.ts:32-34`), so a click there passes through. It comes back on its own transition when the staging ends or is cut.

## Reduced motion
Each staging holds its clearest frame, the two layers fade in over 0.3 s, and the staging is gone at 2.4 s (`staging.ts:111-131`). A jump shows only the destination. There is no shake, no flash and no glow on her. The status label hides and comes back at once.
