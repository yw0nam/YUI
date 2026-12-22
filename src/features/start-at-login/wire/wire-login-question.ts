/** Asks once per device whether to start YUI at login, after a line has left her speech bubble. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import type { Os } from "../../../tauri-env";
import { t } from "../../../ui/i18n";
import type { LoginItem } from "../io/login-item";

interface LoginQuestionDeps {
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
  loginItem: Pick<LoginItem, "read" | "set">;
  os: Os;
  hintSeen(): boolean;
  asked(): boolean;
  markAsked(): void;
  /** No turn runs, no speech is owed, and no hold keeps her quiet. */
  isFree(): boolean;
  /** Her chat shows on her own bubble, not in the message window or the unified window. */
  isChatOnBubble(): boolean;
  openSettings(page: "general"): void;
}

/** A hide reports before it fades and drops its buttons, and before a pressed guide submits its turn. */
const WAIT_AFTER_HIDE_MS = 1000;

export function wireLoginQuestion(deps: LoginQuestionDeps): { dispose(): void } {
  const { surfaces, loginItem } = deps;
  const system = deps.os === "windows" ? "win" : "mac";
  // What shows once the bubble has been gone for the wait: the question, or a refusal that met her own line.
  let next: (() => void) | null = () => void ask();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Something other than this module's own lines is on the bubble.
  let taken = false;
  const canShow = (): boolean => !taken && deps.isFree() && deps.isChatOnBubble();

  const stopListening = surfaces.onShown((shown) => {
    taken = shown;
    clearTimeout(timer);
    if (shown) return;
    timer = setTimeout(() => {
      if (canShow()) next?.();
    }, WAIT_AFTER_HIDE_MS);
  });

  const say = (key: string, actions: readonly SpeechAction[] = []): void => {
    next = null;
    surfaces.beginSpeech();
    surfaces.pushSpeech(t(key));
    surfaces.endSpeech();
    if (actions.length > 0) surfaces.showSpeechActions(actions);
    taken = false;
  };

  const sayRefused = (): void =>
    say(`start_at_login.refused_on_${system}`, [
      {
        label: t("start_at_login.open_settings"),
        onClick: () => {
          deps.openSettings("general");
          surfaces.hideSpeech();
        },
      },
    ]);

  let answering = false;
  const answerYes = async (): Promise<void> => {
    if (answering) return;
    answering = true;
    const state = await loginItem.set(true).catch(() => "refused" as const);
    answering = false;
    next = null;
    if (state !== "on") {
      if (canShow()) sayRefused();
      else next = sayRefused;
    } else if (canShow()) say(`start_at_login.done_${system}`);
  };
  const answerNo = (): void => {
    if (answering) return;
    next = null;
    surfaces.hideSpeech();
  };

  const ask = async (): Promise<void> => {
    if (!deps.hintSeen() || deps.asked()) return;
    if ((await loginItem.read()) !== "off") return;
    // Another read may have asked meanwhile.
    if (deps.asked() || !canShow()) return;
    deps.markAsked();
    say(`start_at_login.question_${system}`, [
      { label: t("start_at_login.yes"), onClick: () => void answerYes() },
      { label: t("start_at_login.no"), onClick: answerNo },
    ]);
  };

  return {
    dispose() {
      stopListening();
      clearTimeout(timer);
      // Keeps a read or an answer still pending off the disposed bubble.
      taken = true;
    },
  };
}
