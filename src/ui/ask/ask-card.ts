/** Renders the oldest supplied Ask: its prompt and countdown in the head it is given, its choices and draft in its mount; the session owns when it closes. */

import "./ask-card.css";
import type { AskAnswer, AskFrame } from "../../io/chat/push/push-frames";
import { t } from "../i18n";
import { markClipped } from "../scroll-fade/scroll-fade";
import { type AnswerArea, createAnswerArea, type Draft } from "./answer-area";
import type { CardHead } from "./card-head";
import { countdown } from "./countdown";

export interface AskCard {
  /** Keeps DOM, focus and draft for an unchanged head; head changes, local failures and post-answer replay re-render it. */
  set(frames: AskFrame[]): void;
  /** Appends an Answer handler; the first handler supplies the send result. */
  onAnswer(cb: (answer: AskAnswer) => boolean): void;
  /** Toggles the shown Ask's choice at `index`, as its number key does. */
  pick(index: number): void;
  /** Sends the shown Ask's pick and text, as Send does. */
  send(): void;
  dispose(): void;
}

export function createAskCard(deps: { mount: HTMLElement; head: CardHead }): AskCard {
  const answerHandlers: Array<(answer: AskAnswer) => boolean> = [];
  let head: AskFrame | undefined;
  let answered = false;
  let area: AnswerArea | null = null;
  let shownId: string | null = null;
  let draft: Draft = { picks: [], text: "" };
  let stopCountdown = (): void => {};

  const el = document.createElement("section");
  el.className = "yui-ask-card";
  el.hidden = true;
  const { title: prompt, time: timer } = deps.head;
  deps.mount.append(el);

  function render(error: string | null = null): void {
    stopCountdown();
    answered = false;
    const frame = head;
    el.hidden = !frame;
    if (!frame) {
      el.replaceChildren();
      prompt.replaceChildren();
      area = null;
      shownId = null;
      return;
    }
    if (frame.ask.ask_id !== shownId) draft = { picks: [], text: "" };
    shownId = frame.ask.ask_id;
    el.setAttribute("aria-label", t("ask.label"));
    area = createAnswerArea({
      ask: frame.ask,
      draft,
      error,
      sending: false,
      onDraft: (next) => {
        draft = next;
      },
      onSend: (answer) => {
        answered = true;
        const [sent] = answerHandlers.map((cb) => cb({ ask_id: frame.ask.ask_id, ...answer }));
        if (!sent) render(t("ask.not_sent"));
      },
      prompt,
    });
    el.replaceChildren(area.el);
    stopCountdown = countdown(timer, frame.expires_at, cue);
    if (frame.expires_at === undefined) cue();
  }

  // The prompt marks itself while more of it sits below; a render, a scroll and each tick of a deadline re-measure it.
  function cue(): void {
    markClipped(prompt);
  }
  prompt.addEventListener("scroll", cue);

  return {
    set(frames) {
      const next = frames[0];
      if (!answered && JSON.stringify(head) === JSON.stringify(next)) return;
      head = next;
      render();
    },
    onAnswer(cb) {
      answerHandlers.push(cb);
    },
    pick: (index) => area?.pick(index),
    send: () => area?.send(),
    dispose() {
      stopCountdown();
      prompt.removeEventListener("scroll", cue);
      el.remove();
    },
  };
}
