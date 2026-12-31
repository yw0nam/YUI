/** Custom motion import workflow: picker call, accepted/refused partition, store add, and optional override. */

import { useEffect, useRef, useState } from "react";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionSettingsStore } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import { t } from "../../../ui/i18n";

export interface UseCustomMotionImportOptions {
  importVrmaFiles(): Promise<VrmaImportResult[]>;
  userMotions: UserMotionsStore;
  motionSettings: MotionSettingsStore;
  builtInIds: readonly string[];
  onBeforeImport?(): void;
}

export interface CustomMotionImportState {
  importing: boolean;
  errors: readonly string[];
  runImport(assignToEntryId?: string): Promise<void>;
  clearErrors(): void;
}

function formatRefusedReason(result: VrmaImportResult): string {
  const key =
    result.error === "too_large"
      ? "motions.import_too_large"
      : result.error === "import_failed"
        ? "motions.import_failed"
        : "motions.import_not_vrma";
  return t(key, { file: result.fileName });
}

export function useCustomMotionImport({
  importVrmaFiles,
  userMotions,
  motionSettings,
  builtInIds,
  onBeforeImport,
}: UseCustomMotionImportOptions): CustomMotionImportState {
  const [importing, setImporting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runImport = async (assignToEntryId?: string): Promise<void> => {
    if (importing) return;
    onBeforeImport?.();
    setImporting(true);
    try {
      const results = await importVrmaFiles();
      if (!mountedRef.current) return;
      const accepted: Array<{ clipId: string; file: string; fileName: string }> = [];
      const refused: string[] = [];
      for (const result of results) {
        if (result.clipId && result.destPath && !result.error) {
          accepted.push({
            clipId: result.clipId,
            file: result.destPath,
            fileName: result.fileName,
          });
        } else {
          refused.push(formatRefusedReason(result));
        }
      }
      if (accepted.length > 0) {
        userMotions.add(accepted, builtInIds);
        if (assignToEntryId) {
          motionSettings.setOverride(assignToEntryId, accepted[0]!.clipId);
        }
      }
      setErrors(refused);
    } catch {
      if (mountedRef.current) setErrors([t("motions.import_error")]);
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  return {
    importing,
    errors,
    runImport,
    clearErrors: () => setErrors([]),
  };
}
