/** The Ask chip in her pet window: a pill above the input that says a card waits, with the nearest deadline once hidden, and opens or retries her Ask window. */

import "./ask-chip.css";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import { formatMmss, secondsLeft, untilNextSecond } from "../countdown/time-format";
import { subscribe as subscribeLocale, t } from "../i18n";

/** The mock's exit, `--yui-dur`. */
const EXIT_MS = 200;

export interface AskChip {
  /** The cards waiting for an answer, oldest first. */
  setFrames(frames: AskWindowFrame[]): void;
  dispose(): void;
}

/** The nearest deadline among the cards still waiting for an answer. */
function nearestDeadline(frames: AskWindowFrame[]): number | undefined {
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
    <span class="yui-askchip__arrow" aria-hidden="true"></span>
    <span class="yui-askchip__text"><span class="yui-askchip__label"></span><span class="yui-askchip__time" aria-hidden="true"></span></span>
  `;
  mount.appendChild(el);
  const arrowEl = el.querySelector<HTMLElement>(".yui-askchip__arrow")!;
  const labelEl = el.querySelector<HTMLElement>(".yui-askchip__label")!;
  const timeEl = el.querySelector<HTMLElement>(".yui-askchip__time")!;
  let frames: AskWindowFrame[] = [];
  let later = false;
  let failed = false;
  let knownSide: "left" | "right" | undefined;
  let visible = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setTimeout> | undefined;

  function show(on: boolean): void {
    if (visible === on) return;
    visible = on;
    clearTimeout(hideTimer);
    if (on) {
      el.hidden = false;
      el.tabIndex = 0;
      // A reflow applies the base state before the entrance retargets it.
      void el.offsetWidth;
      el.classList.add("is-in");
      return;
    }
    el.classList.remove("is-in");
    el.tabIndex = -1;
    hideTimer = setTimeout(() => {
      el.hidden = true;
    }, EXIT_MS);
  }

  function render(): void {
    clearTimeout(ticker);
    show(frames.length > 0);
    if (frames.length === 0) return;
    el.classList.toggle("is-failed", failed);
    arrowEl.textContent = "";
    timeEl.textContent = "";
    if (failed) {
      labelEl.textContent = t("ask_chip.retry");
      el.setAttribute("aria-label", t("ask_chip.retry"));
    } else {
      const waiting = t("ask_chip.waiting");
      labelEl.textContent = waiting;
      el.setAttribute("aria-label", waiting);
      if (later) {
        const at = nearestDeadline(frames);
        if (at !== undefined) {
          timeEl.textContent = ` · ${formatMmss(secondsLeft(at))}`;
          const wait = untilNextSecond(at);
          if (wait > 0) ticker = setTimeout(render, wait);
        }
      } else if (knownSide !== undefined) {
        arrowEl.textContent = knownSide === "left" ? "←" : "→";
      }
    }
    if (knownSide === undefined) delete el.dataset.side;
    else el.dataset.side = knownSide;
  }

  function open(): void {
    if (frames.length === 0) return;
    if (failed) {
      // A failed open left no window to show, so the card opens a new one.
      failed = false;
      knownSide = undefined;
      window.send({ frames, name: name() });
    } else if (later) {
      later = false;
      window.show();
    }
    render();
  }

  const offShown = window.onShown((shown) => {
    if (shown) knownSide = window.side();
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
        knownSide = undefined;
      } else if (!window.isOpen()) {
        failed = false;
        knownSide = undefined;
      }
      render();
    },
    dispose() {
      clearTimeout(hideTimer);
      clearTimeout(ticker);
      offShown();
      offLocale();
      el.removeEventListener("click", open);
      el.remove();
    },
  };
}
