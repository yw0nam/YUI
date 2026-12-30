/**
 * travel-frame — parks the real window once for a seam crossing.
 *
 * Every window move that straddles a scale boundary flashes a stale frame while AppKit
 * re-rasterizes the window at the old backing scale. A travel avoids the whole stretch of
 * per-frame moves that would cross the seam: it parks the real window once at the
 * bounding box of the path, then hands the mover a virtual window whose `moveTo` and
 * `setFrame` only redraw her framing, at the travel's size or the one it was given, at an
 * offset inside that parked canvas (`Renderer.setViewWindow`) — the real window never
 * moves again until the travel ends.
 * `current()` keeps reporting the virtual window for the whole end() call, including its
 * own `setFrame` round trip, so nobody observes the parked real window in between; once
 * ended, the virtual window degrades into forwarding straight to the real one.
 */

import { createLogger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import type { ScreenWindow } from "./screen-geometry";

const log = createLogger("travel-frame");

export interface Travel {
  /** The window the movers drive during the travel. */
  win: ScreenWindow;
  /** Park the real window at the virtual window's current rect and clear the view offset. Idempotent. */
  end(): Promise<void>;
}

interface TravelState {
  origin: { x: number; y: number };
  size: { width: number; height: number };
  frameRect: { x: number; y: number; width: number; height: number };
  win: ScreenWindow;
  /** Set once the end frame call has settled — the virtual window then forwards to the real one. */
  ended: boolean;
  /** Set on the first end() call; every later call returns this same promise. */
  ending: Promise<void> | null;
}

export function createTravelFrame(deps: {
  frame: ScreenWindow;
  renderer: Pick<Renderer, "setViewWindow" | "resizeWith">;
  setKeepOnScreenPaused(paused: boolean): void;
}): {
  /**
   * Park the real window over the bounding box of the start rect, `end` at `endSize` (by
   * default the start size) and every `via` origin at the start size (screen points), and
   * hand back the virtual window.
   */
  begin(
    end: { x: number; y: number },
    via?: Array<{ x: number; y: number }>,
    endSize?: { width: number; height: number },
  ): Promise<Travel>;
  /** The virtual window while a travel runs or is ending, else null. */
  current(): ScreenWindow | null;
  /**
   * Ends whatever is happening right now: an active travel, or — for one still being
   * parked — the travel `begin` is in the middle of, unparked the moment its own frame
   * call lands, before it ever resolves to the caller. Resolves once fully unparked.
   * Two overlapping calls settle together, since both simply await the same in-flight
   * begin and/or end.
   */
  abort(): Promise<void>;
} {
  let active: TravelState | null = null;
  /** The in-flight begin() call, if any — `abort()` awaits it to know the attempt landed. */
  let pendingBegin: Promise<unknown> | null = null;
  /** Set by `abort()` while a begin is in flight; `begin` checks it right after its own
   *  frame call lands and, if set, ends the travel itself before resolving to the caller. */
  let abortRequested = false;

  function makeVirtualWindow(get: () => TravelState): ScreenWindow {
    /** Draws her at `origin` and `size` inside the parked canvas. */
    function draw(
      s: TravelState,
      origin: { x: number; y: number },
      size: TravelState["size"],
    ): void {
      s.origin = origin;
      s.size = size;
      deps.renderer.setViewWindow({
        x: origin.x - s.frameRect.x,
        y: origin.y - s.frameRect.y,
        width: size.width,
        height: size.height,
      });
    }
    return {
      async frame() {
        const s = get();
        if (s.ended) return deps.frame.frame();
        return { ...s.origin, ...s.size };
      },
      async moveTo(x, y) {
        const s = get();
        if (s.ended) await deps.frame.moveTo(x, y);
        else draw(s, { x, y }, s.size);
      },
      async setFrame(rect) {
        const s = get();
        if (s.ended) await deps.frame.setFrame(rect);
        else draw(s, { x: rect.x, y: rect.y }, { width: rect.width, height: rect.height });
      },
    };
  }

  /** Idempotent: a second call while one is pending returns the same promise. */
  function endState(s: TravelState): Promise<void> {
    if (s.ending) return s.ending;
    s.ending = (async () => {
      try {
        await deps.renderer.resizeWith({ viewWindow: null }, () =>
          deps.frame.setFrame({
            x: s.origin.x,
            y: s.origin.y,
            width: s.size.width,
            height: s.size.height,
          }),
        );
      } finally {
        // In a `finally` so a rejected frame call still hands the virtual window off to
        // the real one and resumes the guard rather than stranding them — whatever the
        // real window's rect actually ended up at.
        s.ended = true;
        if (active === s) active = null;
        deps.setKeepOnScreenPaused(false);
        log.info("travel_end", { frame: s.frameRect, origin: s.origin });
      }
    })();
    return s.ending;
  }

  return {
    begin(end, via = [], endSize) {
      abortRequested = false;

      const attempt = (async (): Promise<Travel> => {
        if (active) await endState(active);

        const f = await deps.frame.frame();
        const start = { x: f.x, y: f.y };
        const startSize = { width: f.width, height: f.height };
        const rects = [start, ...via].map((p) => ({ ...p, ...startSize }));
        rects.push({ ...end, ...(endSize ?? startSize) });
        const lefts = rects.map((r) => r.x);
        const tops = rects.map((r) => r.y);
        const rights = rects.map((r) => r.x + r.width);
        const bottoms = rects.map((r) => r.y + r.height);
        const frameRect = {
          x: Math.min(...lefts),
          y: Math.min(...tops),
          width: Math.max(...rights) - Math.min(...lefts),
          height: Math.max(...bottoms) - Math.min(...tops),
        };

        deps.setKeepOnScreenPaused(true);
        try {
          await deps.renderer.resizeWith(
            {
              viewWindow: {
                x: start.x - frameRect.x,
                y: start.y - frameRect.y,
                width: startSize.width,
                height: startSize.height,
              },
            },
            () => deps.frame.setFrame(frameRect),
          );
        } catch (err) {
          deps.renderer.setViewWindow(null);
          deps.setKeepOnScreenPaused(false);
          throw err;
        }
        log.info("travel_begin", {
          start,
          end,
          via,
          ...(endSize && { endSize }),
          frame: frameRect,
        });

        const state: TravelState = {
          origin: { ...start },
          size: startSize,
          frameRect,
          win: undefined as unknown as ScreenWindow,
          ended: false,
          ending: null,
        };
        state.win = makeVirtualWindow(() => state);
        active = state;

        const travel: Travel = { win: state.win, end: () => endState(state) };

        // An abort() that arrived while this was parking ends it right here, before the
        // caller ever sees a travel it did not ask to keep — no caller-timing dependency.
        if (abortRequested) await endState(state);

        return travel;
      })();

      pendingBegin = attempt;
      void attempt
        .finally(() => {
          if (pendingBegin === attempt) pendingBegin = null;
        })
        .catch(() => {
          // A rejection is the caller's to handle via the returned `attempt`; this
          // bookkeeping copy must not surface as an unhandled rejection of its own.
        });

      return attempt;
    },
    current() {
      return active?.win ?? null;
    },
    async abort() {
      if (pendingBegin) {
        abortRequested = true;
        await pendingBegin.catch(() => {});
        return;
      }
      if (active) await endState(active);
    },
  };
}
