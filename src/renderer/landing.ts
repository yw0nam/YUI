/** Her landing bounce on the canvas, and her vanishing from and appearing on it, as CSS animations. */

const LAND_MS = 620;
const VANISH_MS = 180;
const APPEAR_MS = 200;
/** A timer floor past the animation's end, where a host pauses animations. */
const FLOOR_MS = 60;
/** --yui-ease, when the stylesheet that declares it has not loaded. */
const EASE_FALLBACK = "cubic-bezier(0.22, 1, 0.36, 1)";

/** The resolved --yui-ease, or its fallback where no DOM defines it. */
function resolvedEase(): string {
  if (typeof getComputedStyle !== "function" || typeof document === "undefined")
    return EASE_FALLBACK;
  return (
    getComputedStyle(document.documentElement).getPropertyValue("--yui-ease").trim() ||
    EASE_FALLBACK
  );
}

/** The fall down and rebound: each segment's curve sits on the keyframe that starts it. */
function landFrames(ease: string): Keyframe[] {
  return [
    { opacity: 0, transform: "translateY(-24px) scale(1, 1)", easing: "ease-in" },
    { opacity: 1, transform: "translateY(0) scale(1.12, 0.86)", offset: 0.42, easing: ease },
    { transform: "translateY(-6px) scale(0.96, 1.05)", offset: 0.62, easing: "ease-in" },
    { transform: "translateY(0) scale(1.05, 0.95)", offset: 0.8, easing: ease },
    { opacity: 1, transform: "translateY(0) scale(1, 1)" },
  ];
}
const VANISH: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];
const APPEAR: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

type Point = { x: number; y: number };

export function createLanding(
  canvas: HTMLElement,
  getSeatPx: () => Point | null,
): {
  land(origin?: Point): Promise<void>;
  vanish(): Promise<void>;
  appear(): Promise<void>;
} {
  let running: Animation | null = null;

  const stop = (): void => {
    running?.cancel();
    running = null;
    canvas.style.transformOrigin = "";
  };

  /** Plays one animation; a `forwards` fill stays on the canvas until the next animation cancels it. */
  async function play(frames: Keyframe[], opts: KeyframeAnimationOptions & { duration: number }) {
    if (typeof canvas.animate !== "function") return;
    const anim = canvas.animate(frames, opts);
    running = anim;
    let floor: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        anim.finished.then(
          () => {},
          () => {},
        ),
        new Promise<void>((resolve) => {
          floor = setTimeout(resolve, opts.duration + FLOOR_MS);
        }),
      ]);
    } finally {
      if (floor !== undefined) clearTimeout(floor);
    }
    if (opts.fill === "forwards") return;
    // A newer animation owns the canvas now.
    if (running !== anim) return;
    stop();
  }

  const appear = (): Promise<void> => {
    stop();
    return play(APPEAR, { duration: APPEAR_MS, easing: resolvedEase() });
  };

  return {
    land(origin) {
      stop();
      const at = origin ?? getSeatPx();
      if (!at) return Promise.resolve();
      canvas.style.transformOrigin = `${at.x}px ${at.y}px`;
      return play(landFrames(resolvedEase()), { duration: LAND_MS, easing: "linear" });
    },
    vanish() {
      stop();
      return play(VANISH, { duration: VANISH_MS, fill: "forwards", easing: resolvedEase() });
    },
    appear,
  };
}
