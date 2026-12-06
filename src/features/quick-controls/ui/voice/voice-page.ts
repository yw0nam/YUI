/** The Voice page: its view, what the panel's open redraws, the entry, the drafts it commits, and the audition its close stops. */

import { createElement, createRef } from "react";
import type { MessageWindowSettingsStore } from "../../../../settings/panels/message-window-settings";
import type { UnifiedShown } from "../../../../settings/unified/unified-shown";
import { isTauri } from "../../../../tauri-env";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import type { VoiceServerDeps, VoiceServerHandle } from "./server/voice-server-section";
import { createAudition } from "./speaker/audition";
import { VoicePageView, type VoicePageViewProps } from "./voice-page-view";

export interface VoicePage extends PageView {
  /** Re-reads every source and drops an armed remove. */
  refresh(): void;
  /** Runs the server line. */
  entered(): void;
  /** Lands the TTS key draft and the dirty TTS fields, then stops the audition. */
  close(): void;
}

/** The message-window row: on is the popped mode, locked off while the unified chat window shows. */
function messageWindowRow(
  settings: MessageWindowSettingsStore | undefined,
  unifiedShown: UnifiedShown | undefined,
): VoicePageViewProps["messageWindow"] {
  // The browser dev build has one window, so there is nothing to pop the surfaces into.
  if (!settings || !isTauri()) return undefined;
  return {
    store: {
      get: () => ({ enabled: settings.get().mode === "popped" }),
      setEnabled: (on) => settings.setMode(on ? "popped" : "docked"),
      subscribe: settings.subscribe,
    },
    lock: unifiedShown && {
      reasonKey: "message_window.locked_unified",
      get: unifiedShown.get,
      subscribe: (cb) => unifiedShown.subscribe(() => cb()),
    },
  };
}

export function createVoicePage(
  deps: Omit<VoicePageViewProps, "messageWindow" | "speaker" | "server" | "revision"> &
    Omit<VoicePageViewProps["speaker"], "audition" | "log" | "revision"> & {
      server: Omit<VoiceServerDeps, "log" | "isOpen">;
      /** Docked/popped message-window mode store. If absent, that row won't render. */
      messageWindowSettings?: MessageWindowSettingsStore;
      /** Whether the unified chat window shows; the message window row is locked off meanwhile. */
      unifiedShown?: UnifiedShown;
    },
): VoicePage {
  const {
    fillerSettings,
    ttsParamsSettings,
    messageWindowSettings,
    unifiedShown,
    log,
    server,
    ...speaker
  } = deps;
  const audition = createAudition();
  const handle = createRef<VoiceServerHandle>();
  const props = {
    fillerSettings,
    ttsParamsSettings,
    messageWindow: messageWindowRow(messageWindowSettings, unifiedShown),
    log,
    speaker: { ...speaker, log, audition },
    server: { ...server, log, isOpen: speaker.isOpen, handle },
  };
  const revision = createPageRevision();
  return {
    view: () =>
      pageStack((n) => createElement(VoicePageView, { ...props, revision: n }), { revision }),
    refresh: revision.bump,
    entered: () => handle.current?.entered(),
    close(): void {
      handle.current?.commit();
      audition.stop();
    },
  };
}
