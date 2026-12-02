/** The Ask window's page: the cards waiting for the user's answer, one at a time, with a pager and 나중에. */

import "./ask-window.css";
import "../quick-controls/sections/check-line/check-line.css";
import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { createAskCard } from "../ask/ask-card";
import { mountCloudFrame } from "../cloud/cloud-frame";
import { subscribe as subscribeLocale, t } from "../i18n";
import { createPluginRequestCard } from "../plugin-request/plugin-request-card";
import { createSettingsRequestCard, make } from "../settings-request/settings-request-card";

/** The mock's request outline: wider puffs than the bubble's, and no tail. */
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
  /** The box the page draws in; its height is the window's content height. */
  readonly el: HTMLElement;
  /** Shows these frames, oldest first, under her `name`; a frame's card keeps its DOM and draft while its kind and id stay. */
  set(frames: AskSlotFrame[], name: string): void;
  enter(side: "left" | "right"): void;
  onAnswer(cb: (answer: AskSlotAnswer) => boolean): void;
  /** 나중에, or Escape while it shows. */
  onLater(cb: () => void): void;
  /** A failed Plugin request's 닫기, with its request_id. */
  onDismiss(cb: (id: string) => void): void;
  dispose(): void;
}

interface Page {
  frame: AskSlotFrame;
  el: HTMLElement;
  /** Draws the page's frame again on its card. */
  set(frame: AskSlotFrame): void;
  dispose(): void;
}

const keyOf = (frame: AskSlotFrame): string =>
  frame.type === "ask" ? `ask:${frame.ask.ask_id}` : `${frame.type}:${frame.request_id}`;

/** A page waiting for an answer: an Ask, or a request outside a phase. */
const waiting = (frame: AskSlotFrame): boolean =>
  frame.type !== "plugin_request" || frame.phase === undefined;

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
  const answer = (value: AskSlotAnswer): boolean =>
    answerHandlers.map((cb) => cb(value))[0] ?? false;

  const el = make("section", "yui-ask-window");
  el.setAttribute("role", "dialog");
  el.tabIndex = -1;
  const head = make("div", "yui-ask-window__head");
  const pager = make("div", "yui-ask-window__pager");
  const count = make("span", "yui-ask-window__count");
  const prev = make("button", "yui-ask-window__arrow");
  const next = make("button", "yui-ask-window__arrow");
  prev.dataset.go = "prev";
  next.dataset.go = "next";
  prev.innerHTML = PREV_SVG;
  next.innerHTML = NEXT_SVG;
  const later = make("button", "yui-ask-window__later");
  for (const button of [prev, next, later]) button.type = "button";
  pager.append(count, prev, next);
  if (deps.face) head.append(deps.face);
  head.append(pager, later);
  const pagesEl = make("div", "yui-ask-window__pages");
  el.append(head, pagesEl);
  deps.mount.append(el);
  const cloud = mountCloudFrame(el, ASK_CLOUD);

  let pages: Page[] = [];
  let shown: string | undefined;
  let alertTimer: ReturnType<typeof setTimeout> | undefined;

  function createPage(frame: AskSlotFrame): Page {
    const pageEl = make("div", "yui-ask-window__page");
    pagesEl.append(pageEl);
    const mount = { mount: pageEl };
    if (frame.type === "ask") {
      const card = createAskCard(mount);
      card.onAnswer(answer);
      return {
        frame,
        el: pageEl,
        set: (f) => card.set(f.type === "ask" ? [f] : []),
        dispose: card.dispose,
      };
    }
    if (frame.type === "settings_request") {
      const card = createSettingsRequestCard(mount);
      card.onDecision(answer);
      return {
        frame,
        el: pageEl,
        set: (f) => card.set(f.type === "settings_request" ? f : undefined),
        dispose: card.dispose,
      };
    }
    const card = createPluginRequestCard(mount);
    card.onDecision(answer);
    card.onDismiss((id) => {
      for (const cb of dismissHandlers) cb(id);
    });
    return {
      frame,
      el: pageEl,
      set: (f) => card.set(f.type === "plugin_request" ? f : undefined),
      dispose: card.dispose,
    };
  }

  const index = (): number => pages.findIndex((page) => keyOf(page.frame) === shown);

  function draw(): void {
    const at = index();
    pages.forEach((page, i) => {
      page.el.hidden = i !== at;
    });
    pager.hidden = pages.length < 2;
    count.textContent = `${at + 1}/${pages.length}`;
    prev.disabled = at <= 0;
    next.disabled = at >= pages.length - 1;
    later.hidden = !pages[at] || !waiting(pages[at].frame);
    alert();
  }

  /** Marks each arrow toward a page under 10 s from its deadline, and wakes when the next one crosses. */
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
    prev.classList.toggle("is-alert", low.slice(0, Math.max(at, 0)).some(Boolean));
    next.classList.toggle("is-alert", low.slice(at + 1).some(Boolean));
    if (wake !== Number.POSITIVE_INFINITY) alertTimer = setTimeout(alert, wake - time + 1);
  }

  function go(step: number): void {
    const target = pages[index() + step];
    if (!target) return;
    shown = keyOf(target.frame);
    draw();
  }

  function applyLabels(): void {
    prev.setAttribute("aria-label", t("ask_window.prev"));
    next.setAttribute("aria-label", t("ask_window.next"));
    later.textContent = t("ask_window.later");
  }
  applyLabels();
  const unsubscribeLocale = subscribeLocale(applyLabels);

  prev.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
  later.addEventListener("click", () => {
    for (const cb of laterHandlers) cb();
  });
  // Typing in a field keeps its keys; Escape leaves the page like 나중에.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && !later.hidden) {
      e.preventDefault();
      for (const cb of laterHandlers) cb();
      return;
    }
    if ((e.target as Element).closest?.("input, textarea")) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    go(e.key === "ArrowLeft" ? -1 : 1);
  };
  const doc = deps.mount.ownerDocument;
  doc.addEventListener("keydown", onKey);

  return {
    el,
    set(frames, name) {
      el.setAttribute("aria-label", name);
      const before = pages.map((page) => keyOf(page.frame));
      const at = index();
      const kept = new Map(pages.map((page) => [keyOf(page.frame), page]));
      pages = frames.map((frame) => {
        const key = keyOf(frame);
        const page = kept.get(key) ?? createPage(frame);
        kept.delete(key);
        page.frame = frame;
        page.set(frame);
        return page;
      });
      for (const gone of kept.values()) {
        gone.dispose();
        gone.el.remove();
      }
      const keys = pages.map((page) => keyOf(page.frame));
      // A page that leaves gives way to the page after it, else the one before.
      if (shown === undefined || !keys.includes(shown)) {
        const survives = (key: string) => keys.includes(key);
        shown =
          before.slice(at + 1).find(survives) ??
          before.slice(0, Math.max(at, 0)).reverse().find(survives) ??
          keys[0];
      }
      draw();
    },
    enter() {},
    onAnswer(cb) {
      answerHandlers.push(cb);
    },
    onLater(cb) {
      laterHandlers.push(cb);
    },
    onDismiss(cb) {
      dismissHandlers.push(cb);
    },
    dispose() {
      clearTimeout(alertTimer);
      unsubscribeLocale();
      doc.removeEventListener("keydown", onKey);
      for (const page of pages) page.dispose();
      pages = [];
      cloud.dispose();
      el.remove();
    },
  };
}
