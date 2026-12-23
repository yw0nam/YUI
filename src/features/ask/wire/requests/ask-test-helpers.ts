/** A pet window's Ask window fed by the ask queue, the WebSocket session, Settings requests and Plugin requests, driven as the user would. */

import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { wireAskSession } from "../../../../app/turn/websocket/ask-session";
import type {
  PluginDecision,
  PluginOutcome,
  PluginRequest,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import type { WebSocketClient } from "../../../../io/chat/websocket/websocket-client";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import { createAskWindowView } from "../../ui/window/ask-window-view";
import { createAskQueue } from "./ask-queue";
import { createPluginRequest } from "./plugin-request";
import { createSettingsRequest, type SettingsDecision } from "./settings-request";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const SCREENSHOT: SettingsChange = {
  path: "privacy.screenshot",
  labelKey: "screenshot.label",
  from: false,
  to: true,
};

/** The open Ask window in `root`: shown, and not leaving. */
const OPEN = ".yui-ask-window:not([hidden], [inert])";

/** The card on the Ask window's shown page in `root`. */
export const shownCard = (root: ParentNode) =>
  root.querySelector<HTMLElement>(
    `${OPEN} .yui-ask-window__page:not([hidden]) .yui-ask-card:not([hidden])`,
  );

/** The shown card's text: an Ask's prompt blocks, or a Settings request's title and lines; null while none shows. */
export function shownText(root: ParentNode): string[] | null {
  const el = shownCard(root);
  const title = root.querySelector(`${OPEN} .yui-ask-window__title:not([hidden])`);
  if (!el || !title) return null;
  const prompt = title.querySelector(".yui-answer__prompt-body");
  const blocks = prompt
    ? [...prompt.children]
    : [title, ...el.querySelectorAll(".yui-settings-card__body :is(p, label)")];
  return blocks.map((b) => b.textContent ?? "");
}

/** The shown card's visible button labelled `label`. */
export const cardButton = (root: ParentNode, label: string) =>
  [...(shownCard(root)?.querySelectorAll<HTMLButtonElement>("button:not([hidden])") ?? [])].find(
    (b) => b.textContent === label,
  );

export function buildAskCard() {
  const mount = document.createElement("div");
  document.body.append(mount);
  const cards = createAskWindowView({
    mount,
    startDragging: vi.fn(),
    answerLocalAccess: vi.fn(),
  });
  let answer!: (answer: AskWindowAnswer) => boolean;
  const setAsks = vi.fn((frames: AskWindowFrame[]) => act(() => cards.set(frames, "Rin")));
  const asks = createAskQueue({
    surfaces: {
      setAsks,
      onAskAnswer: (cb) => {
        answer = cb;
        cards.onAnswer(cb);
      },
    },
  });
  const request = createSettingsRequest({ asks, name: () => "Rin" });
  const requestPlugin = createPluginRequest({ asks, name: () => "Rin" });
  let ask!: Parameters<WebSocketClient["onAsk"]>[0];
  let end!: Parameters<WebSocketClient["onAskEnd"]>[0];
  const sendAnswer = vi.fn(() => true);
  const stop = wireAskSession({
    socket: {
      onAsk: (cb) => {
        ask = cb;
        return () => {};
      },
      onAskEnd: (cb) => {
        end = cb;
        return () => {};
      },
      onState: () => () => {},
      sendAnswer,
    },
    asks,
  });
  const card = () => shownCard(mount);
  const choices = () =>
    [
      ...(card()?.querySelectorAll<HTMLButtonElement>(
        ".yui-answer__choices:not([hidden]) button",
      ) ?? []),
    ].filter((b) => !b.closest("[hidden]"));
  const button = (label: string) => cardButton(mount, label);
  const field = () =>
    [...(card()?.querySelectorAll<HTMLTextAreaElement>("textarea") ?? [])].find(
      (el) => !el.closest("[hidden]"),
    );
  return {
    card,
    asks,
    setAsks,
    sendAnswer,
    choices,
    button,
    field,
    shown: () => shownText(mount),
    /** On the Ask card: picks the choice whose label ends with `label` and sends it. */
    choose: (label: string) => {
      const choice = choices().find((b) => b.textContent?.endsWith(label));
      if (choice) act(() => void fireEvent.click(choice));
      const send = card()?.querySelector<HTMLButtonElement>(
        'button[data-variant="primary"], button[data-variant="danger"]',
      );
      if (send) act(() => void fireEvent.click(send));
    },
    /** Clicks the shown card's button labelled `label`. */
    click: (label: string) => {
      const el = button(label);
      if (el) act(() => void fireEvent.click(el));
    },
    /** Ticks the Settings request's checkboxes at these indexes. */
    check: (...indexes: number[]) => {
      const boxes = [...(card()?.querySelectorAll<HTMLInputElement>("[type=checkbox]") ?? [])];
      for (const i of indexes) {
        const box = boxes[i];
        if (box) act(() => void fireEvent.click(box));
      }
    },
    /** Opens the note with "Add a note" and types `text` into it. */
    note: (text: string) => {
      const open = button("Add a note");
      if (open) act(() => void fireEvent.click(open));
      const el = field();
      if (el) act(() => void fireEvent.input(el, { target: { value: text } }));
    },
    /** Presses Enter in the note field. */
    enter: (init: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      // jsdom drops keyCode from the init.
      if (init.keyCode !== undefined) Object.defineProperty(e, "keyCode", { value: init.keyCode });
      const el = field();
      if (el) act(() => void el.dispatchEvent(e));
    },
    /** An Answer or decision arriving from outside this card. */
    answer: (value: AskWindowAnswer) => answer(value),
    request: (changes: SettingsChange[], signal = new AbortController().signal, why?: string) => {
      const result: { value?: SettingsDecision } = {};
      void request({ changes, why }, signal).then((value) => {
        result.value = value;
      });
      return result;
    },
    /** Raises a Plugin request; `value` holds its decision and `settle` its outcome call once it resolves. */
    plug: (plugin: PluginRequest, signal = new AbortController().signal) => {
      const result: { value?: PluginDecision; settle?: (outcome: PluginOutcome) => void } = {};
      void requestPlugin(plugin, signal).then(({ decision, settle }) => {
        result.value = decision;
        result.settle = settle;
      });
      return result;
    },
    /** The frames the Ask window shows now, oldest first. */
    frames: () => setAsks.mock.lastCall?.[0] ?? [],
    push: (frame: AskFrame) => ask(frame),
    end: (id: string) => end(id),
    dispose: () => {
      stop();
      asks.dispose();
      act(() => cards.dispose());
    },
  };
}
