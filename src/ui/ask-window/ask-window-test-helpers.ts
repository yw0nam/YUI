/** The Ask window's view built in jsdom and driven as the user would, with React Testing Library. */

import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import type { AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { type AskWindowView, createAskWindowView } from "./ask-window-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const views: AskWindowView[] = [];

/** Disposes every view built since the last call, then clears the page; each test file runs it in `afterEach`. */
export function disposeAskWindows(): void {
  act(() => {
    for (const view of views.splice(0)) view.dispose();
  });
  document.body.innerHTML = "";
}

/** A view in its own mount showing `frames` under `name`, whose Answer handler returns `sent`. */
export function buildAskWindow(frames: AskSlotFrame[] = [], { name = "Rin", sent = true } = {}) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const view = createAskWindowView({ mount });
  views.push(view);
  const answers = vi.fn(() => sent);
  const later = vi.fn();
  const dismissed = vi.fn();
  view.onAnswer(answers);
  view.onLater(later);
  view.onDismiss(dismissed);
  const set = (next: AskSlotFrame[]) => act(() => view.set(next, name));
  if (frames.length) set(frames);
  const root = () => mount.querySelector<HTMLElement>(".yui-ask-window")!;
  const page = () => mount.querySelector<HTMLElement>(".yui-ask-window__page:not([hidden])");
  /** The card on the shown page while the window is open: shown and not leaving. */
  const card = () =>
    mount.querySelector<HTMLElement>(
      ".yui-ask-window:not([hidden], [inert]) .yui-ask-window__page:not([hidden]) .yui-ask-card",
    );
  const title = () =>
    mount.querySelector<HTMLElement>(".yui-ask-window__head .yui-ask-window__title:not([hidden])");
  const timer = () =>
    mount.querySelector<HTMLElement>(
      ".yui-ask-window__time-row .yui-ask-window__time-slot:not([hidden]) > [role=timer]",
    );
  const buttons = () => [...(page()?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
  const button = (label: string) => buttons().find((b) => b.textContent === label);
  const choices = () => [
    ...(page()?.querySelectorAll<HTMLButtonElement>(".yui-answer__choices button") ?? []),
  ];
  const send = () => page()?.querySelector<HTMLButtonElement>(".yui-answer__send") ?? null;
  const field = () => page()?.querySelector<HTMLTextAreaElement>("textarea") ?? null;
  const arrow = (go: "prev" | "next") =>
    mount.querySelector<HTMLButtonElement>(`.yui-ask-window__arrow[data-go="${go}"]`)!;
  const pager = () => mount.querySelector<HTMLElement>(".yui-ask-window__pager");
  return {
    mount,
    view,
    answers,
    later,
    dismissed,
    set,
    root,
    page,
    card,
    title,
    timer,
    button,
    choices,
    send,
    field,
    arrow,
    /** The shown card's title in the head: a request's title or an Ask's prompt; null while the window is not open. */
    prompt: () => (card() ? (title()?.textContent ?? null) : null),
    /** The pager's count, or null while it hides. */
    count: () =>
      pager()?.hidden === false
        ? (mount.querySelector(".yui-ask-window__count")?.textContent ?? "")
        : null,
    entered: () => root().classList.contains("is-entered"),
    enter: (side: "left" | "right") => act(() => view.enter(side)),
    click: (el: Element | null | undefined) => {
      if (el) act(() => void fireEvent.click(el));
    },
    /** Types `value` into the shown page's text field, or into `el`. */
    type: (value: string, el: HTMLElement | null = field()) => {
      if (el) act(() => void fireEvent.input(el, { target: { value } }));
    },
    /** Picks the choice at `index` and sends, as the user does with the mouse. */
    answer: (index: number) => {
      act(() => void fireEvent.click(choices()[index]!));
      act(() => void fireEvent.click(send()!));
    },
    key: (key: string, target: Element = document.body, init: KeyboardEventInit = {}) =>
      act(() => void fireEvent.keyDown(target, { key, ...init })),
    advance: (ms: number) => act(() => void vi.advanceTimersByTime(ms)),
  };
}

export type AskWindowHarness = ReturnType<typeof buildAskWindow>;
