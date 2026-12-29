/** The slide of a pushed window: ease-out cubic over 700 ms, one write in flight. */

import type { ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";

const log = createLogger("slide");

/** The slide lasts 700 ms from contact and slows to a stop. */
const SLIDE_MS = 700;

/** A frame further than this outside the written span, or off in y, means someone else has the window. */
const FOREIGN_TOLERANCE_PT = 4;

export interface SlideResult {
  /** Where the window's x was last written, minus where it started; 0 when nothing was written. */
  moved: number;
}

/** Ease-out cubic: `x(t) = from + travel * (1 - (1 - t)^3)`. */
function slideAt(from: number, travel: number, t: number): number {
  const p = Math.min(1, Math.max(0, t));
  return from + travel * (1 - (1 - p) ** 3);
}

export function slideWindow(deps: {
  window: Pick<ScreenWindow, "frame" | "moveTo">;
  /** The x the slide ends at, as a travel from the window's real starting x. */
  travel: number;
  /** Wall clock in ms. */
  now(): number;
  /** Whether the primary mouse button is down now. */
  buttonDown(): Promise<boolean>;
  signal: AbortSignal;
  onTick(cb: () => void): () => void;
}): Promise<SlideResult> {
  const { window, travel, now, buttonDown, signal, onTick } = deps;
  return new Promise<SlideResult>((resolve) => {
    let fromX = 0;
    let fromY = 0;
    let startedAt = 0;
    // The last two written x values bound the frame the OS may still show.
    let prevX = 0;
    let lastX = 0;
    let inflight: Promise<void> | null = null;
    let settled = false;
    let off: (() => void) | null = null;

    const settle = (): void => {
      if (settled) return;
      settled = true;
      off?.();
      off = null;
      signal.removeEventListener("abort", onAbort);
      resolve({ moved: lastX - fromX });
    };
    const onAbort = (): void => settle();

    const step = async (): Promise<void> => {
      const frame = await window.frame();
      const low = Math.min(prevX, lastX) - FOREIGN_TOLERANCE_PT;
      const high = Math.max(prevX, lastX) + FOREIGN_TOLERANCE_PT;
      if (frame.x < low || frame.x > high || Math.abs(frame.y - fromY) > FOREIGN_TOLERANCE_PT) {
        return settle();
      }
      if (await buttonDown()) return settle();
      const t = Math.min(1, Math.max(0, (now() - startedAt) / SLIDE_MS));
      const x = slideAt(fromX, travel, t);
      if (t >= 1) {
        await window.moveTo(x, fromY);
        prevX = lastX;
        lastX = x;
        return settle();
      }
      if (x === lastX) return;
      await window.moveTo(x, fromY);
      prevX = lastX;
      lastX = x;
    };

    const pump = (): void => {
      if (settled || inflight) return;
      inflight = step()
        .catch((err) => {
          log.warn("slide_failed", { error: String(err) });
          settle();
        })
        .finally(() => {
          inflight = null;
        });
    };

    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) {
      settle();
      return;
    }
    void (async () => {
      try {
        const frame = await window.frame();
        if (settled) return;
        fromX = frame.x;
        fromY = frame.y;
        prevX = fromX;
        lastX = fromX;
        startedAt = now();
        off = onTick(pump);
      } catch (err) {
        log.warn("slide_failed", { error: String(err) });
        settle();
      }
    })();
  });
}
