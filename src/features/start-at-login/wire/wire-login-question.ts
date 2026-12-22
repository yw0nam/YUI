/** Asks once per device whether to start YUI at login, after a line has left her speech bubble. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import type { Os } from "../../../tauri-env";
import type { LoginItem } from "../io/login-item";

interface LoginQuestionDeps {
  surfaces: {
    /** Calls back true when her own bubble shows something, false when it hides. */
    onShown(cb: (shown: boolean) => void): () => void;
    beginSpeech(): void;
    pushSpeech(text: string): void;
    endSpeech(): void;
    showSpeechActions(actions: readonly SpeechAction[]): void;
    hideSpeech(): void;
  };
  loginItem: Pick<LoginItem, "read" | "set">;
  os: Os;
  hintSeen(): boolean;
  asked(): boolean;
  markAsked(): void;
  /** No turn runs and no speech is owed. */
  isFree(): boolean;
  /** Her chat is in the message window, so a notice would show there and not on her bubble. */
  isPoppedOut(): boolean;
  openSettings(page: "general"): void;
}

export function wireLoginQuestion(_deps: LoginQuestionDeps): { dispose(): void } {
  return { dispose() {} };
}
