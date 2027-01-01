/** A menu of rows in the Character menu: its one column, and the step a pill with choices stands at. */

import type { MenuRow, MenuRows, MenuState } from "../../../io/bridge/settings-bridge";
import type { MenuItem } from "./items";
import type { DrawInput, MeasureBox } from "./menu-draw";

/** Each row as a pill, or in its place its choices or the question one of them asks. */
function rowItems(menu: MenuRows, step: string | null): MenuItem[] {
  const status: MenuItem[] =
    menu.status === undefined
      ? []
      : [{ id: "status", label: menu.status, value: menu.substatus, glyph: "", role: "status" }];
  return [
    ...status,
    ...menu.rows.map((row): MenuItem => {
      const asks = row.choices?.find((c) => c.id === step);
      const { id, label, icon: glyph, value, tone, checked, choices } = row;
      if (asks) return { id: asks.id, label: asks.question, glyph, role: "question", asks };
      if (choices && id === step) return { id, label, glyph, role: "choices", choices };
      return checked === undefined
        ? { id, label, glyph, role: "action", value, tone }
        : { id, label, glyph, role: "toggle", on: checked, value, tone };
    }),
  ];
}

const rowOfChoice = (menu: MenuRows, choice: string): MenuRow | undefined =>
  menu.rows.find((row) => row.choices?.some((c) => c.id === choice));

export function createMenuRows(deps: {
  read(): MenuState | MenuRows;
  render(): void;
  focusId(id: string): void;
  /** Runs a pick; `closes` hides the window first. */
  run(id: string, closes: boolean): void;
}) {
  /** The row that shows its choices, the choice that asks, or null while every row is a pill. */
  let step: string | null = null;

  /** The menu of rows this open shows; null in her Character menu. */
  const shown = (): MenuRows | null => {
    const content = deps.read();
    return "rows" in content ? content : null;
  };
  const go = (next: string | null, focus: string): void => {
    step = next;
    deps.render();
    deps.focusId(focus);
  };

  return {
    shown,
    stepping: () => step !== null,
    /** Every row back to its pill. */
    reset(): void {
      step = null;
    },
    columns: (menu: MenuRows): DrawInput["columns"] => [
      { side: "right", key: "rows", rows: true, items: rowItems(menu, step) },
    ],
    /** The column at every step it can stand at. */
    boxes(menu: MenuRows): MeasureBox[] {
      const steps = menu.rows.flatMap(({ id, choices }) =>
        choices ? [id, ...choices.map((c) => c.id)] : [],
      );
      return [null, ...steps].map((at) => ({
        id: `rows:${at}`,
        rows: true,
        items: rowItems(menu, at),
      }));
    },
    /** A row with choices shows them, a choice asks, and any other row runs its pick. */
    pick(menu: MenuRows, id: string): void {
      const row = menu.rows.find((r) => r.id === id);
      if (row && !row.choices) deps.run(id, row.closes === true);
      else go(id, id);
    },
    /** From a question to its choices, and from the choices to their pill. */
    back(menu: MenuRows): void {
      if (step) go(rowOfChoice(menu, step)?.id ?? null, step);
    },
    /** Runs the choice that asked, its pill back in place. */
    confirm(menu: MenuRows): void {
      const choice = step;
      if (!choice) return;
      go(null, rowOfChoice(menu, choice)?.id ?? choice);
      deps.run(choice, false);
    },
  };
}
