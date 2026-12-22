/** Holds a sheet offered at a Focus's break, shows its two buttons under her line, and opens or drops it. */

import type { UtteranceIdentity } from "../../../../contract";
import type { Logger } from "../../../../logger";
import { t } from "../../../../ui/i18n";
import type { Surfaces } from "../../../../ui/surfaces/surfaces";
import type { ShowArtifactInput } from "../../io/artifact-types";
import type { ArtifactShowResult } from "../../io/window/artifact-window";

const OFFER_MS = 60_000;
const OFFER_ONCE = "open false works once per break, on the reply to a Focus that ended";
const FOCUS_REFUSAL = "error: a Focus is running; keep the sheet and offer it when the Focus ends";

interface HeldOffer {
  id: string;
  breakAt: number;
  turnId: string;
  identity: UtteranceIdentity;
  input: ShowArtifactInput | null;
  buttonsShown: boolean;
  opened: boolean;
  deadlineAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

interface LastEnded {
  identity: UtteranceIdentity;
  ended: "complete" | "interrupted";
  breakAt: number | null;
}

export function createArtifactOffer(deps: {
  show(input: ShowArtifactInput): Promise<ArtifactShowResult>;
  turns: {
    identity(turnId: string): UtteranceIdentity;
    /** Whether the backend started this turn by itself over the WebSocket transport. */
    isUnsolicited(turnId: string): boolean;
  };
  activeHours: {
    focusBreak(): { focusStartedAt: number } | null;
    isFocusOn(): boolean;
    subscribeRest(cb: () => void): () => void;
  };
  voice: {
    onUtteranceEnd(
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ): () => void;
  };
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  log: Pick<Logger, "info" | "warn">;
}): {
  offer(input: ShowArtifactInput, turnId: string | undefined): { id: string } | { error: string };
  refusal(turnId: string | undefined): string | null;
  noteShown(id: string): void;
  reset(): void;
  dispose(): void;
} {
  let held: HeldOffer | null = null;
  let lastEnded: LastEnded | null = null;

  function clearTimer(current: HeldOffer): void {
    if (current.timer === undefined) return;
    clearTimeout(current.timer);
    current.timer = undefined;
  }

  function dropHeld(reason: "break_stopped" | "reset"): void {
    const current = held;
    held = null;
    if (!current) return;
    clearTimer(current);
    const hadInput = current.input !== null;
    current.input = null;
    if (hadInput && current.buttonsShown) {
      deps.surfaces.showSpeechActions([], { for: current.identity });
    }
    if (hadInput) deps.log.info("artifact_offer_dropped", { id: current.id, reason });
  }

  function accept(current: HeldOffer): void {
    if (held !== current || current.input === null) return;
    const input = { ...current.input, artifact_id: current.id };
    current.input = null;
    clearTimer(current);
    deps.surfaces.hideSpeech();
    void deps.show(input).then((result) => {
      if ("error" in result) {
        deps.log.warn("artifact_offer_open_failed", { id: current.id, error: result.error });
      } else {
        current.opened = true;
        deps.log.info("artifact_offer_opened", { id: current.id, via: "button" });
      }
    });
  }

  function notNow(current: HeldOffer): void {
    if (held !== current || current.input === null) return;
    current.input = null;
    clearTimer(current);
    deps.surfaces.hideSpeech();
    deps.log.info("artifact_offer_dropped", { id: current.id, reason: "not_now" });
  }

  function expire(current: HeldOffer): void {
    if (held !== current || current.input === null) return;
    current.input = null;
    current.timer = undefined;
    deps.log.info("artifact_offer_dropped", { id: current.id, reason: "expired" });
  }

  function interrupt(current: HeldOffer, identity: UtteranceIdentity): void {
    if (held !== current || current.input === null) return;
    current.input = null;
    clearTimer(current);
    if (current.buttonsShown) deps.surfaces.showSpeechActions([], { for: identity });
    deps.log.info("artifact_offer_dropped", { id: current.id, reason: "interrupted" });
  }

  function showRow(current: HeldOffer, expiresMs: number): void {
    deps.surfaces.showSpeechActions(
      [
        { label: t("artifact_window.offer_show"), onClick: () => accept(current) },
        { label: t("artifact_window.offer_not_now"), onClick: () => notNow(current) },
      ],
      { for: current.identity, expiresMs },
    );
  }

  function present(current: HeldOffer): void {
    if (held !== current || current.input === null || current.opened) return;
    if (current.buttonsShown) {
      const remaining = current.deadlineAt - Date.now();
      if (remaining > 0) showRow(current, remaining);
      return;
    }
    current.buttonsShown = true;
    current.deadlineAt = Date.now() + OFFER_MS;
    showRow(current, OFFER_MS);
    current.timer = setTimeout(() => expire(current), OFFER_MS);
  }

  function offer(
    input: ShowArtifactInput,
    turnId: string | undefined,
  ): { id: string } | { error: string } {
    const brk = deps.activeHours.focusBreak();
    if (turnId === undefined || brk === null) return { error: OFFER_ONCE };
    const identity = deps.turns.identity(turnId);
    if (identity.event_name !== "focus.ended") return { error: OFFER_ONCE };
    if (held && held.breakAt !== brk.focusStartedAt) dropHeld("break_stopped");
    if (held && held.breakAt === brk.focusStartedAt) {
      if (held.buttonsShown || held.opened || held.turnId === turnId) {
        return { error: OFFER_ONCE };
      }
      clearTimer(held);
      held = null;
    }
    const current: HeldOffer = {
      id: crypto.randomUUID(),
      breakAt: brk.focusStartedAt,
      turnId,
      identity,
      input,
      buttonsShown: false,
      opened: false,
      deadlineAt: 0,
      timer: undefined,
    };
    held = current;
    deps.log.info("artifact_offered", { id: current.id, turn_id: turnId });
    if (lastEnded?.identity.turn_id === turnId) {
      if (lastEnded.ended === "complete") present(current);
      else {
        current.input = null;
        deps.log.info("artifact_offer_dropped", { id: current.id, reason: "interrupted" });
      }
    }
    return { id: current.id };
  }

  function refusal(turnId: string | undefined): string | null {
    if (turnId === undefined) return null;
    if (!deps.activeHours.isFocusOn()) return null;
    if (!deps.turns.isUnsolicited(turnId)) return null;
    return FOCUS_REFUSAL;
  }

  function noteShown(id: string): void {
    const current = held;
    if (!current || current.id !== id) return;
    const brk = deps.activeHours.focusBreak();
    if (brk === null || brk.focusStartedAt !== current.breakAt) return;
    if (current.opened) return;
    current.opened = true;
    current.input = null;
    clearTimer(current);
    deps.surfaces.showSpeechActions([], { for: current.identity });
    deps.log.info("artifact_offer_opened", { id, via: "turn" });
  }

  function reset(): void {
    lastEnded = null;
    dropHeld("reset");
  }

  function onRest(): void {
    const brk = deps.activeHours.focusBreak();
    if (held && (brk === null || brk.focusStartedAt !== held.breakAt)) dropHeld("break_stopped");
    if (
      lastEnded &&
      lastEnded.breakAt !== null &&
      (brk === null || brk.focusStartedAt !== lastEnded.breakAt)
    ) {
      lastEnded = null;
    }
  }

  const offVoice = deps.voice.onUtteranceEnd((identity, ended) => {
    const brk = deps.activeHours.focusBreak();
    if (identity.event_name === "focus.ended") {
      lastEnded = { identity, ended, breakAt: brk?.focusStartedAt ?? null };
    }
    const current = held;
    if (!current || current.turnId !== identity.turn_id) return;
    if (ended === "complete") present(current);
    else interrupt(current, identity);
  });
  const offRest = deps.activeHours.subscribeRest(onRest);

  function dispose(): void {
    offVoice();
    offRest();
    if (held) clearTimer(held);
    held = null;
    lastEnded = null;
  }

  return { offer, refusal, noteShown, reset, dispose };
}
