# Toggletip

The "?" after a group's heading (`toggletip.css`): a small quiet button that shows a short text on a click, Enter or Space, never on hover. It holds what the heading and its rows cannot say in their names and values.

It is Base UI's Popover (`Toggletip`, `src/ui/controls/toggletip/toggletip.tsx`) under a quiet small icon `Button`: a 28px target around a 16px question mark in a circle, in Text dim. It stands beside the heading, not inside it, so the heading's name stays the heading's, and takes no height from the heading's line. A `Tip` names a control whose own purpose is something else; a button whose purpose is to show a text is a Toggletip.

The text opens under the button, or above it where there is no room: Text at the sub size, at most 20rem wide, on the Panel fill with a Hairline-strong edge, group corners (20px) and one Float shadow. It fades and grows from the button from 96% over `--yui-dur-fast`, and only fades under reduced motion. While it is open the button keeps the Selected fill.

The button's `aria-label` also names the popup, a dialog described by its text. Focus moves to the popup, so a screen reader reads both, and a link in the text is the first thing focus lands on. Escape, a press outside and a second press on the button close it; Escape gives focus back to the button and does not close the window.
