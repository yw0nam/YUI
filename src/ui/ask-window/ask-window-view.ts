/** The Ask window's page: the cards waiting for the user's answer, one at a time, under a head of her face, the card's title, its time left, a pager and 나중에. */

import "./ask-window.css";
import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { createAskCard } from "../ask/ask-card";
import type { CardHead } from "../ask/card-head";
import { mountCloudFrame } from "../cloud/cloud-frame";
import { subscribe as subscribeLocale, t } from "../i18n";
import { createPluginRequestCard } from "../plugin-request/plugin-request-card";
import { createSettingsRequestCard, make } from "../settings-request/settings-request-card";
import { watchAskHeight } from "./ask-window-height";

/** The outline: wider puffs than the bubble's, and no tail. */
const ASK_CLOUD = {
  tail: false,
  spacing: 46,
  lift: 1.12,
  corner: 60,
  jitter: 0.3,
  seed: 11,
} as const;

// An arrow takes the Danger dot while a page it leads to is under this many ms from its deadline.
const LOW_MS = 10_000;

const PREV_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';
const NEXT_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

export interface AskWindowView {
  /** Shows these frames, oldest first, under her `name`; a frame's card keeps its DOM and draft while its kind and id stay. No frames plays the exit with the last card still drawn. */
  set(frames: AskSlotFrame[], name: string): void;
  /** Plays the entrance, grown from the side that faces her: she sits to the window's `side`'s opposite. */
  enter(side: "left" | "right"): void;
  onAnswer(cb: (answer: AskSlotAnswer) => boolean): void;
  /** 나중에, or Escape on a waiting card. */
  onLater(cb: () => void): void;
  /** A failed Plugin request's 닫기, or Escape on it, with its request_id. */
  onDismiss(cb: (id: string) => void): void;
  /** The height the window needs to show the page whole, from its first cards on. */
  onHeight(cb: (px: number) => void): void;
  dispose(): void;
}

interface Page {
  frame: AskSlotFrame;
  el: HTMLElement;
  head: CardHead;
  /** Holds the time left; it shows while the page does, and the card hides the time it holds without a deadline. */
  timeSlot: HTMLElement;
  /** Draws the page's frame again on its card. */
  set(frame: AskSlotFrame): void;
  /** The shown Ask's number key and Enter; absent on a request. */
  pick?(index: number): void;
  send?(): void;
  dispose(): void;
}

const keyOf = (frame: AskSlotFrame): string =>
  frame.type === "ask" ? `ask:${frame.ask.ask_id}` : `${frame.type}:${frame.request_id}`;

/** A page waiting for an answer: an Ask, or a request outside a phase. */
const waiting = (frame: AskSlotFrame): boolean =>
  frame.type !== "plugin_request" || frame.phase === undefined;

const failed = (frame: AskSlotFrame): boolean =>
  frame.type === "plugin_request" && frame.phase === "failed";

