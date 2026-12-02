/** The Ask chip in her pet window: a pill above the input that says a card waits, with the nearest deadline once hidden, and opens or retries her Ask window. */

import "./ask-chip.css";
import type { AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { formatMmss } from "../ask/time-format";
import { subscribe as subscribeLocale, t } from "../i18n";

export type AskChipPhase = "shown" | "later" | "failed";

export interface AskChipState {
  /** The cards waiting for an answer, oldest first. */
  frames: AskSlotFrame[];
  /** The Ask window shows, waits hidden by 나중에, or failed to open. */
  phase: AskChipPhase;
  /** The side of her the Ask window sits on; the arrow points that way. */
  side: "left" | "right";
}

export interface AskChip {
  update(state: AskChipState): void;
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
  onOpen,
}: {
  mount: HTMLElement;
  /** Shows the Ask window, or retries an open that failed. */
  onOpen(): void;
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
  let state: AskChipState = { frames: [], phase: "shown", side: "right" };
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
    show(state.frames.length > 0);
    if (state.frames.length === 0) return;
    el.classList.toggle("is-failed", state.phase === "failed");
    if (state.phase === "failed") {
      labelEl.textContent = t("ask_chip.retry");
    } else if (state.phase === "later") {
      const at = nearestDeadline(state.frames);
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
      labelEl.textContent = state.side === "left" ? `← ${waiting}` : `${waiting} →`;
    }
    el.setAttribute("aria-label", labelEl.textContent);
  }

  el.addEventListener("click", onOpen);
  const offLocale = subscribeLocale(render);

  return {
    update(next) {
      state = next;
      render();
    },
    dispose() {
      clearTimeout(ticker);
      offLocale();
      el.removeEventListener("click", onOpen);
      el.remove();
    },
  };
}
