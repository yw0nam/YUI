/** The Listening page: its view, the entry, and the STT drafts it commits on close and teardown. */

import { createElement } from "react";
import type { Logger } from "../../../logger";
import type { ApiKeySettingsStore } from "../../../settings/backend/api-key-settings";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { createReadingsSettings } from "../../../settings/voice/readings-settings";
import type { createVadSettings } from "../../../settings/voice/vad-settings";
import type { VoiceInputStatus } from "../../chips/voice-input-status";
import { type PageView, pageStack } from "../page-view";
import type { KeyRowCommit } from "../sections/key-row/key-row";
import { ListeningPageView } from "./listening-page-view";
import type { SttServerDeps, SttServerHandle } from "./stt-server/stt-section";

type VadSettingsStore = ReturnType<typeof createVadSettings>;
type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

export interface ListeningPage extends PageView {
  /** The page was entered (the panel opened on it, or its rail item was selected): the STT server line runs. */
  entered(): void;
  /** Lands a dirty STT key draft and the dirty STT fields. */
  commit(): void;
  /** The close hook: commits. */
  close(): void;
}

export function createListeningPage(
  deps: Omit<SttServerDeps, "sttKeySettings"> & {
    showVoiceInput: boolean;
    voiceStatus: VoiceInputStatus;
    vad: VadSettingsStore;
    sttKeySettings: ApiKeySettingsStore;
    readingsSettings: ReadingsSettingsStore;
    bubblePersistSettings?: FlagSettingsStore;
    log: Logger;
  },
): ListeningPage {
  const sttKeyCommit: KeyRowCommit = { current: null };
  const stt: SttServerHandle = { current: null };
  function commit(): void {
    sttKeyCommit.current?.();
    stt.current?.commit();
  }
  return {
    view: () => pageStack(() => createElement(ListeningPageView, { ...deps, sttKeyCommit, stt })),
    entered: () => stt.current?.entered(),
    commit,
    close: commit,
  };
}
