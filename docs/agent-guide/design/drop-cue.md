# Drop cue

A passive drag-hover overlay over the character stage (`features/local-access/ui/drop-cue/drop-cue.css`), anchored at the composer's bottom edge while OS files are dragged onto the character window. It sits on Cloud plate with a 1.5px dashed Cloud-line border, 20px composer corners and one Float shadow, sized to `min(42ch, 84%)` with 14px 16px padding.

Inside, a 1rem inline drop icon at stroke 1.5 in Accent ink sits 8px before Text-dim sub-size (500) copy reading "Drop to attach · read access starts when sent". The overlay is `aria-hidden` and takes no pointer events (`pointer-events: none`), so drops reach the window underneath.

It appears and leaves with a fade and a 4px rise over `--yui-dur-fast` on `--yui-ease`, hiding visibility after fade-out so rapid drag enters and leaves retarget cleanly. Under `prefers-reduced-motion`, the 4px rise drops and the overlay keeps its opacity-only fade.
