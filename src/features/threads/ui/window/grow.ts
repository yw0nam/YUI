/**
 * The Threads window's grow and shrink: the panel clipped from the chip's rect to its own while its
 * content fades in over the grow's last 100ms, the jelly an automatic open adds beside it, and the
 * recovery a close or a hop runs from wherever a bounce left the panel. Under reduced motion, or
 * with no chip to grow from, it shows and hides at once.
 */

import { prefersReducedMotion } from "../../../../ambient/liveliness/tier1";
import type { ScreenRect } from "../../../../contract";
import { THREADS_PANEL_INSET_PX } from "../../../../io/window/geometry/threads-position";

const GROW_MS = 280;
/** The content's fade starts inside the grow and ends with it. */
const FADE_IN_DELAY_MS = 180;
const FADE_IN_MS = 100;
const FADE_OUT_MS = 90;
const SHRINK_MS = 220;
const JELLY_MS = 560;
/** A bounce's way back to rest after an interruption. */
const RECOVER_MS = 140;
/** A timer floor past each animation's end, where a host pauses animations. */
const FLOOR_MS = 60;

export interface GrowParts {
  /** Shown while it carries `is-open`. */
  root: HTMLElement;
  panel: HTMLElement;
  content: HTMLElement;
}

/** One animation with the promise that settles with it, or with its floor where a host pauses it. */
export interface RunHandle {
  anim: Animation;
  done: Promise<void>;
  cancel(): void;
}

const ease = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue("--yui-ease").trim() || "ease-out";

function stop(anim: Animation): void {
  if (typeof anim.cancel === "function") anim.cancel();
}

export function run(
  el: HTMLElement,
  frames: Keyframe[],
  ms: number,
  easing = ease(),
  delay = 0,
): RunHandle {
  const anim = el.animate(frames, {
    duration: ms,
    delay,
    easing,
    fill: delay > 0 ? "both" : "forwards",
  });
  let floor: ReturnType<typeof setTimeout> | null = null;
  const done = new Promise<void>((resolve) => {
    const settle = (): void => {
      if (floor !== null) clearTimeout(floor);
      floor = null;
      resolve();
    };
    anim.finished.then(settle, settle);
    floor = setTimeout(settle, delay + ms + FLOOR_MS);
  });
  return { anim, done, cancel: () => stop(anim) };
}

/** A squash, stretch or recovery running detached from the step that started it. */
interface Bounce {
  kind: "jelly" | "recovery";
  anim: Animation;
  floor: ReturnType<typeof setTimeout> | null;
  cancel(): void;
}

/** The panel's one live bounce; a later step supersedes it, so an older settle must not clean up. */
const bounces = new WeakMap<HTMLElement, Bounce>();

function track(
  panel: HTMLElement,
  kind: Bounce["kind"],
  anim: Animation,
  floorMs: number,
  settled: () => void,
): void {
  const entry: Bounce = {
    kind,
    anim,
    floor: null,
    cancel(): void {
      if (entry.floor !== null) clearTimeout(entry.floor);
      entry.floor = null;
      stop(anim);
    },
  };
  const finish = (): void => {
    if (bounces.get(panel) !== entry) return;
    bounces.delete(panel);
    entry.cancel();
    settled();
  };
  bounces.set(panel, entry);
  entry.floor = setTimeout(finish, floorMs);
  anim.finished.then(finish, finish);
}

/**
 * Stops the panel's live bounce: a jelly is sampled first, and `recover` runs the panel back to rest
 * from where it stood. `keepOrigin` leaves the sampled jelly's transform origin for a step that
 * replays its matrix. Returns the sampled transform, or null.
 */
export function cancelBounce(
  panel: HTMLElement,
  opts: { recover?: boolean; keepOrigin?: boolean } = {},
): string | null {
  const active = bounces.get(panel);
  let sampled: string | null = null;
  if (active) {
    bounces.delete(panel);
    if (active.kind === "jelly") {
      const transform = getComputedStyle(panel).transform;
      if (transform && transform !== "none") sampled = transform;
    }
    active.cancel();
  }
  const from = sampled;
  const recover =
    opts.recover === true &&
    from !== null &&
    !prefersReducedMotion() &&
    typeof panel.animate === "function";
  if (recover) {
    const anim = panel.animate([{ transform: from }, { transform: "none" }], {
      duration: RECOVER_MS,
      easing: ease(),
      fill: "forwards",
    });
    track(panel, "recovery", anim, RECOVER_MS + FLOOR_MS, () => {
      panel.style.transformOrigin = "";
    });
  } else if (!(opts.keepOrigin === true && from !== null)) {
    panel.style.transformOrigin = "";
  }
  return sampled;
}

