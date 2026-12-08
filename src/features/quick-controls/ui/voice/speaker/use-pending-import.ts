/** The two-phase import: the pick stages a copy, a naming row names it, Enter uploads it and Esc discards it. */

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { voiceIdFromName } from "../../../../../io/assets/safe-id";
import { VoiceUploadError } from "../../../../../io/voice/voices/tts-voices";
import type {
  PickedVoiceImport,
  VoiceImportDetails,
} from "../../../../../io/voice/voices/voice-import-flow";
import type { SubscribeFileDrop } from "../../../../../io/window/file-drop/file-drop";
import type { Logger } from "../../../../../logger";
import { t } from "../../../../../ui/i18n";

export function usePendingImport(deps: {
  /** Stages the picked file's copy; null on cancel at the OS picker. */
  pickImport: (dropped?: boolean) => Promise<PickedVoiceImport | null>;
  /** Uploads the staged copy under the typed name, then adds the option and selects it. */
  commitImport: (stagedId: string, name: string, details?: VoiceImportDetails) => Promise<void>;
  /** An id the import may not take: the naming row warns and Enter keeps it open. */
  isImportBlocked: (id: string) => boolean;
  /** Whether a listed option already holds this id: the naming row warns of the overwrite. */
  hasId: (id: string) => boolean;
  subscribeFileDrop?: SubscribeFileDrop;
  log: Logger;
  /** Redraws the list around each step, as any list redraw does. */
  repaint: () => void;
}) {
  const { pickImport, commitImport, isImportBlocked, hasId, log } = deps;
  const [state, setState] = useState<{
    pending: PickedVoiceImport | null;
    committing: boolean;
    importError: string | null;
  }>({ pending: null, committing: false, importError: null });
  const pending = useRef<PickedVoiceImport | null>(null);
  const picking = useRef(false);
  const committing = useRef(false);
  const disposed = useRef(false);

  // Remove the staged copy; a failure surfaces as a warning, never into UI code.
  const discardStaged = useCallback(
    (staged: PickedVoiceImport): void => {
      void staged
        .discard()
        .catch((e) => log.warn(`voice_import_discard_failed`, { error: String(e) }));
    },
    [log],
  );

  // A pick that resolves after the list is gone is discarded, and so is a naming row left open.
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      if (pending.current === null) return;
      const staged = pending.current;
      pending.current = null;
      discardStaged(staged);
    };
  }, [discardStaged]);

  async function start(dropped = false): Promise<void> {
    // One picker at a time.
    if (committing.current || picking.current || pending.current !== null) return;
    picking.current = true;
    setState((s) => ({ ...s, importError: null }));
    try {
      const picked = dropped ? await pickImport(true) : await pickImport();
      if (picked === null) return;
      if (disposed.current) {
        discardStaged(picked);
        return;
      }
      pending.current = picked;
      deps.repaint();
      setState((s) => ({ ...s, pending: picked }));
    } catch (err) {
      setState((s) => ({ ...s, importError: t("speaker.import_error") }));
      log.error(`voice_import_failed`, { error: String(err) });
    } finally {
      picking.current = false;
    }
  }

  const receiveDrop = useEffectEvent(() => {
    void start(true);
  });
  const subscribe = deps.subscribeFileDrop;
  useEffect(() => {
    if (!subscribe) return;
    let active = true;
    const subscription = subscribe((event) => {
      if (active && event.type === "drop") receiveDrop();
    }).catch((error: unknown) => log.warn("voice_drop_unavailable", { error: String(error) }));
    return () => {
      active = false;
      void subscription.then((off) => off?.());
    };
  }, [subscribe, log]);

  function cancel(): void {
    if (pending.current === null) return;
    const staged = pending.current;
    pending.current = null;
    deps.repaint();
    setState((s) => ({ ...s, pending: null }));
    discardStaged(staged);
  }

  /** Whether the name was taken; a blocked id keeps the naming row open. */
  function commit(name: string, details?: VoiceImportDetails): boolean {
    if (committing.current || pending.current === null) return true;
    const staged = pending.current;
    const id = (staged.importIdFromName ?? voiceIdFromName)(name);
    if ((staged.isIdBlocked ?? isImportBlocked)(id)) return false;
    // Cleared before the render: a blur fired by the row's removal finds nothing to commit again.
    pending.current = null;
    committing.current = true;
    deps.repaint();
    setState({ pending: null, committing: true, importError: null });
    void (async () => {
      try {
        if (details) await commitImport(staged.stagedId, name, details);
        else await commitImport(staged.stagedId, name);
      } catch (err) {
        const message = err instanceof VoiceUploadError && err.serverMessage;
        setState((s) => ({ ...s, importError: message || t("speaker.import_error") }));
        log.error(`voice_import_failed`, { error: String(err) });
      } finally {
        committing.current = false;
        deps.repaint();
        setState((s) => ({ ...s, committing: false }));
      }
    })();
    return true;
  }

  // A name whose id matches a listed one replaces that clip, and the seed is the filename: warn live.
  function warnFor(name: string): string | null {
    const id = (pending.current?.importIdFromName ?? voiceIdFromName)(name);
    if ((pending.current?.isIdBlocked ?? isImportBlocked)(id))
      return t(`speaker.import_taken_warn`);
    return hasId(id) ? t(`speaker.import_overwrite_warn`) : null;
  }

  return { ...state, start, cancel, commit, warnFor };
}
