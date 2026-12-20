/** The Listening page: its view, the entry, and the STT drafts it commits on close and teardown. */

import { createElement, createRef, type ReactNode } from "react";
import type { Logger } from "../../../../logger";
import type { BubbleDisplaySettingsStore } from "../../../../settings/appearance/bubble-display-settings";
import type { ApiKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import type { createReadingsSettings } from "../../../../settings/voice/readings-settings";
import type { createVadSettings } from "../../../../settings/voice/vad-settings";
import type { VoiceInputStatus } from "../../../../ui/chips/voice-input-status";
import { type PageView, pageStack } from "../page-view";
import type { KeyRowCommit } from "../sections/key-row/key-row";
import { ListeningPageView } from "./listening-page-view";
import type { SttServerDeps, SttServerHandle } from "./stt-server/stt-section";

type VadSettingsStore = ReturnType<typeof createVadSettings>;
type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

export interface ListeningPage extends PageView {
  /** Runs the STT server line. */
  entered(): void;
  /** Lands a dirty STT key draft and the dirty STT fields. */
  close(): void;
}

/** The voice input status and the VAD's barge-in, each as the on/off store a switch row follows. */
function switchStores(voiceStatus: VoiceInputStatus, vad: VadSettingsStore) {
  return {
    voiceInput: {
      get: () => ({ enabled: voiceStatus.get().state !== "idle" }),
      setEnabled: (on: boolean) => voiceStatus.set(on ? "listening" : "idle"),
      subscribe: voiceStatus.subscribe,
    },
    bargeIn: {
      get: () => ({ enabled: vad.current().bargeIn }),
      setEnabled: vad.setBargeIn,
      subscribe: vad.subscribe,
    },
  };
}

export function createListeningPage(
  deps: Omit<SttServerDeps, "sttKeySettings"> & {
    showVoiceInput: boolean;
    /** Optional Push to talk row rendered under Voice input. */
    pushToTalkRow?: () => ReactNode;
    voiceStatus: VoiceInputStatus;
    vad: VadSettingsStore;
    sttKeySettings: ApiKeySettingsStore;
    readingsSettings: ReadingsSettingsStore;
    bubbleDisplaySettings?: BubbleDisplaySettingsStore;
    log: Logger;
  },
): ListeningPage {
  const { voiceStatus, pushToTalkRow: _pushToTalkRow, ...view } = deps;
  const props = { ...view, ...switchStores(voiceStatus, deps.vad) };
  const sttKeyCommit = createRef<KeyRowCommit>();
  const stt = createRef<SttServerHandle>();
  return {
    view: () => pageStack(() => createElement(ListeningPageView, { ...props, sttKeyCommit, stt })),
    entered: () => stt.current?.entered(),
    close(): void {
      sttKeyCommit.current?.();
      stt.current?.commit();
    },
  };
}