/** `rect` (window-local px) as a clip of `panel`, round like a pill; null clips to the panel itself. */
function clip(panel: HTMLElement, rect: ScreenRect | null): string {
  if (!rect) return `inset(0px 0px 0px 0px round ${getComputedStyle(panel).borderTopLeftRadius})`;
  const box = panel.getBoundingClientRect();
  const top = Math.max(0, rect.y - box.top);
  const left = Math.max(0, rect.x - box.left);
  const right = Math.max(0, box.right - rect.x - rect.width);
  const bottom = Math.max(0, box.bottom - rect.y - rect.height);
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 999px)`;
}

/** A damped squash and stretch about the panel's top edge, at most the inset past each other edge. */
function jelly(panel: HTMLElement): void {
  const { width, height } = panel.getBoundingClientRect();
  const ax = Math.min(0.04, (2 * THREADS_PANEL_INSET_PX) / width);
  const ay = Math.min(0.03, THREADS_PANEL_INSET_PX / height);
  const scale = (x: number, y: number) => ({ transform: `scale(${x}, ${y})` });
  panel.style.transformOrigin = "50% 0%";
  const anim = panel.animate(
    [
      scale(1, 1),
      { ...scale(1 + ax, 1 - (5 * ay) / 3), offset: 0.25 },
      { ...scale(1 - ax / 2, 1 + ay), offset: 0.5 },
      { ...scale(1 + ax / 4, 1 - ay / 3), offset: 0.75 },
      scale(1, 1),
    ],
    { duration: JELLY_MS, easing: "ease-out", fill: "forwards" },
  );
  track(panel, "jelly", anim, JELLY_MS + FLOOR_MS, () => {
    panel.style.transformOrigin = "";
  });
}

export async function growOpen(
  parts: GrowParts,
  from: ScreenRect | null,
  opts: { jelly?: boolean } = {},
): Promise<void> {
  const { root, panel, content } = parts;
  // A jelly still running from the last open would fight the clip, so it goes first.
  cancelBounce(panel, { recover: false });
  const animate = from !== null && !prefersReducedMotion() && typeof panel.animate === "function";
  if (animate) {
    panel.style.clipPath = clip(panel, from);
    content.style.opacity = "0";
  }
  root.classList.add("is-open");
  if (!animate) return;
  const clipRun = run(
    panel,
    [{ clipPath: clip(panel, from) }, { clipPath: clip(panel, null) }],
    GROW_MS,
  );
  const fadeRun = run(
    content,
    [{ opacity: 0 }, { opacity: 1 }],
    FADE_IN_MS,
    undefined,
    FADE_IN_DELAY_MS,
  );
  await Promise.all([clipRun.done, fadeRun.done]);
  clipRun.cancel();
  fadeRun.cancel();
  panel.style.clipPath = "";
  content.style.opacity = "";
  // The jelly plays on beside the open; the window is usable while it does.
  if (opts.jelly) jelly(panel);
}

export async function shrinkClose(parts: GrowParts, to: ScreenRect | null): Promise<void> {
  const { root, panel, content } = parts;
  const animate = to !== null && !prefersReducedMotion() && typeof panel.animate === "function";
  // An interrupted jelly is sampled and walked back to rest while the panel closes.
  cancelBounce(panel, { recover: animate });
  if (animate) {
    const fade = run(content, [{ opacity: 1 }, { opacity: 0 }], FADE_OUT_MS);
    const shrink = run(
      panel,
      [{ clipPath: clip(panel, null) }, { clipPath: clip(panel, to) }],
      SHRINK_MS,
    );
    await Promise.all([fade.done, shrink.done]);
    fade.cancel();
    shrink.cancel();
  }
  root.classList.remove("is-open");
  panel.style.transformOrigin = "";
  panel.style.clipPath = "";
  content.style.opacity = "";
}
