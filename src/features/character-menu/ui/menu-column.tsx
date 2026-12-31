/** One Character menu column of pills, placed beside her and turning toward her chest. */

import { clsx } from "clsx";
import type { DrawColumn } from "./menu-draw";
import { MenuPill } from "./menu-pill";

interface MenuColumnProps {
  column: DrawColumn;
  /** `out` while the menu leaves toward her chest; `leaving` while a list swap fades it out. */
  phase: "in" | "out" | "leaving";
}

export function MenuColumn({ column, phase }: MenuColumnProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the column the menu's CSS and the pointer's selectors place; a fieldset adds its own box
    <div
      className={clsx(
        "yui-cmenu__col",
        `yui-cmenu__col--${column.side}`,
        `is-on-${column.stands}`,
        column.rows && "is-rows",
        phase === "leaving" && "is-leaving",
        phase === "out" && "is-out",
      )}
      role="group"
      data-list={column.list}
      style={{
        left: `${column.left}px`,
        top: `${column.top}px`,
        width: column.width > 0 ? `${column.width}px` : undefined,
        transformOrigin: column.origin,
      }}
      inert={phase === "leaving"}
    >
      {column.items.map((item) => (
        <MenuPill
          key={item.id}
          item={item}
          variant={item.id === column.confirm ? "confirm" : "pill"}
          state={
            column.taken
              ? item.id === "quit"
                ? "slot"
                : "dim"
              : item.id === column.resistedPill
                ? "resisted"
                : undefined
          }
        />
      ))}
    </div>
  );
}
