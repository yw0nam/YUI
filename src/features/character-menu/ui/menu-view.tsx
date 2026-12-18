/** The Character menu as drawn: her name plate and the pill columns, and the boxes an open measures. */

import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import { MenuColumn } from "./menu-column";
import type { MenuDrawStore } from "./menu-draw";
import { MenuPill } from "./menu-pill";
import { NamePlate } from "./name-plate";

interface MenuViewProps {
  store: MenuDrawStore;
}

export function MenuView({ store }: MenuViewProps) {
  const draw = useSyncExternalStore(store.subscribe, store.get);
  // One keyed list, so the plate stays put and a column keeps its node when it starts leaving.
  const children = [
    ...(draw.plate ? [<NamePlate key="plate" {...draw.plate} out={draw.leaving} />] : []),
    ...(draw.outgoing
      ? [<MenuColumn key={draw.outgoing.key} column={draw.outgoing} phase="leaving" />]
      : []),
    ...draw.columns.map((column) => (
      <MenuColumn key={column.key} column={column} phase={draw.leaving ? "out" : "in"} />
    )),
  ];
  return (
    <>
      <div
        className={clsx("yui-cmenu", draw.back && "is-back", draw.leaving && "is-closing")}
        role="menu"
        hidden={draw.hidden}
        aria-label={draw.label}
      >
        {children}
      </div>
      <div className="yui-cmenu__sr-status" role="status" aria-live="polite" aria-atomic="true">
        {draw.statusAnnouncement}
      </div>
      {draw.measuring.map((box) => (
        <div key={box.id} className="yui-cmenu__measure">
          {box.items.map((item) => (
            <MenuPill key={item.id} item={item} variant="measure" />
          ))}
          {box.confirm && <MenuPill key="confirm" item={box.confirm} variant="confirm" />}
        </div>
      ))}
    </>
  );
}
