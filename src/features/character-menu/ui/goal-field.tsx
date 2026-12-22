/** The Focus goal line: one optional text field in the pills' material. */

import { GOAL_MAX_CHARS } from "../../../settings/rest/rest-settings";
import type { MenuItem } from "./items";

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
