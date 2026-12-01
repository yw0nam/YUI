/** The Ask slot's three cards: the queue's head shows on the card of its kind, and the others hide. */

import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { createPluginRequestCard } from "../plugin-request/plugin-request-card";
import { createSettingsRequestCard } from "../settings-request/settings-request-card";
import { createAskCard } from "./ask-card";

export function createSlotCards(deps: { mount: HTMLElement }): {
  set(frames: AskSlotFrame[]): void;
  onAnswer(cb: (answer: AskSlotAnswer) => boolean): void;
  dispose(): void;
} {
  const askCard = createAskCard(deps);
  const settingsCard = createSettingsRequestCard(deps);
  const pluginCard = createPluginRequestCard(deps);
  return {
    set(frames) {
      const head = frames[0];
      askCard.set(head?.type === "ask" ? [head] : []);
      settingsCard.set(head?.type === "settings_request" ? head : undefined);
      pluginCard.set(head?.type === "plugin_request" ? head : undefined);
    },
    onAnswer(cb) {
      askCard.onAnswer(cb);
      settingsCard.onDecision(cb);
      pluginCard.onDecision(cb);
    },
    dispose() {
      askCard.dispose();
      settingsCard.dispose();
      pluginCard.dispose();
    },
  };
}
