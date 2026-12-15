/** The delegation chip as drawn: the running-count pill, its lost-connection wording, and the list popover. */

import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import type { DelegationItem } from "../../io/chat/websocket/websocket-frames";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { DelegationRows } from "./delegation-rows-view";

export interface DelegationChipDraw {
  label: string;
  count: string;
  /** undefined while the connection is lost — the button claims no expandable list. */
  expanded: boolean | undefined;
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
  items: DelegationItem[];
  now: number;
  /** The list's fade phase, driven by the facade. */
  open: boolean;
  hidden: boolean;
}

interface DelegationChipViewProps {
  store: DrawStore<DelegationChipDraw>;
}

export function DelegationChipView({ store }: DelegationChipViewProps) {
  const { label, count, expanded, items, now, open, hidden } = useSyncExternalStore(
    store.subscribe,
    store.get,
  );
  return (
    <>
      <button
        type="button"
        className="yui-deleg__chip"
        aria-expanded={expanded}
        aria-label={label || undefined}
      >
        <span className="yui-deleg__dot" aria-hidden="true" />
        <span className="yui-deleg__label">{label}</span>
        <span className="yui-deleg__count" aria-hidden="true">
          {count}
        </span>
      </button>
      <div className={clsx("yui-deleg__list", open && "is-open")} hidden={hidden}>
        <div className="yui-deleg__list-title">{t("deleg.list_title")}</div>
        <div className="yui-deleg__rows">
          <DelegationRows items={items} now={now} />
        </div>
      </div>
    </>
  );
}
