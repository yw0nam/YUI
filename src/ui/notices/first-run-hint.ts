/**
 * maybeShowFirstRunHint — onboarding hint through the existing speech bubble.
 * Fires right after the character becomes visible, and after the First conversation greeting.
 *
 * Configured: the controls hint, once — the seen flag commits on show, not on fade
 * (so a preempting backend speech never resurfaces it).
 * Unconfigured: setup guidance instead, on every boot and regardless of the seen
 * flag, since an address can be cleared long after the hint was first shown.
 */

import type { SpeechAction } from "../../io/bridge/message/message-remote";
import type { SettingsTab } from "../../settings/panels/settings-tabs";
import { formatAccel } from "../input/format-accel";

type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export interface FirstRunHintDeps {
  seen(): boolean;
  markSeen(): void;
  surfaces: {
    beginSpeech(): void;
    pushSpeech(t: string): void;
    endSpeech(): void;
    showSpeechActions(actions: readonly SpeechAction[]): void;
    hideSpeech(): void;
  };
  hotkey: string;
  isMac: boolean;
  /** Whether a chat backend address is set. False switches the hint to setup guidance. */
  chatConfigured: boolean;
  /** Opens the settings panel; the setup hint's button lands on Connection. */
  openSettings(tab: SettingsTab): void;
  t: TranslateFn;
}

const MARKDOWN_SPECIAL = /([\\`*_{}[\]()#+\-.!|~>])/g;

/** pushSpeech renders markdown; summon_global is arbitrary config text, not markdown. */
export function escapeMarkdown(s: string): string {
  return s.replace(MARKDOWN_SPECIAL, "\\$1");
}

export function maybeShowFirstRunHint(deps: FirstRunHintDeps): boolean {
  let text: string;
  if (deps.chatConfigured) {
    if (deps.seen()) return false;
    const formatted = formatAccel(deps.hotkey, deps.isMac);
    text = formatted
      ? deps.t("hint.first_run", { hotkey: escapeMarkdown(formatted) })
      : deps.t("hint.first_run_no_hotkey");
  } else {
    text = deps.t("hint.setup_backend");
  }

  deps.surfaces.beginSpeech();
  deps.surfaces.pushSpeech(text);
  deps.surfaces.endSpeech();
  if (!deps.chatConfigured) {
    deps.surfaces.showSpeechActions([
      {
        label: deps.t("hint.setup_action"),
        onClick: () => {
          deps.openSettings("connection");
          deps.surfaces.hideSpeech();
        },
      },
    ]);
  }
  if (deps.chatConfigured) deps.markSeen();
  return true;
}
