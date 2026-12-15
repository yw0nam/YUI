/** Two-step destructive delete arming with a 4000 ms lapse, Escape and outside-click disarm. */

import { useCallback, useEffect, useState } from "react";

const REMOVE_CONFIRM_MS = 4000;

export interface ArmedDelete {
  armedId: string | null;
  /** Changes when a row arms so its tooltip remounts cleanly; stays steady on disarm. */
  armKey(id: string): number;
  arm(id: string): void;
  disarm(): void;
}

export function useArmedDelete(buttonSelector: string): ArmedDelete {
  const [armedId, setArmedId] = useState<string | null>(null);
  const [lastArm, setLastArm] = useState<{ id: string; seq: number } | null>(null);

  const disarm = useCallback((): void => {
    setArmedId(null);
  }, []);

  const arm = useCallback((id: string): void => {
    setArmedId(id);
    setLastArm((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (armedId === null) return;
    const timer = setTimeout(disarm, REMOVE_CONFIRM_MS);
    const onClick = (e: MouseEvent): void => {
      if (!(e.target as Element | null)?.closest(buttonSelector)) disarm();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") disarm();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [armedId, disarm, buttonSelector]);

  return {
    armedId,
    armKey: (id) => (lastArm?.id === id ? lastArm.seq : 0),
    arm,
    disarm,
  };
}
