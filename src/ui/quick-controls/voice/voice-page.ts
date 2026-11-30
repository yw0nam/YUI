/** The Voice page: its view, what the panel's open redraws, the entry, the drafts it commits, and the audition its close stops. */

import { createElement, createRef } from "react";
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

export function createVoicePage(
  deps: Omit<VoicePageViewProps, "speaker" | "server" | "revision"> &
    Omit<VoicePageViewProps["speaker"], "audition" | "log" | "revision"> & {
      server: Omit<VoiceServerDeps, "log" | "isOpen">;
    },
): VoicePage {
  const { rows, fillerSettings, log, server, ...speaker } = deps;
  const audition = createAudition();
  const handle = createRef<VoiceServerHandle>();
  const props = {
    rows,
    fillerSettings,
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
