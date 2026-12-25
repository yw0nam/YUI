import type { FaceLease, MotionClaim, Renderer } from "../../../src/renderer";
import type { Body } from "../her/body";
import { moveTo } from "../shared/dom";
import { setPaused } from "../shared/pause";

const PRESS_MOVE_PX = 4;
const PAT_AFTER_MS = 300;

/** The Entrance as it runs: its stop signal and the promise that settles when it has ended. */
export interface Entrance {
  stop: AbortController;
  done: Promise<void>;
}

export interface GrabDeps {
  handle: HTMLElement;
  body: Pick<Body, "posture" | "grab" | "dragTo" | "release" | "seat">;
  renderer: Pick<Renderer, "playMotion" | "showFace" | "getTapPoints" | "onTick">;
  /** The Entrance that may still run, if any. */
  entrance: () => Entrance | null;
  /** The terminal's seat point x on the page. */
  seatAt: () => number;
}

export interface Grab {
  /** What Enter does: seats her at the terminal's seat point. */
  seat(): void;
}

type PatHold = { claim: MotionClaim | null; face: FaceLease };

export function createGrab({ handle, body, renderer, entrance, seatAt }: GrabDeps): Grab {
  let press: { x: number; y: number; dragged: boolean; pat: PatHold | null; timer: number } | null =
    null;

  /** Lays the drag handle over her as she is drawn now. */
  function coverHer() {
    const points = renderer.getTapPoints();
    if (!points?.head || !points.hips) return;
    const { head, hips, charHpx } = points,
      top = head.y - 0.16 * charHpx,
      width = 0.42 * charHpx;
    moveTo(handle, hips.x - width / 2, top);
    handle.style.width = `${width}px`;
    handle.style.height = `${hips.y + 0.5 * charHpx - top}px`;
  }
  renderer.onTick(coverHer);

  /** Stops an Entrance that plays, then seats her at the terminal's seat point. */
  function seat(): void {
    setPaused(false);
    const running = entrance();
    running?.stop.abort();
    void Promise.resolve(running?.done).then(() => body.seat(seatAt()));
  }

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    handle.setPointerCapture(e.pointerId);
    const now = {
      x: e.clientX,
      y: e.clientY,
      dragged: false,
      pat: null as PatHold | null,
      timer: 0,
    };
    now.timer = window.setTimeout(() => {
      if (body.posture() === "fall" || entrance()) return;
      now.pat = {
        claim: renderer.playMotion({ id: "head_pat" }),
        face: renderer.showFace({ id: "relaxed" }),
      };
    }, PAT_AFTER_MS);
    press = now;
  });
  handle.addEventListener("pointermove", (e) => {
    if (!press || press.pat) return;
    const at = { x: e.clientX, y: e.clientY };
    if (!press.dragged && Math.hypot(at.x - press.x, at.y - press.y) >= PRESS_MOVE_PX) {
      press.dragged = true;
      clearTimeout(press.timer);
      setPaused(false);
      const from = press;
      const running = entrance();
      if (running) {
        running.stop.abort();
        void running.done.then(() => {
          if (press === from) body.grab(from);
        });
      } else body.grab(from);
    }
    if (press.dragged && body.posture() === "drag") body.dragTo(at);
  });
  handle.addEventListener("lostpointercapture", () => {
    if (!press) return;
    clearTimeout(press.timer);
    if (body.posture() === "drag") body.release();
    press.pat?.claim?.release();
    press.pat?.face.release();
    press = null;
  });
  handle.addEventListener("click", (e) => {
    if (e.detail !== 0 || body.posture() === "sit") return;
    seat();
  });

  return { seat };
}
