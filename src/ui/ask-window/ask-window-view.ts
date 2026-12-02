/** The Ask window's page: the cards waiting for the user's answer, one at a time, with a pager. */

import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";

export interface AskWindowView {
  set(frames: AskSlotFrame[], name: string): void;
  onAnswer(cb: (answer: AskSlotAnswer) => boolean): void;
  onLater(cb: () => void): void;
  onDismiss(cb: (id: string) => void): void;
  dispose(): void;
}

export function createAskWindowView(_: { mount: HTMLElement }): AskWindowView {
  return { set() {}, onAnswer() {}, onLater() {}, onDismiss() {}, dispose() {} };
}
