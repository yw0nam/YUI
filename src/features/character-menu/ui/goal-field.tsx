/** The Focus goal line: one optional text field in the pills' material. */

import type { MenuItem } from "./items";

/** The Rest record keeps no more of a goal than this. */
const GOAL_MAX_CHARS = 120;

interface GoalFieldProps {
  item: MenuItem;
}

/** Uncontrolled, so a redraw of the menu keeps the text and the caret. */
export function GoalField({ item }: GoalFieldProps) {
  return (
    <input
      type="text"
      className="yui-cmenu__field"
      data-id={item.id}
      aria-label={item.label}
      placeholder={item.label}
      defaultValue={item.value}
      maxLength={GOAL_MAX_CHARS}
      autoComplete="off"
    />
  );
}
