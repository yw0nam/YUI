/** Asks once per device whether to remember open windows, after a line has left her speech bubble. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import { t } from "../../../ui/i18n";
import { createWaitAfterHide } from "../../../ui/notices/wait-after-hide";
import { NOTICING_FOCUS, NOTICING_PAGE } from "../ui/noticing-page";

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
  openSettings(page: typeof NOTICING_PAGE, focus: typeof NOTICING_FOCUS): void;
}

export function wireNoticingQuestion(deps: NoticingQuestionDeps): { dispose(): void } {
  const { surfaces } = deps;
  // Whether the login question holds this start: not answered before and the system reports off.
  const loginShows = deps.loginAskedBefore
    ? Promise.resolve(false)
    : deps.loginItem.read().then(
        (state) => state === "off",
        () => false,
      );
  let next: (() => void) | null = () => void ask();
  const wait = createWaitAfterHide({
    surfaces,
    mayShow: () => deps.isFree() && deps.isChatOnBubble(),
    ready: () => next?.(),
  });

  const say = (text: string, actions: readonly SpeechAction[] = []): void => {
    next = null;
    surfaces.beginSpeech();
    surfaces.pushSpeech(text);
    surfaces.endSpeech();
    if (actions.length > 0) surfaces.showSpeechActions(actions);
    wait.spoke();
  };

  const ask = async (): Promise<void> => {
    if (deps.asked() || deps.noticingOn()) return;
    if (await loginShows) return;
    // Another read may have asked meanwhile.
    if (next === null || !wait.canShow() || deps.asked() || deps.noticingOn()) return;
    deps.markAsked();
    say(`${t("noticing.ask")}\n${t("noticing.ask_note")}`, [
      {
        label: t("noticing.ask_go"),
        onClick: () => {
          deps.openSettings(NOTICING_PAGE, NOTICING_FOCUS);
          surfaces.hideSpeech();
        },
      },
      { label: t("noticing.ask_no"), onClick: () => say(t("noticing.ask_later")) },
    ]);
  };

  return { dispose: wait.dispose };
}
