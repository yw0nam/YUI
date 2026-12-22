/** The Character menu's goal line: the Focus it starts, its text field, and the ways in and out of it. */

import type { FocusChoice } from "../../../settings/rest/rest-choices";
import type { MenuActions } from "./character-menu";
import type { GoalLine, ListId } from "./items";
import { LIVE } from "./motion";

/** The goal field. */
export const FIELD = ".yui-cmenu__field";

export function createGoalLine(deps: {
  mount: HTMLElement;
  actions: Pick<MenuActions, "focus">;
  /** Swaps the list column and focuses a row of it. */
  show(list: ListId, focus: string, animate: boolean): void;
  /** Closes the menu, then runs `after`. */
  closeThen(after: () => void): void;
}) {
  const { mount, actions, show, closeThen } = deps;

  /** The line as it opened: a break ending under it changes neither its Focus nor its text. */
  let line: GoalLine | undefined;

  return {
    line: (): GoalLine | undefined => line,
    inField: (): boolean => document.activeElement?.matches(FIELD) ?? false,
    reset(): void {
      line = undefined;
    },
    open(choice: FocusChoice, goal: string | undefined, animate: boolean): void {
      line = { choice, goal };
      show("focus", "focus-goal", animate);
    },
    /** Back to the Rest list, on the Focus row the line came from. */
    back(animate: boolean): void {
      if (line) show("rest", `rest:${line.choice}`, animate);
    },
    /** Reads the field before the close drops it. */
    start(): void {
      if (!line) return;
      const { choice } = line;
      const goal = mount.querySelector<HTMLInputElement>(`${LIVE} ${FIELD}`)?.value;
      closeThen(() => actions.focus({ choice, goal }));
    },
  };
}