export function createAskWindowView(deps: {
  mount: HTMLElement;
  /** Her face, at the head's left. */
  face?: HTMLElement;
  now?: () => number;
}): AskWindowView {
  const now = deps.now ?? Date.now;
  const answerHandlers: Array<(answer: AskSlotAnswer) => boolean> = [];
  const laterHandlers: Array<() => void> = [];
  const dismissHandlers: Array<(id: string) => void> = [];
  const heightHandlers: Array<(px: number) => void> = [];
  const answer = (value: AskSlotAnswer): boolean =>
    answerHandlers.map((cb) => cb(value))[0] ?? false;
  const dismiss = (id: string): void => {
    for (const cb of dismissHandlers) cb(id);
  };
  const later = (): void => {
    // The window hides at once, so the page drops to its entrance's start without a transition.
    el.classList.add("is-instant");
    el.classList.remove("is-entered");
    for (const cb of laterHandlers) cb();
  };

  const el = make("section", "yui-ask-window");
  el.setAttribute("role", "dialog");
  el.tabIndex = -1;
  el.hidden = true;
  const head = make("div", "yui-ask-window__head");
  const titles = make("div", "yui-ask-window__titles");
  const titleRow = make("div", "yui-ask-window__title-row");
  const timeRow = make("div", "yui-ask-window__time-row");
  const pager = make("div", "yui-ask-window__pager");
  const count = make("span", "yui-ask-window__count");
  count.setAttribute("aria-live", "polite");
  const prev = make("button", "yui-ask-window__arrow");
  const next = make("button", "yui-ask-window__arrow");
  prev.dataset.go = "prev";
  next.dataset.go = "next";
  prev.innerHTML = PREV_SVG;
  next.innerHTML = NEXT_SVG;
  const laterButton = make("button", "yui-ask-window__later");
  for (const button of [prev, next, laterButton]) button.type = "button";
  pager.append(count, prev, next);
  titleRow.append(laterButton);
  timeRow.append(pager);
  titles.append(titleRow, timeRow);
  if (deps.face) head.append(deps.face);
  head.append(titles);
  const pagesEl = make("div", "yui-ask-window__pages");
  el.append(head, pagesEl);
  deps.mount.append(el);
  const cloud = mountCloudFrame(el, ASK_CLOUD);

  let pages: Page[] = [];
  let shown: string | undefined;
  let alertTimer: ReturnType<typeof setTimeout> | undefined;
  const height = watchAskHeight({
    mount: deps.mount,
    el,
    scroller: pagesEl,
    shown: () => !el.hidden,
    report: (px) => {
      for (const cb of heightHandlers) cb(px);
    },
  });

  function createPage(frame: AskSlotFrame): Page {
    const pageEl = make("div", "yui-ask-window__page");
    const title = make("div", "yui-ask-window__title");
    const timeSlot = make("span", "yui-ask-window__time-slot");
    const time = make("span", "yui-ask-window__time");
    time.setAttribute("role", "timer");
    timeSlot.append(time);
    titleRow.insertBefore(title, laterButton);
    timeRow.insertBefore(timeSlot, pager);
    pagesEl.append(pageEl);
    height.observe(pageEl);
    const parts = { mount: pageEl, head: { title, time } };
    const page = { frame, el: pageEl, head: parts.head, timeSlot };
    if (frame.type === "ask") {
      const card = createAskCard(parts);
      card.onAnswer(answer);
      return {
        ...page,
        set: (f) => card.set(f.type === "ask" ? [f] : []),
        pick: card.pick,
        send: card.send,
        dispose: card.dispose,
      };
    }
    if (frame.type === "settings_request") {
      const card = createSettingsRequestCard(parts);
      card.onDecision(answer);
      return {
        ...page,
        set: (f) => card.set(f.type === "settings_request" ? f : undefined),
        dispose: card.dispose,
      };
    }
    const card = createPluginRequestCard(parts);
    card.onDecision(answer);
    card.onDismiss(dismiss);
    return {
      ...page,
      set: (f) => card.set(f.type === "plugin_request" ? f : undefined),
      dispose: card.dispose,
    };
  }

  function removePage(page: Page): void {
    page.dispose();
    height.unobserve(page.el);
    page.el.remove();
    page.head.title.remove();
    page.timeSlot.remove();
  }

  const index = (): number => pages.findIndex((page) => keyOf(page.frame) === shown);
  const current = (): Page | undefined => pages[index()];

  function draw(): void {
    const at = index();
    pages.forEach((page, i) => {
      page.el.hidden = page.head.title.hidden = page.timeSlot.hidden = i !== at;
    });
    pager.hidden = pages.length < 2;
    count.textContent = `${at + 1}/${pages.length}`;
    prev.disabled = at <= 0;
    next.disabled = at >= pages.length - 1;
    laterButton.hidden = !pages[at] || !waiting(pages[at].frame);
    alert();
  }

  /** Marks each arrow toward a page under 10 s from its deadline, in its colour and its name, and wakes when the next one crosses. */
  function alert(): void {
    clearTimeout(alertTimer);
    const at = index();
    const time = now();
    let wake = Number.POSITIVE_INFINITY;
    const low = pages.map(({ frame }, i) => {
      if (i === at || !waiting(frame) || frame.expires_at === undefined) return false;
      const crosses = frame.expires_at - LOW_MS;
      if (crosses > time) wake = Math.min(wake, crosses);
      return crosses <= time;
    });
    const before = low.slice(0, Math.max(at, 0)).some(Boolean);
    const after = low.slice(at + 1).some(Boolean);
    prev.classList.toggle("is-alert", before);
    next.classList.toggle("is-alert", after);
    prev.setAttribute("aria-label", t(before ? "ask_window.prev_low" : "ask_window.prev"));
    next.setAttribute("aria-label", t(after ? "ask_window.next_low" : "ask_window.next"));
    if (wake !== Number.POSITIVE_INFINITY) alertTimer = setTimeout(alert, wake - time + 1);
  }

  function go(step: number): void {
    const target = pages[index() + step];
    if (!target) return;
    const focused = document.activeElement;
    shown = keyOf(target.frame);
    draw();
    // An arrow that turns disabled under focus hands it to the other one.
    if (focused === prev && prev.disabled) next.focus();
    if (focused === next && next.disabled) prev.focus();
  }

  function applyLabels(): void {
    laterButton.textContent = t("ask_window.later");
    alert();
  }
  applyLabels();
  const unsubscribeLocale = subscribeLocale(applyLabels);

  prev.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
  laterButton.addEventListener("click", later);

  // A field keeps its own keys; elsewhere the page's keys reach the shown card.
  const onKey = (e: KeyboardEvent): void => {
    const page = current();
    if (!page || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (failed(page.frame) && page.frame.type === "plugin_request")
        dismiss(page.frame.request_id);
      else if (waiting(page.frame)) later();
      return;
    }
    const target = e.target as Element;
    if (target.closest?.("input, textarea")) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      go(e.key === "ArrowLeft" ? -1 : 1);
    } else if (/^[1-9]$/.test(e.key) && page.pick) {
      e.preventDefault();
      page.pick(Number(e.key) - 1);
    } else if (e.key === "Enter" && !e.shiftKey && page.send && !target.closest?.("button, a")) {
      e.preventDefault();
      page.send();
    }
  };
  const doc = deps.mount.ownerDocument;
  doc.addEventListener("keydown", onKey);

  return {
    set(frames, name) {
      // The exit plays over the last card, which stays until the window goes or a card comes back.
      if (frames.length === 0) {
        el.classList.remove("is-instant", "is-entered");
        el.toggleAttribute("inert", true);
        return;
      }
      el.setAttribute("aria-label", name);
      el.hidden = false;
      el.toggleAttribute("inert", false);
      const before = pages.map((page) => keyOf(page.frame));
      const at = index();
      const kept = new Map(pages.map((page) => [keyOf(page.frame), page]));
      pages = frames.map((frame) => {
        const key = keyOf(frame);
        const page = kept.get(key) ?? createPage(frame);
        kept.delete(key);
        page.frame = frame;
        return page;
      });
      for (const gone of kept.values()) removePage(gone);
      const keys = pages.map((page) => keyOf(page.frame));
      // A page that leaves gives way to the page after it, else the one before.
      if (shown === undefined || !keys.includes(shown)) {
        const survives = (key: string) => keys.includes(key);
        shown =
          before.slice(at + 1).find(survives) ??
          before.slice(0, Math.max(at, 0)).reverse().find(survives) ??
          keys[0];
      }
      for (const page of pages) page.set(page.frame);
      draw();
    },
    enter(side) {
      el.dataset.side = side;
      // The start state is drawn at once, then the entrance transitions from it.
      el.classList.add("is-instant");
      el.classList.remove("is-entered");
      void el.offsetWidth;
      el.classList.remove("is-instant");
      el.classList.add("is-entered");
    },
    onAnswer(cb) {
      answerHandlers.push(cb);
    },
    onLater(cb) {
      laterHandlers.push(cb);
    },
    onDismiss(cb) {
      dismissHandlers.push(cb);
    },
    onHeight(cb) {
      heightHandlers.push(cb);
    },
    dispose() {
      clearTimeout(alertTimer);
      unsubscribeLocale();
      doc.removeEventListener("keydown", onKey);
      for (const page of pages) removePage(page);
      pages = [];
      height.dispose();
      cloud.dispose();
      el.remove();
    },
  };
}
