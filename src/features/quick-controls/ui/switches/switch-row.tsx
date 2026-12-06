/** A settings on/off row: the label, the sub line or lock reason, and the switch following its store. */

import { type ReactNode, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import { Switch } from "../../../../ui/controls/switch";
import { t } from "../../../../ui/i18n";

/** The on/off store a row follows; every flag store has this shape. */
export interface SwitchRowStore {
  get(): { enabled: boolean };
  setEnabled(on: boolean): void;
  subscribe(onChange: () => void): () => void;
}

/** While `get()`, the switch is disabled and the row's sub line gives the reason. */
export interface SwitchRowLock {
  reasonKey: string;
  get(): boolean;
  subscribe(onChange: () => void): () => void;
}

// A row with no lock has nothing to follow.
const subscribeNever = () => () => {};
const never = () => false;

// concept-owner: switch-row
export function SwitchRow({
  className,
  labelKey,
  subKey,
  ariaKey,
  labelIcon,
  store,
  lock,
  disabled,
  reason,
  logKey,
  log,
}: {
  /** The switch's class beside `yui-switch`. */
  className: string;
  labelKey: string;
  subKey?: string;
  ariaKey: string;
  labelIcon?: ReactNode;
  store: SwitchRowStore;
  lock?: SwitchRowLock;
  disabled?: boolean;
  reason?: ReactNode;
  logKey?: string;
  log?: Logger;
}) {
  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  const locked = useSyncExternalStore(lock?.subscribe ?? subscribeNever, lock?.get ?? never);
  const sub = locked && lock ? t(lock.reasonKey) : subKey ? t(subKey) : null;
  const isDisabled = locked || Boolean(disabled);
  return (
    <div className="yui-row">
      <div className="yui-row__main">
        <span className="yui-row__label">
          {labelIcon}
          {t(labelKey)}
        </span>
        {sub ? <span className="yui-row__sub">{sub}</span> : null}
        {reason}
      </div>
      <Switch
        className={className}
        // The store keeps its value while locked, so unlocking shows it again.
        checked={!locked && enabled}
        disabled={isDisabled}
        label={t(ariaKey)}
        onCheckedChange={() => {
          if (isDisabled) return;
          const next = !store.get().enabled;
          store.setEnabled(next);
          if (logKey) log?.info(logKey, { enabled: next });
        }}
      />
    </div>
  );
}
