/** Backlog — the current session's earlier lines, opened above the bubble's box by a toggle on its bottom edge. */

import "../chips/floating-chip/floating-chip.css";
import { createElement } from "react";
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import { getLocale, subscribe as subscribeLocale, t } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type BacklogDraw, BacklogView } from "./backlog-view";
import type { SpeechBubble } from "./speech-bubble";

/** One earlier line: who said it, as the backlog labels it, and what was said. */
export interface BacklogLine {
  who: string;
  text: string;
}

/** Where the backlog reads the session from. */
export interface BacklogSource {
  /** The current session's lines, oldest first; read again on each open. */
  read(): readonly BacklogLine[];
}

/** One character's transcript as backlog lines: the user's under "You", the character's under its name. */
export function transcriptBacklog(
  read: () => readonly ChatHistoryEntry[],
  characterName: () => string,
): BacklogSource {
  return {
    read: () =>
      read().map((entry) => ({
        who: entry.role === "user" ? t("bubble.you") : characterName(),
        text: entry.text,
      })),
  };
}

interface BacklogOptions extends BacklogSource {
  /** The box's frame: the panel opens above it and the toggle rides its bottom edge. */
  mount: HTMLElement;
  /** Held open while the backlog shows; each show re-checks the toggle and each hide closes the backlog. */
  bubble: Pick<SpeechBubble, "keepOpen" | "onShown">;
}

export interface Backlog {
  /** Updates toggle visibility from the current session's lines and returns whether any exist. */
  syncToggle(): boolean;
  dispose(): void;
}

export function createBacklog({ mount, read, bubble }: BacklogOptions): Backlog {
  const panel = document.createElement("div");
  panel.className = "yui-bubble__backlog";
  panel.hidden = true;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "yui-floating-chip yui-bubble__backlog-toggle";
  mount.before(panel);
  mount.append(toggle);
  const draw = createDrawStore<BacklogDraw>({ open: false, lines: [], locale: getLocale() });
  const view = mountReactRoot(panel, createElement(BacklogView, { store: draw }), {
    name: "backlog",
  });
  const list = panel.querySelector<HTMLElement>(".yui-bubble__backlog-list")!;

  function syncToggle(): boolean {
    const has = read().length > 0;
    toggle.hidden = !has;
    return has;
  }

  function applyLabels(): void {
    const open = draw.get().open;
    toggle.textContent = t(open ? "bubble.backlog_hide" : "bubble.backlog");
    toggle.setAttribute("aria-expanded", String(open));
  }

  function setOpen(open: boolean): void {
    if (open === draw.get().open) return;
    draw.set(open ? { open, lines: read() } : { open });
    panel.hidden = !open;
    if (open) list.scrollTop = list.scrollHeight;
    applyLabels();
    bubble.keepOpen(open);
  }

  const onToggle = (): void => setOpen(!draw.get().open);
  toggle.addEventListener("click", onToggle);
  // The toggle shows only while the session has lines.
  const unsubscribeBubble = bubble.onShown((shown) => {
    if (shown) syncToggle();
    else setOpen(false);
  });
  // Surfaces aren't remounted on locale change, so the labels are (re)applied here.
  applyLabels();
  const unsubscribeLocale = subscribeLocale((locale) => {
    draw.set({ locale });
    applyLabels();
  });

  return {
    syncToggle,
    dispose() {
      unsubscribeBubble();
      unsubscribeLocale();
      toggle.removeEventListener("click", onToggle);
      view.unmount();
      panel.remove();
      toggle.remove();
    },
  };
}
