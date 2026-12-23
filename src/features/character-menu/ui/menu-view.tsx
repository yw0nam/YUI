/** The Character menu as drawn: her name plate and the pill columns, and the boxes an open measures. */

import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import { t } from "../../../ui/i18n";
import { MenuColumn } from "./menu-column";
import type { FlyingDraw, HeldTarget, MenuDrawStore } from "./menu-draw";
import { MenuPill } from "./menu-pill";
import { NamePlate } from "./name-plate";

interface HeldButtonProps {
  held: HeldTarget;
}

function HeldButton({ held }: HeldButtonProps) {
  return (
    <button
      type="button"
      className="yui-cmenu__held"
      data-act="held"
      role="menuitem"
      aria-label={t("character_menu.quit_held")}
      style={{
        left: `${held.left}px`,
        top: `${held.top}px`,
        width: `${held.width}px`,
        height: `${held.height}px`,
      }}
    />
  );
}

interface FlyingPillProps {
  flying: FlyingDraw;
}

function FlyingPill({ flying }: FlyingPillProps) {
  return (
    <div
      className="yui-cmenu__pill is-danger yui-cmenu__flying"
      aria-hidden="true"
      style={{
        left: `${flying.x}px`,
        top: `${flying.y}px`,
        transform: flying.transform,
        opacity: flying.opacity,
      }}
    >
      <span className="yui-cmenu__label">{t("character_menu.quit")}</span>
    </div>
  );
}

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
    ...(draw.held ? [<HeldButton key="held" held={draw.held} />] : []),
    ...(draw.flying ? [<FlyingPill key="flying" flying={draw.flying} />] : []),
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
        <div key={box.id} className={clsx("yui-cmenu__measure", box.rows && "is-rows")}>
          {box.items.map((item) => (
            <MenuPill
              key={item.id}
              item={item}
              variant={item.role === "danger" ? "confirm" : "measure"}
            />
          ))}
        </div>
      ))}
    </>
  );
}
