# HTML artifact kit

Write an HTML body fragment only: no `<html>`, `<head>`, `<style>`, `<script>`, or images; an `https://` `<a>` opens in the browser. Inline `style` holds only `--v` (0–100); an `<svg>` is drawn with attributes. The window is 420×560 (~380px usable width); Dawn (light) and Hearth (dark) apply via CSS variables.

## Variables
`--color-text-primary`, `--color-text-secondary`, `--color-text-tertiary`, `--color-text-success`, `--color-text-danger`, `--color-background-primary`, `--color-background-secondary`, `--color-border-primary`, `--color-border-secondary`, `--font-sans`, `--font-mono`, `--border-radius-md`, `--accent`, `--accent-faint`.

## Bare Elements
`h2`, `p`, `small`, `strong`, `code`, `a`, `ul`, `ol`, `table` work unclassed.

## Classes (12)
- `.stats` — Key figures (`> div` with `strong` + `small`).
- `.callout` — Box for the main point (`+ .hi`/`.danger`).
- `.timeline` — Schedule (`ol`/`ul` > `li`: `time` + `div`).
- `.bars` — Horizontal bars (`> div`: `span`, `<i style="--v:70"></i>`, `b`).
- `.cols` — Vertical bars (`> div`: `b`, `<i style="--v:70"></i>`, `span`).
- `.tag` — Status word (`+ .ok`/`.danger`/`.hi`).
- `.split` — Two-column grid.
- `.list` — Hairline list.
- `.hi`, `.ok`, `.danger`, `.muted` — Accent, success, risk, quiet.

## Rules
1. The window head shows the title: do not repeat it. Put the point in the first 440px.
2. Give each `<svg>` and chart an `aria-label`. Keep SVG labels ≥12px; fit tables in 380px.
3. Keep `--accent` ≤10% of surface.
4. No emoji, gradients, side-stripes, uppercase eyebrows, or card grids.
