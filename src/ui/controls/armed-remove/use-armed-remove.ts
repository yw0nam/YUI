/** Two-step destructive remove arming: 4000 ms lapse, capture outside-click, Escape, and stable arm key. */

import { type RefObject, useCallback, useEffect, useLayoutEffect, useState } from "react";

const REMOVE_CONFIRM_MS = 4000;

export interface ArmedRemoveOptions {
  /** Selector of the arming button; clicks inside it do not disarm before the handler runs. */
  buttonSelector: string;
  /** Optional revision counter; changing it drops an armed id immediately. */
  revision?: number;
  /** Optional live id list; an armed id that leaves the list drops so a re-added id starts clean. */
  validIds?: readonly string[];
  /** Optional host element whose ownerDocument receives the click/key listeners. */
  hostRef?: RefObject<HTMLElement | null>;
  /** Optional callback fired before an automatic disarm (timer, outside click, Escape). */
  onAutoDisarm?(): void;
}

export interface ArmedRemove {
  armedId: string | null;
  /** Changes when the row arms so a tooltip on it closes; stays steady on disarm so the node stays put. */
  armKey(id: string): number;
  arm(id: string): void;
  disarm(): void;
}

export function useArmedRemove({
  buttonSelector,
  revision = 0,
  validIds,
  hostRef,
  onAutoDisarm,
}: ArmedRemoveOptions): ArmedRemove {
  const [armed, setArmed] = useState<{ id: string; revision: number } | null>(null);
  const [lastArm, setLastArm] = useState<{ id: string; seq: number } | null>(null);

  const armedId =
    armed !== null &&
    armed.revision === revision &&
    (validIds === undefined || validIds.includes(armed.id))
      ? armed.id
      : null;

  // An arm on an id that left the list or an older revision clears, so a re-added id starts clean.
  useLayoutEffect(() => {
    if (armed !== null && armedId === null) setArmed(null);
  });

  const disarm = useCallback((): void => {
    setArmed(null);
  }, []);

  const arm = useCallback(
    (id: string): void => {
      setArmed({ id, revision });
      setLastArm((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
    },
    [revision],
  );

  // The arm ends on the timer, a capture-phase outside click, or Escape.
  useEffect(() => {
    if (armedId === null) return;
    const doc = hostRef?.current?.ownerDocument ?? document;
    const clear = (): void => {
      onAutoDisarm?.();
      setArmed(null);
    };
    const timer = setTimeout(clear, REMOVE_CONFIRM_MS);
    const onClick = (e: MouseEvent): void => {
      if (!(e.target as Element | null)?.closest(buttonSelector)) clear();
    };
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === "Escape") clear();
    };
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("keydown", onKey);
    };
  }, [armedId, buttonSelector, hostRef, onAutoDisarm]);

  return {
    armedId,
    armKey: (id) => (lastArm?.id === id ? lastArm.seq : 0),
    arm,
    disarm,
  };
}
