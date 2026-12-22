/** One quiet line after the controls hint says where the Things to do list lives, once per device. */

import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import { t } from "../../../ui/i18n";
import { formatAccel } from "../../../ui/input/format-accel";
import { escapeMarkdown } from "../../../ui/notices/first-run-hint";
import { createWaitAfterHide } from "../../../ui/notices/wait-after-hide";

interface ThingsPointerDeps {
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
    summonInput(): void;
  };
  hotkey: string;
  isMac: boolean;
  hintSeen(): boolean;
  seen(): boolean;
  markSeen(): void;
  chatConfigured(): boolean;
  /** No turn runs, no speech is owed, and no hold keeps her quiet. */
  isFree(): boolean;
  /** Her chat shows on her own bubble, not in the message window or the unified window. */
  isChatOnBubble(): boolean;
  openList(): void;
}

export function wireThingsPointer(deps: ThingsPointerDeps): { dispose(): void } {
  const wait = createWaitAfterHide({
    surfaces: deps.surfaces,
    mayShow: () =>
      deps.hintSeen() &&
      !deps.seen() &&
      deps.chatConfigured() &&
      deps.isFree() &&
      deps.isChatOnBubble(),
    ready: () => show(),
  });

  const show = (): void => {
    const formatted = formatAccel(deps.hotkey, deps.isMac);
    const name = t("things.name");
    const text = formatted
      ? t("things.pointer", { hotkey: escapeMarkdown(formatted), name })
      : t("things.pointer_no_hotkey", { name });
    deps.markSeen();
    deps.surfaces.beginSpeech();
    deps.surfaces.pushSpeech(text);
    deps.surfaces.endSpeech();
    deps.surfaces.showSpeechActions([
      {
        label: t("things.pointer_open"),
        onClick: () => {
          deps.surfaces.hideSpeech();
          deps.surfaces.summonInput();
          deps.openList();
        },
      },
      { label: t("things.pointer_later"), onClick: () => deps.surfaces.hideSpeech() },
    ]);
    wait.spoke();
  };

  return { dispose: wait.dispose };
}
