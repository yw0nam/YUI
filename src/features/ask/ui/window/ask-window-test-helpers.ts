/** The Ask window's view built in jsdom and driven as the user would, with React Testing Library. */

import { act, fireEvent, within } from "@testing-library/react";
import { vi } from "vitest";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { LocalAccessAnswerPort } from "../local-access-request/local-access-request-card";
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
export function buildAskWindow(frames: AskWindowFrame[] = [], { name = "Rin", sent = true } = {}) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const startDragging = vi.fn<() => void>();
  const localAccessAnswers = vi.fn<LocalAccessAnswerPort>();
  const view = createAskWindowView({ mount, startDragging, answerLocalAccess: localAccessAnswers });
  views.push(view);
  const answers = vi.fn(() => sent);
  const later = vi.fn();
  const dismissed = vi.fn();
  view.onAnswer(answers);
  view.onLater(later);
  view.onDismiss(dismissed);
  const set = (next: AskWindowFrame[]) => act(() => view.set(next, name));
  if (frames.length) set(frames);
  const screen = within(mount);
  const root = () => mount.querySelector<HTMLElement>(".yui-ask-window")!;
  /** The window while it is open: shown, and not leaving. */
  const open = () => {
    const dialog = screen.queryByRole("dialog");
    return dialog && !dialog.hasAttribute("inert") ? dialog : null;
  };
  /** The card on the shown page while the window is open; hidden pages are out of the accessibility tree. */
  const card = () => {
    const dialog = open();
    return dialog ? (within(dialog).queryAllByRole("region")[0] ?? null) : null;
  };
  // A request's title has no role of its own, so the head's shown title is found by its class.
  const title = () =>
    mount.querySelector<HTMLElement>(".yui-ask-window__head .yui-ask-window__title:not([hidden])");
  const button = (name: string | RegExp) =>
    screen.queryByRole<HTMLButtonElement>("button", { name });
  const choices = () => {
    const group = [
      ...mount.querySelectorAll<HTMLElement>(".yui-answer__choices:not([hidden])"),
    ].find((el) => !el.closest("[hidden]"));
    return group ? within(group).getAllByRole<HTMLButtonElement>("button") : [];
  };
  const field = () => screen.queryByRole<HTMLTextAreaElement>("textbox");
  const pager = () => mount.querySelector<HTMLElement>(".yui-ask-window__pager");
  const click = (el: Element | null | undefined) => {
    if (el) act(() => void fireEvent.click(el));
  };
  return {
    mount,
    screen,
    view,
    startDragging,
    answers,
    localAccessAnswers,
    later,
    dismissed,
    set,
    root,
    card,
    title,
    button,
    choices,
    field,
    timer: () => screen.queryByRole("timer"),
    /** The shown card's title in the head: a request's title or an Ask's prompt; null while the window is not open. */
    prompt: () => (card() ? (title()?.textContent ?? null) : null),
    /** The pager's count, or null while it hides. */
    count: () =>
      pager()?.hidden === false
        ? (mount.querySelector(".yui-ask-window__count")?.textContent ?? "")
        : null,
    entered: () => root().classList.contains("is-entered"),
    enter: (side: "left" | "right") => act(() => view.enter(side)),
    click,
    /** Types `value` into the shown page's text field, or into `el`. */
    type: (value: string, el: HTMLElement | null = field()) => {
      if (el) act(() => void fireEvent.input(el, { target: { value } }));
    },
    /** Picks the choice labelled `label` and sends it with the button it names, as the user does with the mouse. */
    choose: (label: string) => {
      click(choices().find((choice) => choice.textContent?.endsWith(label)));
      click(button(label));
    },
    key: (key: string, target: Element = document.body, init: KeyboardEventInit = {}) =>
      act(() => void fireEvent.keyDown(target, { key, ...init })),
    advance: (ms: number) => act(() => void vi.advanceTimersByTime(ms)),
    /** Disposes the view now rather than after the test. */
    dispose: () => {
      views.splice(views.indexOf(view), 1);
      act(() => view.dispose());
    },
  };
}

export type AskWindowHarness = ReturnType<typeof buildAskWindow>;
