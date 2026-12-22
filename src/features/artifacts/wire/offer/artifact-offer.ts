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
const NO_OFFERED_SHEET = "no offered sheet has this id; send title, kind and content";

type Phase = "waiting" | "offered" | "opened";

interface HeldOffer {
  id: string;
  breakAt: number;
  identity: UtteranceIdentity;
  input: ShowArtifactInput | null;
  phase: Phase;
  deadlineAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

interface LastEnded {
  turnId: string;
  ended: "complete" | "interrupted";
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
  show(input: ShowArtifactInput): Promise<ArtifactShowResult>;
  openOffered(id: string): Promise<ArtifactShowResult>;
  offer(input: ShowArtifactInput, turnId: string | undefined): { id: string } | { error: string };
  refusal(turnId: string | undefined): string | null;
  reset(): void;
  dispose(): void;
} {
  let held: HeldOffer | null = null;
  let lastEnded: LastEnded | null = null;

  function release(current: HeldOffer): void {
    current.input = null;
    clearTimeout(current.timer);
  }

  function dropHeld(current: HeldOffer, reason: "break_stopped" | "reset" | null): void {
    const hadInput = current.input !== null;
    release(current);
    if (hadInput && current.phase === "offered") {
      deps.surfaces.showSpeechActions([], { for: current.identity });
    }
    if (hadInput && reason !== null) {
      deps.log.info("artifact_offer_dropped", { id: current.id, reason });
    }
  }

  function dropStale(reason: "break_stopped" | null = null): void {
    const current = held;
    if (!current) return;
    const brk = deps.activeHours.focusBreak();
    if (brk !== null && brk.focusStartedAt === current.breakAt) return;
    held = null;
    dropHeld(current, reason);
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
    if (current.input === null) return;
    if (current.phase === "offered") {
      const remaining = current.deadlineAt - Date.now();
      if (remaining > 0) showRow(current, remaining);
      return;
    }
    current.phase = "offered";
    current.deadlineAt = Date.now() + OFFER_MS;
    showRow(current, OFFER_MS);
    current.timer = setTimeout(() => expire(current), OFFER_MS);
  }

  function accept(current: HeldOffer): void {
    if (current.input === null) return;
    const input = { ...current.input, artifact_id: current.id };
    release(current);
    deps.surfaces.hideSpeech();
    void deps.show(input).then((result) => {
      if ("error" in result) {
        deps.log.warn("artifact_offer_open_failed", { id: current.id, error: result.error });
      } else {
        current.phase = "opened";
        deps.log.info("artifact_offer_opened", { id: current.id, via: "button" });
      }
    });
  }

  function notNow(current: HeldOffer): void {
    if (current.input === null) return;
    release(current);
    deps.surfaces.hideSpeech();
    deps.log.info("artifact_offer_dropped", { id: current.id, reason: "not_now" });
  }

  function expire(current: HeldOffer): void {
    deps.surfaces.showSpeechActions([], { for: current.identity });
    deps.log.info("artifact_offer_expired", { id: current.id });
  }

  function interrupt(current: HeldOffer, identity: UtteranceIdentity): void {
    if (current.input === null) return;
    release(current);
    if (current.phase === "offered") deps.surfaces.showSpeechActions([], { for: identity });
    deps.log.info("artifact_offer_dropped", { id: current.id, reason: "interrupted" });
  }

  async function show(input: ShowArtifactInput): Promise<ArtifactShowResult> {
    const result = await deps.show(input);
    if (!("error" in result) && input.artifact_id !== undefined) noteShown(input.artifact_id);
    return result;
  }

  async function openOffered(id: string): Promise<ArtifactShowResult> {
    dropStale();
    const current = held;
    if (!current || current.id !== id || current.phase === "opened" || current.input === null) {
      return { error: NO_OFFERED_SHEET };
    }
    const result = await deps.show({ ...current.input, artifact_id: id });
    if ("error" in result) {
      deps.log.warn("artifact_offer_open_failed", { id, error: result.error });
      return result;
    }
    markOpened(current);
    return result;
  }

  function offer(
    input: ShowArtifactInput,
    turnId: string | undefined,
  ): { id: string } | { error: string } {
    const brk = deps.activeHours.focusBreak();
    if (turnId === undefined || brk === null) return { error: OFFER_ONCE };
    const identity = deps.turns.identity(turnId);
    if (identity.event_name !== "focus.ended") return { error: OFFER_ONCE };
    dropStale("break_stopped");
    if (held) {
      if (held.phase !== "waiting" || held.identity.turn_id === turnId) {
        return { error: OFFER_ONCE };
      }
      release(held);
      held = null;
    }
    const current: HeldOffer = {
      id: crypto.randomUUID(),
      breakAt: brk.focusStartedAt,
      identity,
      input,
      phase: "waiting",
      deadlineAt: 0,
      timer: undefined,
    };
    held = current;
    deps.log.info("artifact_offered", { id: current.id, turn_id: turnId });
    if (lastEnded?.turnId === turnId) {
      if (lastEnded.ended === "complete") present(current);
      else {
        release(current);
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

  function markOpened(current: HeldOffer): void {
    current.phase = "opened";
    release(current);
    deps.surfaces.showSpeechActions([], { for: current.identity });
    deps.log.info("artifact_offer_opened", { id: current.id, via: "turn" });
  }

  function noteShown(id: string): void {
    dropStale();
    const current = held;
    if (!current || current.id !== id || current.phase === "opened") return;
    markOpened(current);
  }

  function reset(): void {
    lastEnded = null;
    const current = held;
    held = null;
    if (current) dropHeld(current, "reset");
  }

  const offVoice = deps.voice.onUtteranceEnd((identity, ended) => {
    if (identity.event_name === "focus.ended") {
      lastEnded = { turnId: identity.turn_id, ended };
    }
    const current = held;
    if (!current || current.identity.turn_id !== identity.turn_id) return;
    if (ended === "complete") present(current);
    else interrupt(current, identity);
  });
  const offRest = deps.activeHours.subscribeRest(() => dropStale("break_stopped"));

  function dispose(): void {
    offVoice();
    offRest();
    if (held) release(held);
    held = null;
    lastEnded = null;
  }

  return { show, openOffered, offer, refusal, reset, dispose };
}
