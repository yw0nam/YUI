/** The Ask chip in her pet window: a pill above the input that says a card waits, with the nearest deadline once hidden, and opens or retries her Ask window. */

import "./ask-chip.css";
import type { AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import { formatMmss } from "../ask/time-format";
import { subscribe as subscribeLocale, t } from "../i18n";

export interface AskChip {
  /** The cards waiting for an answer, oldest first. */
  setFrames(frames: AskSlotFrame[]): void;
  dispose(): void;
}

/** The nearest deadline among the cards still waiting for an answer. */
function nearestDeadline(frames: AskSlotFrame[]): number | undefined {
  let at: number | undefined;
  for (const frame of frames) {
    if (frame.type === "plugin_request" && frame.phase !== undefined) continue;
    if (frame.expires_at === undefined) continue;
    if (at === undefined || frame.expires_at < at) at = frame.expires_at;
  }
  return at;
}

export function createAskChip({
  mount,
  window,
  name,
}: {
  mount: HTMLElement;
  /** The Ask window the chip opens, retries and follows. */
  window: Pick<AskWindowController, "send" | "show" | "isOpen" | "side" | "onShown">;
  /** Her name, the window's label. */
  name: () => string;
}): AskChip {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "yui-askchip";
  el.hidden = true;
  el.innerHTML = `
    <span class="yui-askchip__dot" aria-hidden="true"></span>
    <span class="yui-askchip__label"></span>
  `;
  mount.appendChild(el);
  const labelEl = el.querySelector<HTMLElement>(".yui-askchip__label")!;
  let frames: AskSlotFrame[] = [];
  let later = false;
  let failed = false;
  let visible = false;
  let ticker: ReturnType<typeof setTimeout> | undefined;

  function show(on: boolean): void {
    if (visible === on) return;
    visible = on;
    el.classList.remove("is-in");
    if (!on) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    // A reflow restarts the entrance when a new card arrives after the last left.
    void el.offsetWidth;
    el.classList.add("is-in");
  }

  function render(): void {
    clearTimeout(ticker);
    show(frames.length > 0);
    if (frames.length === 0) return;
    el.classList.toggle("is-failed", failed);
    if (failed) {
      labelEl.textContent = t("ask_chip.retry");
    } else if (later) {
      const at = nearestDeadline(frames);
      labelEl.textContent =
        at === undefined
          ? t("ask_chip.waiting")
          : t("ask_chip.later", {
              time: formatMmss(Math.max(0, Math.ceil((at - Date.now()) / 1000))),
            });
      // The nearest deadline ticks down while the window stays hidden.
      if (at !== undefined) ticker = setTimeout(render, 1000);
    } else {
      const waiting = t("ask_chip.waiting");
      labelEl.textContent = window.side() === "left" ? `← ${waiting}` : `${waiting} →`;
    }
    el.setAttribute("aria-label", labelEl.textContent);
  }

  function open(): void {
    if (frames.length === 0) return;
    if (failed) {
      // A failed open left no window to show, so the card opens a new one.
      failed = false;
      window.send({ frames, name: name() });
    } else if (later) {
      later = false;
      window.show();
    }
    render();
  }

  const offShown = window.onShown((shown) => {
    // Hidden by 나중에 keeps its window; a failed or closed open has none.
    later = !shown && frames.length > 0 && window.isOpen();
    failed = !shown && frames.length > 0 && !window.isOpen();
    render();
  });
  el.addEventListener("click", open);
  const offLocale = subscribeLocale(render);

  return {
    setFrames(next) {
      frames = next;
      if (next.length === 0) {
        later = false;
        failed = false;
      } else if (!window.isOpen()) {
        failed = false;
      }
      render();
    },
    dispose() {
      clearTimeout(ticker);
      offShown();
      offLocale();
      el.removeEventListener("click", open);
      el.remove();
    },
  };
}
