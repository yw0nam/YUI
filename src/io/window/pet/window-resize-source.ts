/**
 * window-resize-source — Ctrl+wheel over the character resizes the pet window.
 *
 * The pet window is resizable but unreachable by OS edge-drag: everything
 * outside the character silhouette is click-through, and dragging on the
 * silhouette moves the window. Ctrl+wheel is the explicit resize gesture —
 * it only fires while the cursor is on the character (the hit-test disables
 * click-through there), scales both dimensions by a per-notch step with the
 * aspect ratio preserved, and re-anchors so the bottom-center (feet) stays
 * fixed. Ignored while perched: the seat pin owns window-local geometry.
 *
 * Tauri deps are injected (same seam style as window-drop-source) so the
 * module is unit-testable without the Tauri runtime. Never throws to the
 * caller — failures degrade to a warn log.
 */

import { createLogger } from "../../../logger";
import type { ReadFootprint } from "../geometry/footprint";
import type { ScreenWindow } from "../geometry/screen-geometry";

const log = createLogger("window-resize");

/** Per-notch scale step (wheel up = ×step, wheel down = ÷step). */
export const RESIZE_STEP = 1.06;
/** Screen-point size clamps — both dimensions must stay inside on every step. */
export const MIN_LOGICAL = { width: 160, height: 240 };
export const MAX_LOGICAL = { width: 2400, height: 1800 };

/** Below this |factor − 1| a step is a no-op (already clamped to the wall). */
const NOOP_EPS = 1e-6;

interface Bounds {
  pos: { x: number; y: number };
  size: { width: number; height: number };
}

/** Wheel deltaY sign → scale factor: up (negative) grows, down shrinks. */
export function stepFactor(deltaY: number): number {
  return deltaY < 0 ? RESIZE_STEP : 1 / RESIZE_STEP;
}

/**
 * Next window bounds for a scale step, aspect kept within [MIN_LOGICAL, MAX_LOGICAL], with `feet` (default
 * bottom centre) held at the same screen point; null for a no-op step. A peek pin drifts her x by its offset × (1 − f).
 * The bounds are whole points, because macOS rounds a fractional frame's bottom edge and height up (#2422).
 */
export function nextBounds(
  pos: { x: number; y: number },
  size: { width: number; height: number },
  factor: number,
  feet: { x: number; y: number } = { x: size.width / 2, y: size.height },
): Bounds | null {
  if (size.width <= 0 || size.height <= 0 || !Number.isFinite(factor)) return null;
  const fMin = Math.max(MIN_LOGICAL.width / size.width, MIN_LOGICAL.height / size.height);
  const fMax = Math.min(MAX_LOGICAL.width / size.width, MAX_LOGICAL.height / size.height);
  if (fMin > fMax) return null;
  const f = Math.min(Math.max(factor, fMin), fMax);
  if (Math.abs(f - 1) < NOOP_EPS) return null;
  // An even width keeps her centred feet on a whole point, so rounding x never ties one way.
  const width = 2 * Math.round((size.width * f) / 2);
  const height = Math.round(size.height * f);
  if (width === size.width && height === size.height) return null;
  return {
    pos: {
      x: Math.round(pos.x + feet.x * (1 - width / size.width)),
      y: Math.round(pos.y + feet.y * (1 - height / size.height)),
    },
    size: { width, height },
  };
}

/** The window reads and writes the resize needs, in screen points. */
type ResizeWindow = Pick<ScreenWindow, "frame" | "setFrame">;

/** Wheel-event target seam (defaults to the global window). */
interface WheelTarget {
  addEventListener(
    type: "wheel",
    handler: (e: WheelEvent) => void,
    opts?: AddEventListenerOptions,
  ): void;
  removeEventListener(type: "wheel", handler: (e: WheelEvent) => void): void;
}

interface WindowResizeSourceDeps {
  renderer: { isPerched(): boolean };
  footprint: ReadFootprint;
  /** Resolve the pet window (lazily — `getCurrentWindow()` throws off-Tauri). */
  getWindow: () => ResizeWindow;
  /** True while the resize gesture is ignored. */
  isLocked?: () => boolean;
  /** The applied rounded screen-point bounds — the window-geometry store's record. */
  onApplied?: (bounds: { x: number; y: number; width: number; height: number }) => void;
  /** Event target (injectable for tests). */
  target?: WheelTarget;
}

interface WindowResizeSource {
  /** Settles once the resize writes already accepted have landed and been told to `onApplied`. */
  settled(): Promise<void>;
  /** Register the wheel listener. Idempotent. */
  start(): void;
  /** Unregister the wheel listener. */
  stop(): void;
}

export function createWindowResizeSource(deps: WindowResizeSourceDeps): WindowResizeSource {
  const { renderer, getWindow } = deps;
  const target: WheelTarget = deps.target ?? window;

  let listening = false;
  // Steps accumulate multiplicatively while a bounds read/write is in flight,
  // so rapid notches coalesce instead of racing stale reads.
  let pendingFactor = 1;
  let inFlight = false;
  let flushing: Promise<void> = Promise.resolve();

  async function flush(): Promise<void> {
    if (inFlight) return;
    inFlight = true;
    try {
      while (Math.abs(pendingFactor - 1) >= NOOP_EPS) {
        const factor = pendingFactor;
        pendingFactor = 1;
        const win = getWindow();
        const [frame, fp] = await Promise.all([win.frame(), deps.footprint()]);
        const feet = fp ? { x: fp.feet.x - frame.x, y: fp.feet.y - frame.y } : undefined;
        const next = nextBounds(
          { x: frame.x, y: frame.y },
          { width: frame.width, height: frame.height },
          factor,
          feet,
        );
        if (next) {
          await win.setFrame({
            x: next.pos.x,
            y: next.pos.y,
            width: next.size.width,
            height: next.size.height,
          });
          const applied = {
            x: Math.round(next.pos.x),
            y: Math.round(next.pos.y),
            width: Math.round(next.size.width),
            height: Math.round(next.size.height),
          };
          log.debug("resize.applied", applied);
          deps.onApplied?.(applied);
        }
      }
    } catch (err) {
      pendingFactor = 1;
      log.warn("resize_failed", { degrade: true, error: String(err) });
    } finally {
      inFlight = false;
    }
  }

  function onWheel(e: WheelEvent): void {
    if (!e.ctrlKey) return;
    // Always claim ctrl+wheel on the character: the webview's own page-zoom
    // must never fire, perched or not.
    e.preventDefault();
    if (renderer.isPerched()) return;
    if (deps.isLocked?.()) return;
    if (e.deltaY === 0) return;
    pendingFactor *= stepFactor(e.deltaY);
    if (!inFlight) flushing = flush();
  }

  return {
    settled: () => flushing,
    start() {
      if (listening) return;
      listening = true;
      target.addEventListener("wheel", onWheel, { passive: false });
    },
    stop() {
      if (!listening) return;
      listening = false;
      target.removeEventListener("wheel", onWheel);
    },
  };
}
