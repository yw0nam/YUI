/**
 * Bounded, event-aware TTFT filler scheduler — owns WHAT/WHEN to speak while a turn is thinking.
 *
 * Lifecycle:
 *   start(opening)     — mark active, speak the opening tier's first phrase (sleep_talk holds the
 *                        schedule until wake; otherwise arm the first repeat), reset per-turn state
 *                        (bags persist across turns for the app's lifetime).
 *   onUtteranceDone()  — in phase "filler", arms the next repeat (backed off by gap_growth) or,
 *                        once max_repeats is spent, arms the single long_wait phrase; if a tool
 *                        phrase is waiting, arms the tool-gap timer instead.
 *   onToolRunning(id)  — moves to phase "tool" and remembers the latest id to speak; once nothing
 *                        is still playing, waits TOOL_GAP_MS before speaking it and re-arming long_wait.
 *   onActivity()       — restarts a pending long_wait timer from now (tool_status done/idle, express).
 *   wake(tier)         — ends the hold a sleep-talk start set, speaks the tier's line when given, and
 *                        goes on with the schedule.
 *
 * long_wait fires long_wait_ms (un-jittered, config) after the last spoken filler/tool utterance
 * or activity event — once per turn, regardless of which phase armed it.
 *   pause()/resume()   — while paused nothing is spoken or armed (a playing line finishes); resume()
 *                        arms long_wait from now, and only long_wait follows in that turn.
 *   onSynthFailure()   — degrade: speak only what the cache already holds; re-arms whatever
 *                        timer it had to cancel to get there, so the schedule keeps moving.
 *   stop()             — cancel the pending timer, mark inactive.
 *
 * Pools and timing are read live on each turn so hot-reload takes effect immediately.
 * Bounded: at most one pending timer at any time; long_wait fires once per turn, then nothing
 * follows until the next start().
 */

import type { FillerPool, FillerTier } from "../../../config/validators/filler";
import { createLogger, type Logger } from "../../../logger";
import { createShuffleBag, type ShuffleBag } from "./shuffle-bag";

export interface FillerLoopDeps {
  speak: (text: string, tier: FillerTier) => void;
  getPools: () => FillerPool;
  getTiming: () => {
    gapMs: number;
    jitterMs: number;
    maxRepeats: number;
    gapGrowth: number;
    /** Un-jittered delay (ms) from the last spoken filler/tool utterance or activity event to long_wait. */
    longWaitMs: number;
  };
  /** Whether the phrase can be spoken without reaching the TTS server. */
  isCached: (phrase: string, tier: FillerTier) => boolean;
  logger?: Logger;
  /** Test seam — defaults to globalThis.setTimeout. */
  setTimeout?: typeof globalThis.setTimeout;
  /** Test seam — defaults to globalThis.clearTimeout. */
  clearTimeout?: typeof globalThis.clearTimeout;
  /** Test seam — defaults to Math.random. */
  random?: () => number;
}

export type FillerOpening = "first" | "sleep_talk";

export type FillerWakeTier = "wake_light" | "wake_deep";

export interface FillerLoop {
  start(opening?: FillerOpening): void;
  /** Draws one sleep_talk line, or undefined for an empty pool. */
  drawSleepTalk(): string | undefined;
  /** Ends a sleep-talk hold; a tier speaks its line first, then the schedule continues. */
  wake(tier: FillerWakeTier | null): void;
  onUtteranceDone(): void;
  /** A tool call started running — queues its acknowledgment for after the current utterance + a short pause. */
  onToolRunning(toolId: string): void;
  /** Non-tool progress (tool done/idle, an express cue) — postpones a pending long_wait. */
  onActivity(): void;
  /** A failed synth request means the server is unreachable — speak cached phrases only until the next start(). */
  onSynthFailure(): void;
  /** Cancels the pending timer; until resume() nothing is spoken or armed. A line already playing finishes. */
  pause(): void;
  /** Ends a pause: arms long_wait from now while the turn is still thinking, and nothing before it. */
  resume(): void;
  stop(): void;
}

/** The tool tier's fallback key for a tool_id with no dedicated pool entry (or none at all). */
export const DEFAULT_TOOL_KEY = "_default";

/** Pause before a tool phrase so it never glues onto the tail of the previous utterance. */
const TOOL_GAP_MS = 700;

