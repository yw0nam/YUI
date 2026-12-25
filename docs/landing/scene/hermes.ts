import { TYPED_LINE } from "../lines";
import { typeOut, wait } from "../shared/clock";
import { isPaused, onPause } from "../shared/pause";

export interface HermesState {
  /** The part of the request that is typed. */
  typed: string;
  sent: boolean;
  /** Seconds of each finished row, in order; at most four. */
  done: readonly number[];
  /** Seconds the next row has run; null before sending and after the last. */
  running: number | null;
  /** All rows are done and the answer stands. */
  answered: boolean;
  /** The download stopped: the failure answer stands and Try again waits. */
  failed: boolean;
}

export interface HermesDeps {
  /** Settles when Try again is pressed. */
  retry(): Promise<void>;
  reducedMotion?: () => boolean;
}

export interface Hermes {
  ask(): Promise<void>;
  progress(share: number): void;
  answered(): Promise<void>;
  failed(): Promise<void>;
}

/** The share that ends each of the four rows. */
const ROW_SHARES = [0.1, 0.35, 0.65, 1] as const;
/** The least time each row stands before it ends (ms). */
const ROW_MIN_MS = [900, 1300, 1300, 1300] as const;
/** Draws about twelve times a second while a row runs. */
const TICK_MS = 83;
const TYPE_PER_SECOND = 26;

let paused = false;
let pausedAt = 0;
let pausedTotal = 0;
onPause((now) => {
  if (now) {
    paused = true;
    pausedAt = Date.now();
  } else if (paused) {
    pausedTotal += Date.now() - pausedAt;
    paused = false;
  }
});
const activeNow = () => (paused ? pausedAt : Date.now()) - pausedTotal;
const round1 = (ms: number) => Math.round(ms / 100) / 10;

export function createHermes(draw: (state: HermesState) => void, deps: HermesDeps): Hermes {
  const reducedMotion =
    deps.reducedMotion ??
    (() =>
      typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  let typed = "";
  let sent = false;
  let done: number[] = [];
  let share = 0;
  let running: number | null = null;
  let runningFrom: number | null = null;
  let answered = false;
  let failed = false;
  let tickId = 0;
  let asked = false;
  let lastDrawn = "";
  const answerWaiters: (() => void)[] = [];

  function drawState(): void {
    const state: HermesState = {
      typed,
      sent,
      done: [...done],
      running,
      answered,
      failed,
    };
    const key = JSON.stringify(state);
    if (key === lastDrawn) return;
    lastDrawn = key;
    draw(state);
  }

  function stopTick(): void {
    tickId += 1;
  }

  function flushAnswer(): void {
    if (answerWaiters.length === 0 || answered || failed || !sent) return;
    if (done.length < ROW_SHARES.length) return;
    answered = true;
    running = null;
    drawState();
    for (const resolve of answerWaiters.splice(0)) resolve();
  }

  function step(): void {
    if (!sent || failed || runningFrom === null) return;
    const index = done.length;
    if (index >= ROW_SHARES.length) {
      runningFrom = null;
      running = null;
      drawState();
      return;
    }
    const elapsed = activeNow() - runningFrom;
    if (share >= ROW_SHARES[index] && elapsed >= ROW_MIN_MS[index]) {
      done = [...done, round1(elapsed)];
      if (done.length === ROW_SHARES.length) {
        runningFrom = null;
        running = null;
      } else {
        runningFrom = activeNow();
        running = 0;
      }
      drawState();
      flushAnswer();
      return;
    }
    running = elapsed / 1000;
    drawState();
  }

  function startTick(): void {
    const id = ++tickId;
    void (async () => {
      while (id === tickId && runningFrom !== null) {
        await wait(TICK_MS);
        if (id !== tickId) return;
        step();
      }
    })();
  }

  function send(): void {
    sent = true;
    runningFrom = activeNow();
    running = 0;
    drawState();
    startTick();
  }

  drawState();

  return {
    async ask() {
      if (asked) return;
      asked = true;
      if (reducedMotion()) {
        typed = TYPED_LINE;
        send();
        return;
      }
      await typeOut(TYPED_LINE, TYPE_PER_SECOND, (part) => {
        typed = part;
        drawState();
      });
      send();
    },
    progress(next) {
      share = next;
      if (!isPaused()) step();
    },
    answered() {
      if (answered) return Promise.resolve();
      return new Promise((resolve) => {
        answerWaiters.push(resolve);
        flushAnswer();
      });
    },
    async failed() {
      stopTick();
      failed = true;
      running = null;
      runningFrom = null;
      answered = false;
      drawState();
      await deps.retry();
      failed = false;
      done = [];
      share = 0;
      if (sent) {
        runningFrom = activeNow();
        running = 0;
      }
      drawState();
      startTick();
    },
  };
}
