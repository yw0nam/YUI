/** The contact frame and the slide of a pushed window: ease-out cubic over 700 ms, one write in flight. */

import type { ScreenRect } from "../../../../contract";
import { createLogger } from "../../../../logger";
import type { PushTargetWindow } from "./find-target";

const log = createLogger("slide");

/** The slide lasts 700 ms from contact and slows to a stop. */
const SLIDE_MS = 700;

/** A frame further than this outside the written span, or off in y, means someone else has the window. */
const FOREIGN_TOLERANCE_PT = 4;

/** Least travel of the frame read after the last write that counts as moved. */
const MIN_MOVED_PT = 4;

export interface SlideResult {
  /** Where the window's x was last written, minus where it started; 0 when nothing was written. */
  moved: number;
  /** Why the window stayed at contact, or null when it may move. */
  stillReason: string | null;
}

/** Ease-out cubic: `x(t) = from + travel * (1 - (1 - t)^3)`. */
function slideAt(from: number, travel: number, t: number): number {
  const p = Math.min(1, Math.max(0, t));
  return from + travel * (1 - (1 - p) ** 3);
}

export function slideWindow(deps: {
  window: PushTargetWindow;
  /** An idle push lets go of a focused window; a Settings kick slides it anyway. */
  idle: boolean;
  /** The x the slide ends at, as a travel from the window's real starting x. */
  travel: number;
  /** Wall clock in ms. */
  now(): number;
  /** Whether the primary mouse button is down now. */
  buttonDown(): Promise<boolean>;
  /** The OS cursor in screen points. */
  cursor: { point(fresh: boolean): Promise<{ x: number; y: number }> };
  /** Aborted with "target_gone" when the target closes before the contact. */
  abort: AbortController;
  onTick(cb: () => void): () => void;
}): Promise<SlideResult> {
  const { window: target, idle, travel, now, buttonDown, cursor, abort, onTick } = deps;
  const { signal } = abort;
  /** Whether the cursor is inside the window's outer frame; edges half-open. */
  const cursorOnWindow = async (frame: ScreenRect): Promise<boolean> => {
    const point = await cursor.point(true);
    return (
      point.x >= frame.x &&
      point.x < frame.x + frame.width &&
      point.y >= frame.y &&
      point.y < frame.y + frame.height
    );
  };
  return new Promise<SlideResult>((resolve) => {
    let fromX = 0;
    let fromY = 0;
    let startedAt = 0;
    // The span from the last read x to the last written x bounds the frame a lagging window may show.
    let lastReadX = 0;
    let lastWrittenX = 0;
    let sent = false;
    let inflight: Promise<void> | null = null;
    let settled = false;
    let off: (() => void) | null = null;

    const settle = (stillReason: string | null, userHasWindow = false): void => {
      if (settled) return;
      settled = true;
      off?.();
      off = null;
      signal.removeEventListener("abort", onAbort);
      if (!sent) {
        resolve({ moved: 0, stillReason });
        return;
      }
      const travelOf = (x: number): number => {
        const travel = x - fromX;
        return Math.abs(travel) < MIN_MOVED_PT ? 0 : travel;
      };
      if (userHasWindow) {
        resolve({ moved: travelOf(lastReadX), stillReason });
        return;
      }
      void target
        .frame()
        .then((frame) => resolve({ moved: travelOf(frame.x), stillReason }))
        .catch(() => resolve({ moved: travelOf(lastReadX), stillReason }));
    };
    const onAbort = (): void => settle(null);

    const step = async (): Promise<void> => {
      const frame = await target.frame();
      const low = Math.min(lastReadX, lastWrittenX) - FOREIGN_TOLERANCE_PT;
      const high = Math.max(lastReadX, lastWrittenX) + FOREIGN_TOLERANCE_PT;
      if (frame.x < low || frame.x > high || Math.abs(frame.y - fromY) > FOREIGN_TOLERANCE_PT) {
        return settle(null, true);
      }
      lastReadX = frame.x;
      if ((await buttonDown()) && (await cursorOnWindow(frame))) return settle(null, true);
      if (settled) return;
      const t = Math.min(1, Math.max(0, (now() - startedAt) / SLIDE_MS));
      const x = slideAt(fromX, travel, t);
      if (t >= 1) {
        await target.moveTo(x, fromY);
        sent = true;
        lastWrittenX = x;
        return settle(null);
      }
      if (x === lastWrittenX) return;
      await target.moveTo(x, fromY);
      sent = true;
      lastWrittenX = x;
    };

    const pump = (): void => {
      if (settled || inflight) return;
      inflight = step()
        .catch((err) => {
          log.warn("slide_failed", { error: String(err) });
          settle(null);
        })
        .finally(() => {
          inflight = null;
        });
    };

    // The user has the window: the contact check is the slide's first step.
    const contact = async (): Promise<void> => {
      if (signal.aborted) return settle(null);
      let blocked: string | null;
      let frame: ScreenRect;
      try {
        const [focused, fullscreen, button, window] = await Promise.all([
          idle ? target.isFocused() : Promise.resolve(false),
          target.isFullscreen(),
          buttonDown(),
          target.frame(),
        ]);
        frame = window;
        if (focused) blocked = "focused";
        else if (fullscreen) blocked = "fullscreen";
        else if (button && (await cursorOnWindow(frame))) blocked = "button";
        else blocked = null;
      } catch {
        // The target closed before the contact.
        abort.abort("target_gone");
        return settle(null);
      }
      if (blocked !== null) return settle(blocked);
      if (signal.aborted || settled) return settle(null);
      fromX = frame.x;
      fromY = frame.y;
      lastReadX = fromX;
      lastWrittenX = fromX;
      startedAt = now();
      off = onTick(pump);
    };

    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) {
      settle(null);
      return;
    }
    void contact();
  });
}