export function createFillerLoop(deps: FillerLoopDeps): FillerLoop {
  const log: Logger = deps.logger ?? createLogger("filler-loop");
  const setTimer = deps.setTimeout ?? globalThis.setTimeout.bind(globalThis);
  const clearTimer = deps.clearTimeout ?? globalThis.clearTimeout.bind(globalThis);
  const rng = deps.random ?? Math.random;

  // One bag per tier, living for the app's lifetime — start() resets per-turn state, never these.
  const openingBags: Record<FillerOpening, ShuffleBag> = {
    first: createShuffleBag(rng),
    sleep_talk: createShuffleBag(rng),
  };
  const wakeBags: Record<FillerWakeTier, ShuffleBag> = {
    wake_light: createShuffleBag(rng),
    wake_deep: createShuffleBag(rng),
  };
  const repeatBag = createShuffleBag(rng);
  const longWaitBag = createShuffleBag(rng);
  const defaultToolBag = createShuffleBag(rng);
  const toolBags = new Map<string, ShuffleBag>();

  let active = false;
  let degraded = false;
  let phase: "filler" | "tool" = "filler";
  let longWaitFired = false;
  let repeatsSpoken = 0;
  let spokenToolIds = new Set<string>();
  let defaultSpokenCount = 0;
  let speaking = false;
  let pendingToolId: string | undefined;
  let pendingTimer: ReturnType<typeof setTimer> | undefined;
  let pendingKind: "repeat" | "long_wait" | "tool" | undefined;
  let paused = false;
  // After a resume the turn waits for long_wait alone; a line ending re-arms no repeat.
  let longWaitOnly = false;
  // A sleep-talk start holds every timer until wake() ends the hold.
  let holding = false;

  function drawSleepTalk(): string | undefined {
    return openingBags.sleep_talk.draw(deps.getPools().sleep_talk);
  }

  function toolBagFor(id: string): ShuffleBag {
    let bag = toolBags.get(id);
    if (!bag) {
      bag = createShuffleBag(rng);
      toolBags.set(id, bag);
    }
    return bag;
  }

  // Degraded, a drawn phrase is speakable only if its audio is already in hand. Returns whether it
  // actually spoke: a speak() that never happened produces no playback, so no onUtteranceDone will
  // ever arrive for it — callers that get `false` back must advance the schedule themselves.
  function speakIfAllowed(phrase: string, tier: FillerTier): boolean {
    if (degraded && !deps.isCached(phrase, tier)) return false;
    speaking = true;
    deps.speak(phrase, tier);
    return true;
  }

  function cancelTimer(): void {
    if (pendingTimer !== undefined) {
      clearTimer(pendingTimer);
      pendingTimer = undefined;
      pendingKind = undefined;
    }
  }

  function jitteredDelay(base: number, jitterMs: number): number {
    return Math.max(0, base + (rng() * 2 - 1) * jitterMs);
  }

  function scheduleRepeat(): void {
    cancelTimer();
    if (paused || holding) return;
    const { gapMs, jitterMs, gapGrowth } = deps.getTiming();
    const delay = jitteredDelay(gapMs * gapGrowth ** repeatsSpoken, jitterMs);
    pendingKind = "repeat";
    pendingTimer = setTimer(() => {
      pendingTimer = undefined;
      pendingKind = undefined;
      if (!active || phase !== "filler" || longWaitFired) return;
      const phrase = repeatBag.draw(deps.getPools().repeat);
      const spoke = phrase !== undefined && speakIfAllowed(phrase, "repeat");
      repeatsSpoken++;
      // Nothing played (empty pool, or a degraded skip) — no onUtteranceDone will ever arrive for
      // this cycle, so the loop has to drive itself forward instead of waiting on one.
      if (!spoke) armNextFillerStep();
    }, delay);
  }

  function scheduleLongWait(): void {
    cancelTimer();
    if (paused || holding) return;
    const { longWaitMs } = deps.getTiming();
    pendingKind = "long_wait";
    pendingTimer = setTimer(() => {
      pendingTimer = undefined;
      pendingKind = undefined;
      if (!active || longWaitFired) return;
      longWaitFired = true;
      const phrase = longWaitBag.draw(deps.getPools().long_wait);
      if (phrase !== undefined) speakIfAllowed(phrase, "long_wait");
    }, longWaitMs);
  }

  // Arms whatever comes next in phase "filler": another backed-off repeat, or — once max_repeats
  // is spent — the single long_wait phrase.
  function armNextFillerStep(): void {
    if (repeatsSpoken < deps.getTiming().maxRepeats) scheduleRepeat();
    else scheduleLongWait();
  }

  // Speaks toolId's own phrase once per turn (or a budgeted _default fallback for an unknown id).
  function speakToolPhrase(toolId: string): void {
    if (spokenToolIds.has(toolId)) return;
    spokenToolIds.add(toolId);
    const pool = deps.getPools();
    const toolPool = pool.tool[toolId];
    if (toolPool && toolPool.length > 0) {
      speakIfAllowed(toolBagFor(toolId).draw(toolPool)!, "tool");
    } else {
      const defaultPool = pool.tool[DEFAULT_TOOL_KEY] ?? [];
      if (defaultSpokenCount < defaultPool.length) {
        speakIfAllowed(defaultToolBag.draw(defaultPool)!, "tool");
        defaultSpokenCount++;
      }
    }
  }

  // Waits TOOL_GAP_MS, then speaks whichever tool is still pending (latest wins) and re-arms long_wait.
  function scheduleToolGap(): void {
    cancelTimer();
    if (paused || holding) return;
    pendingKind = "tool";
    pendingTimer = setTimer(() => {
      pendingTimer = undefined;
      pendingKind = undefined;
      if (!active || longWaitFired) return;
      const id = pendingToolId;
      pendingToolId = undefined;
      if (id === undefined) return;
      speakToolPhrase(id);
      scheduleLongWait();
    }, TOOL_GAP_MS);
  }

  return {
    start(opening: FillerOpening = "first") {
      cancelTimer();
      active = true;
      degraded = false;
      phase = "filler";
      holding = opening === "sleep_talk";
      longWaitFired = false;
      repeatsSpoken = 0;
      spokenToolIds = new Set();
      defaultSpokenCount = 0;
      speaking = false;
      pendingToolId = undefined;
      longWaitOnly = false;
      if (paused) return;
      const pool = deps.getPools();
      if (opening === "sleep_talk") {
        const phrase = drawSleepTalk();
        if (phrase !== undefined) speakIfAllowed(phrase, "sleep_talk");
        return;
      }
      if (pool.first.length > 0) {
        speakIfAllowed(openingBags.first.draw(pool.first)!, "first");
      } else if (pool.repeat.length > 0 || pool.long_wait.length > 0) {
        // Even with an empty repeat pool, the self-driving repeat callback (see scheduleRepeat)
        // carries nothing-to-speak cycles forward until long_wait is reached.
        armNextFillerStep();
      }
    },

    drawSleepTalk,

    wake(tier) {
      if (!holding) return;
      holding = false;
      if (paused) return;
      if (tier) {
        const pool = deps.getPools()[tier];
        if (pool.length > 0 && speakIfAllowed(wakeBags[tier].draw(pool)!, tier)) {
          if (longWaitOnly) scheduleLongWait();
          return;
        }
      }
      if (pendingToolId !== undefined) scheduleToolGap();
      else if (longWaitOnly) scheduleLongWait();
      else armNextFillerStep();
    },

    onUtteranceDone() {
      speaking = false;
      if (!active || longWaitFired || holding) return;
      if (pendingToolId !== undefined) {
        scheduleToolGap();
        return;
      }
      if (phase !== "filler" || longWaitOnly) return;
      armNextFillerStep();
    },

    onToolRunning(toolId) {
      if (!active || longWaitFired) return;
      phase = "tool";
      pendingToolId = toolId;
      // Latest wins: an already-pending tool-gap timer reads pendingToolId when it fires, so the
      // overwrite alone is enough — otherwise arm one once nothing is still playing.
      if (!speaking && pendingKind !== "tool") scheduleToolGap();
    },

    onActivity() {
      if (!active || longWaitFired) return;
      if (pendingKind === "long_wait") scheduleLongWait();
    },

    onSynthFailure() {
      // A synth failure is orthogonal to what the loop already had scheduled — cancelling here
      // must not just abandon that timer, so remember its kind and re-arm the same one.
      const cancelledKind = pendingKind;
      cancelTimer();
      if (!degraded) {
        degraded = true;
        const speakable = deps
          .getPools()
          .repeat.filter((phrase) => deps.isCached(phrase, "repeat")).length;
        log.warn("filler_degraded", { speakable });
      }
      if (!active || longWaitFired) return;
      if (cancelledKind === "repeat") scheduleRepeat();
      else if (cancelledKind === "long_wait") scheduleLongWait();
      else if (cancelledKind === "tool") scheduleToolGap();
    },

    pause() {
      paused = true;
      cancelTimer();
    },

    resume() {
      if (!paused) return;
      paused = false;
      longWaitOnly = true;
      if (active && !longWaitFired) scheduleLongWait();
    },

    stop() {
      active = false;
      holding = false;
      cancelTimer();
    },
  };
}
