/** Custom motion two-step delete workflow: arm via shared control, delete file, then remove from store. */

import { useEffect, useRef, useState } from "react";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import { useArmedRemove } from "../../../ui/controls/armed-remove/use-armed-remove";
import { t } from "../../../ui/i18n";

export interface UseCustomMotionDeleteOptions {
  validIds: readonly string[];
  removeUserVrma(clipId: string): Promise<void>;
  userMotions: UserMotionsStore;
}

export interface CustomMotionDeleteState {
  armedId: string | null;
  armKey(id: string): number;
  disarm(): void;
  removingId: string | null;
  error: string | null;
  clearError(): void;
  handleDelete(clipId: string): Promise<void>;
}

export function useCustomMotionDelete({
  validIds,
  removeUserVrma,
  userMotions,
}: UseCustomMotionDeleteOptions): CustomMotionDeleteState {
  const armed = useArmedRemove({
    buttonSelector: ".yui-motions__remove",
    validIds,
  });
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDelete = async (clipId: string): Promise<void> => {
    if (removingId !== null) return;
    if (armed.armedId !== clipId) {
      armed.arm(clipId);
      return;
    }
    armed.disarm();
    setError(null);
    setRemovingId(clipId);
    try {
      await removeUserVrma(clipId);
      if (!mountedRef.current) return;
      userMotions.remove(clipId);
    } catch {
      if (mountedRef.current) setError(t("motions.delete_error"));
    } finally {
      if (mountedRef.current) setRemovingId(null);
    }
  };

  return {
    armedId: armed.armedId,
    armKey: armed.armKey,
    disarm: armed.disarm,
    removingId,
    error,
    clearError: () => setError(null),
    handleDelete,
  };
}
