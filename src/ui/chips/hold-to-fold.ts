/**
 * Hold-to-fold — a press held past FOLD_PRESS_MS folds the chips; the release's click is swallowed.
 * While the press lasts a neutral ring traces the chip's perimeter, fading in place under reduced motion.
 */

import "./hold-to-fold.css";
import { prefersReducedMotion } from "../../ambient/liveliness/tier1";

/** How long a press must hold before it folds. */
const FOLD_PRESS_MS = 500;
/** How long the ring takes to trace the chip's perimeter, or to fade in under reduced motion. */
const RING_SWEEP_MS = 500;
/** How long the ring takes to leave on a release, a cancel or the fold. */
const RING_RELEASE_MS = 140;
/** A chip with no layout to measure, as in jsdom, still gets a sane pill. */
const RING_FALLBACK = { width: 100, height: 32 };
/** The ring's stroke, inset by half of it so the svg's edge clips none of the line. */
const RING_STROKE_PX = 1.5;
/** Inner buttons that act on their own, so a press on one never starts a fold. */
const SECONDARY_BUTTONS = "button.yui-sigchip__x, button.yui-sigchip__more";
/** The chip class that anchors the ring and keeps it above the chip's own material. */
const RING_HOST_CLASS = "yui-hold-ring-host";
const SVG_NS = "http://www.w3.org/2000/svg";

interface Ring {
  host: HTMLElement;
  svg: SVGSVGElement;
  rect: SVGRectElement;
  /** The trace, or the fade in, running while the press holds. */
  sweep: Animation | null;
  /** The fade out that ends a press. */
  fade: Animation | null;
  /** Whether a press still owns the ring, so it leaves once. */
  live: boolean;
  /** Whether the press ran under reduced motion, so its release matches its sweep. */
  reduced: boolean;
}

/** One animation where the host has Web Animations, else nothing. */
function trace(
  el: Element,
  frames: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  return typeof el.animate === "function" ? el.animate(frames, options) : null;
}

const ease = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue("--yui-ease").trim() || "ease-out";

export function holdToFold(
  el: HTMLElement,
  collapsed: { setCollapsed(collapsed: boolean): void },
): {
  /** True once for the click that ends a fold hold. */
  swallowClick(): boolean;
  dispose(): void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let folded = false;
  let activePointerId: number | null = null;
  let ring: Ring | null = null;

  function clear(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  /** The ring's overlay, injected once and kept out of the chip's flow. */
  function ensureRing(): Ring {
    if (ring) return ring;
    el.classList.add(RING_HOST_CLASS);
    const host = document.createElement("span");
    host.className = "yui-hold-ring";
    host.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "yui-hold-ring__svg");
    svg.setAttribute("preserveAspectRatio", "none");
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("class", "yui-hold-ring__rect");
    rect.setAttribute("pathLength", "100");
    svg.append(rect);
    host.append(svg);
    el.append(host);
    ring = { host, svg, rect, sweep: null, fade: null, live: false, reduced: false };
    return ring;
  }

  /** Sizes the ring to the chip's padding box, or to a pill when the host has no layout. */
  function sizeRing(r: Ring): void {
    const width = el.clientWidth || RING_FALLBACK.width;
    const height = el.clientHeight || RING_FALLBACK.height;
    const inset = RING_STROKE_PX / 2;
    r.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    r.rect.setAttribute("x", String(inset));
    r.rect.setAttribute("y", String(inset));
    r.rect.setAttribute("width", String(Math.max(0, width - RING_STROKE_PX)));
    r.rect.setAttribute("height", String(Math.max(0, height - RING_STROKE_PX)));
    r.rect.setAttribute("rx", String(Math.max(0, Math.min(width, height) / 2 - inset)));
  }

  function startRing(): void {
    const r = ensureRing();
    sizeRing(r);
    r.sweep?.cancel();
    r.fade?.cancel();
    r.fade = null;
    r.live = true;
    const reduced = prefersReducedMotion();
    r.reduced = reduced;
    r.rect.style.strokeDashoffset = reduced ? "0" : "100";
    r.host.style.opacity = "1";
    r.sweep = trace(
      r.rect,
      reduced
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, strokeDashoffset: "100" },
            { opacity: 1, strokeDashoffset: "0" },
          ],
      { duration: RING_SWEEP_MS, easing: "linear", fill: "forwards" },
    );
  }

  /** Retracts the ring from wherever the sweep stands, then drops it from the chip's paint. */
  function releaseRing(): void {
    const r = ring;
    if (!r?.live) return;
    r.live = false;
    const target = r.reduced ? "0" : "100";
    r.fade?.cancel();
    const fade = trace(r.rect, [{}, { opacity: 0, strokeDashoffset: target }], {
      duration: RING_RELEASE_MS,
      easing: ease(),
      fill: "forwards",
    });
    r.fade = fade;
    const settle = (): void => {
      if (r.fade !== fade) return;
      r.fade = null;
      r.sweep?.cancel();
      r.sweep = null;
      r.host.style.opacity = "0";
      r.rect.style.strokeDashoffset = target;
    };
    if (fade) void fade.finished.then(settle, settle);
    else settle();
  }

  function fold(): void {
    timer = null;
    folded = true;
    // The fold may re-lay-out or hide the chip, so no pointer end reaches it; a held pointer id
    // would then ignore every later press. `swallowClick` reads `folded`, not this.
    activePointerId = null;
    collapsed.setCollapsed(true);
    releaseRing();
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (activePointerId !== null) return;
    if (e.target instanceof Element && e.target.closest(SECONDARY_BUTTONS)) return;
    activePointerId = e.pointerId;
    folded = false;
    startRing();
    clear();
    timer = setTimeout(fold, FOLD_PRESS_MS);
  }

  function onPointerEnd(e: PointerEvent): void {
    if (e.pointerId !== activePointerId) return;
    // A move onto a descendant is no leave, whatever the host reports.
    const to = e.relatedTarget;
    if (e.type === "pointerleave" && to instanceof Node && el.contains(to)) return;
    activePointerId = null;
    clear();
    releaseRing();
  }

  const ends = ["pointerup", "pointercancel", "pointerleave"] as const;
  el.addEventListener("pointerdown", onPointerDown);
  for (const type of ends) el.addEventListener(type, onPointerEnd);

  return {
    swallowClick(): boolean {
      const swallow = folded;
      folded = false;
      return swallow;
    },
    dispose(): void {
      clear();
      activePointerId = null;
      if (ring) {
        ring.sweep?.cancel();
        ring.fade?.cancel();
        ring.host.remove();
        el.classList.remove(RING_HOST_CLASS);
        ring = null;
      }
      el.removeEventListener("pointerdown", onPointerDown);
      for (const type of ends) el.removeEventListener(type, onPointerEnd);
    },
  };
}
