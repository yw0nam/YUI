/** A store-bound settings on/off row: follows a flag store and optional lock, rendering SwitchRow. */

import { type ReactNode, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import { t } from "../../../../ui/i18n";
import { SwitchRow } from "./switch-row";

/** The on/off store a row follows; every flag store has this shape. */
export interface SwitchRowStore {
  get(): { enabled: boolean };
  setEnabled(on: boolean): void;
  subscribe(onChange: () => void): () => void;
}

/** While `get()`, the switch is disabled and the row's sub line gives the reason. */
export interface SwitchRowLock {
  reasonKey: string;
  /** Follows the reason while the lock holds: selects the page that holds the setting. */
  link?: { labelKey: string; onClick(): void };
  get(): boolean;
  subscribe(onChange: () => void): () => void;
}

// A row with no lock has nothing to follow.
const subscribeNever = () => () => {};
const never = () => false;

interface StoreSwitchRowProps {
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
}

export function StoreSwitchRow({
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
}: StoreSwitchRowProps) {
  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  const locked = useSyncExternalStore(lock?.subscribe ?? subscribeNever, lock?.get ?? never);
  const sub =
    locked && lock ? (
      <>
        {t(lock.reasonKey)}
        {lock.link ? (
          <>
            {" "}
            <button
              className="yui-link-btn yui-page-link"
              type="button"
              onClick={lock.link.onClick}
            >
              {t(lock.link.labelKey)}
            </button>
          </>
        ) : null}
      </>
    ) : subKey ? (
      t(subKey)
    ) : null;
  const isDisabled = locked || Boolean(disabled);
  return (
    <SwitchRow
      className={className}
      label={t(labelKey)}
      icon={labelIcon}
      sub={sub}
      detail={reason}
      ariaLabel={t(ariaKey)}
      // The store keeps its value while locked, so unlocking shows it again.
      checked={!locked && enabled}
      disabled={isDisabled}
      onCheckedChange={() => {
        if (isDisabled) return;
        const next = !store.get().enabled;
        store.setEnabled(next);
        if (logKey) log?.info(logKey, { enabled: next });
      }}
    />
  );
}
