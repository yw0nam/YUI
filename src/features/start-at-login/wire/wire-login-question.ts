/** Asks once per device whether to start YUI at login, after a line has left her speech bubble. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import type { Os } from "../../../tauri-env";
import { t } from "../../../ui/i18n";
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

/** A hide reports before it fades and drops its buttons, and before a pressed guide submits its turn. */
const WAIT_AFTER_HIDE_MS = 1000;

export function wireLoginQuestion(deps: LoginQuestionDeps): { dispose(): void } {
  const { surfaces, loginItem } = deps;
  const system = deps.os === "windows" ? "win" : "mac";
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Moves on whenever the bubble shows or hides, so a read begun before that is dropped.
  let wait = 0;
  const canShow = (): boolean => deps.isFree() && !deps.isPoppedOut();

  const say = (key: string): void => {
    surfaces.beginSpeech();
    surfaces.pushSpeech(t(key));
    surfaces.endSpeech();
  };

  let answering = false;
  const answerYes = async (): Promise<void> => {
    if (answering) return;
    answering = true;
    const state = await loginItem.set(true).catch(() => "refused" as const);
    answering = false;
    // Her own line has the bubble by now; Settings shows the result.
    if (!canShow()) return;
    if (state === "on") {
      say(`start_at_login.done_${system}`);
      return;
    }
    say(`start_at_login.refused_on_${system}`);
    surfaces.showSpeechActions([
      {
        label: t("start_at_login.open_settings"),
        onClick: () => {
          deps.openSettings("general");
          surfaces.hideSpeech();
        },
      },
    ]);
  };
  const answerNo = (): void => {
    if (!answering) surfaces.hideSpeech();
  };

  const ask = async (): Promise<void> => {
    const asking = wait;
    if (!canShow() || (await loginItem.read()) !== "off") return;
    if (asking !== wait || !canShow()) return;
    stopListening();
    deps.markAsked();
    say(`start_at_login.question_${system}`);
    surfaces.showSpeechActions([
      { label: t("start_at_login.yes"), onClick: () => void answerYes() },
      { label: t("start_at_login.no"), onClick: answerNo },
    ]);
  };

  const stopWaiting = (): void => {
    clearTimeout(timer);
    wait++;
  };
  const stopListening = surfaces.onShown((shown) => {
    stopWaiting();
    if (shown || !deps.hintSeen() || deps.asked()) return;
    timer = setTimeout(() => void ask(), WAIT_AFTER_HIDE_MS);
  });

  return {
    dispose() {
      stopListening();
      stopWaiting();
    },
  };
}
