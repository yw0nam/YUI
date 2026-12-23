/** Asks once per device whether to remember open windows, after a line has left her speech bubble. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";

interface NoticingQuestionDeps {
  surfaces: {
    /** Calls back true when her own bubble shows something, false when it hides. */
    onShown(cb: (shown: boolean) => void): () => void;
    /** Whether her own bubble is on the screen now, also with a reply or the Backlog reopened, which onShown does not report. */
    isOnScreen(): boolean;
    beginSpeech(): void;
    pushSpeech(text: string): void;
    endSpeech(): void;
    showSpeechActions(actions: readonly SpeechAction[]): void;
    hideSpeech(): void;
  };
  /** Whether the login question was answered on an earlier start. */
  loginAskedBefore: boolean;
  /** The system's start-at-login state; the login question shows only while it is "off". */
  loginItem: { read(): Promise<string> };
  /** Whether remembering is switched on already. */
  noticingOn(): boolean;
  asked(): boolean;
  markAsked(): void;
  /** No turn runs, no speech is owed, and no hold keeps her quiet. */
  isFree(): boolean;
  /** Her chat shows on her own bubble, not in the message window or the unified window. */
  isChatOnBubble(): boolean;
  openSettings(page: "react"): void;
}

export function wireNoticingQuestion(_deps: NoticingQuestionDeps): { dispose(): void } {
  return { dispose() {} };
}
