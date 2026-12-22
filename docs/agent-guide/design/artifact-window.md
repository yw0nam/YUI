# Artifact window
A frameless, zero-privilege read-only window (`features/artifacts/ui/window/artifact-window.css`) 12px beside her pet window on its roomier side, 420 × 460px (420 × 560px for an HTML report) inside an 8px shadow margin, with a Compact header, Copy icon swap and no focus steal on open. It is not kept on top, so Ask and other active windows stay above it when they overlap.

It shows one Markdown, code, plain-text or HTML artifact from `show_artifact`. In Markdown, raw HTML is escaped as literal text, images and fetchable tags are suppressed, and `https://` links render as buttons that ask the owning pet window to open them externally. Code uses fixed Hearthlight syntax classes for known languages and plain text otherwise.

An HTML report is drawn with the class kit in `features/artifacts/ui/report/artifact-report.css`, inside `.yui-report`. The agent writes no CSS: the kit's 12 classes, its theme variables, plain SVG shapes and plain elements (headings, lists, tables, links) are all that remain after sanitising. The kit scales with the text size, a wide table scrolls inside its own wrapper, a link's tooltip shows its address, and Copy takes the report as plain text. The kind pill reads "HTML" and the meta line has no line count.

A matching `artifact_id` updates the sheet in place and runs a compositor-only 1px top hairline sweep with a neutral `--yui-selected` wash; the same kind keeps `scrollTop`, while another kind starts at the top, and a change to or from HTML also changes the window's height. A window the user dragged keeps its top-left and moves only to stay on screen. Pressing `×` or `Escape` closes the window with a 140ms symmetric exit, leaving an in-memory Artifact chip above the input that reopens it locally until dismissed or reset.

Under reduced motion, entrance, exit and update cues use opacity-only 140ms fades with zero spatial transform. A visually hidden polite live region announces committed updates and copy outcomes. Clicking Copy swaps the icon to a check only when clipboard writing succeeds.

The window follows the pet window when dragged until the user drags the Artifact window by its header. On narrow screens where Ask is open, it yields to the opposite side or clamps beside Ask without closing.
