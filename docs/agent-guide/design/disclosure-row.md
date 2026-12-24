# Disclosure row

A settings row that opens its fields in place (`disclosure-row.css`): its name, its current value and a chevron, and optionally its own switch at the right end. A press anywhere on the row but the switch opens it.

It is a native `<details>` (`DisclosureRow`, `src/ui/controls/disclosure-row/disclosure-row.tsx`) inside a group, so the settings search and a focus link open it by opening the closed `<details>` ancestors of their target. The `<summary>` holds the name, the value and the chevron, and the switch lies over its right end, outside it: a control never sits inside another. The switch comes before the summary in the page, so Tab goes switch, row, then the open fields.

At rest the row is at least 3rem tall with the padding of a `Row`, so both stand in one group and their switches line up. The name is Text at the body size (500) and always shows in full, wrapping where it must. The value is Text dim at the body size, on one line at the row's end; a long one ends in an ellipsis and its `title` holds it whole. With `tone="danger"` it is Danger at 600, for a value that asks for the user, and its words say so too. Where less than 8em is left beside the name, the value starts under it. The 16px chevron in Text mute points right and turns down over `--yui-dur-fast`, at once under reduced motion. In a row of two lines the chevron and the switch stay on the first.

Open, the fields stand under a Hairline on the group fill mixed with 40% Soft, 0.625rem further in, split by Hairlines; they show at once. Hover takes the Hover fill, and keyboard focus draws a 2px Accent outline inside the row, both following the group's corners at its ends.

The switch is named by the row's name and turns without opening or closing the row; a press beside its track does nothing. While it is off the fields stand at half opacity and stay editable; a plugin's row keeps them full, since an installed plugin is updated and removed while off. A disabled switch dims and the row still opens; the value or a line in the fields says why it is held, and such a value always shows in full, under the name where it does not fit beside it.
