# Caution row

A folded warning about data that leaves the computer or a program that runs (`caution-row.css`): the `warn` icon, one title and a chevron in an amber box. The title alone tells the fact, since it is all a closed row shows; the click shows the details.

It is a native `<details>` (`CautionRow`, `src/ui/controls/caution-row/caution-row.tsx`) whose summary is the whole box, at least 3.25rem tall: the icon at 26px, the title in Text at the head size (600), and the 16px chevron of the Disclosure row in Text. The title wraps in full and is never cut. The box has the row corner (14px), the Caution fill and a 1.5px Caution edge. Text holds 4.5:1 on the fill, and the edge 3:1 on the Panel and on a group (`tokens.test.ts`). The icon and the words carry the warning, and the colour only repeats it.

Open, the details stand on a sheet of the group fill, 6px inside the box. A `<p>` or a `<dl>` in it is set at the sub size with no weight above 600, and settings rows keep their own padding, with a Hairline between two blocks. A `<dl>` shows each term in Text dim (600) over its answer, and beside it where the sheet is 28rem wide or more.

Hover lays the Hover fill over the amber, and keyboard focus draws a 2px Accent outline 4px inside the edge. The row stands on the Panel between groups, or among the fields of an open Disclosure row, where it keeps its own edge and a margin.
