import { createTier1Engine } from "../../../src/ambient/liveliness/tier1";
import { createRenderer, type FaceLease, type MotionClaim } from "../../../src/renderer";
import { avatar, emotionRegistry, fetchModel, motionRegistry } from "../her/assets";
import { createBody } from "../her/body";
import { createBox } from "../her/box";
import { enter } from "../her/entrance";
import { $, moveTo } from "../shared/dom";
import { mouth, showFace } from "../voice";
import { herSize, narrow, page } from "./page";
import { terminalRect } from "./terminal";

const PRESS_MOVE_PX = 4;
const PAT_AFTER_MS = 300;
/** When her feet are down in entrance_pop.vrma: her hips stop rising and falling from here. */
const POP_LANDS_S = 1.3;

type Point = { x: number; y: number };
type PatHold = { claim: MotionClaim | null; face: FaceLease };

/** Her on the page: loaded, climbing in, dragged by the visitor, seated on the terminal. */
export function createHer() {
  const el = $("her"),
    grab = $("grab");
  const first = herSize();
  const box = createBox(el, {
    ...first,
    x: page().width * (narrow() ? 0.5 : 0.76) - first.width / 2,
    y: page().height - first.height,
  });
  const renderer = createRenderer({
    mount: el,
    motionRegistry,
    emotionRegistry,
    framing: avatar.framing,
    gaze: avatar.gaze,
    hitTestThreshold: avatar.hit_test.alpha_threshold,
  });
  const liveliness = createTier1Engine(renderer);

  let sat = () => {};
  const body = createBody({
    renderer,
    box,
    page,
    terminal: terminalRect,
    onPosture: (posture) => {
      if (posture === "sit") sat();
    },
  });
  /** Lays the drag handle over her as she is drawn now. */
  function coverHer() {
    const points = renderer.getTapPoints();
    if (!points?.head || !points.hips) return;
    const { head, hips, charHpx } = points,
      top = head.y - 0.16 * charHpx,
      width = 0.42 * charHpx;
    moveTo(grab, hips.x - width / 2, top);
    grab.style.width = `${width}px`;
    grab.style.height = `${hips.y + 0.5 * charHpx - top}px`;
  }
  renderer.onTick(({ elapsed }) => {
    coverHer();
    renderer.setMouthOpen(mouth(elapsed * 1000));
  });
  addEventListener("pointermove", (e) => renderer.setGazeCursor({ x: e.clientX, y: e.clientY }), {
    passive: true,
  });
  document.addEventListener("pointerleave", () => renderer.setGazeCursor(null));

  let entering: { stop: AbortController; done: Promise<void> } | null = null;
  let press: { x: number; y: number; dragged: boolean; pat: PatHold | null; timer: number } | null =
    null;

  grab.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    grab.setPointerCapture(e.pointerId);
    const now = {
      x: e.clientX,
      y: e.clientY,
      dragged: false,
      pat: null as PatHold | null,
      timer: 0,
    };
    now.timer = window.setTimeout(() => {
      if (body.posture() === "fall" || entering) return;
      now.pat = {
        claim: renderer.playMotion({ id: "head_pat" }),
        face: renderer.showFace({ id: "relaxed" }),
      };
    }, PAT_AFTER_MS);
    press = now;
  });
  grab.addEventListener("pointermove", (e) => {
    if (!press || press.pat) return;
    const at = { x: e.clientX, y: e.clientY };
    if (!press.dragged && Math.hypot(at.x - press.x, at.y - press.y) >= PRESS_MOVE_PX) {
      press.dragged = true;
      clearTimeout(press.timer);
      const from = press;
      if (entering) {
        entering.stop.abort();
        void entering.done.then(() => {
          if (press === from) body.grab(from);
        });
      } else body.grab(from);
    }
    if (press.dragged && body.posture() === "drag") body.dragTo(at);
  });
  grab.addEventListener("lostpointercapture", () => {
    if (!press) return;
    clearTimeout(press.timer);
    if (body.posture() === "drag") body.release();
    press.pat?.claim?.release();
    press.pat?.face.release();
    press = null;
  });
  grab.addEventListener("keydown", (e) => {
    if ((e.key !== "Enter" && e.key !== " ") || body.posture() === "sit") return;
    e.preventDefault();
    entering?.stop.abort();
    void Promise.resolve(entering?.done).then(() => body.seat());
  });

  return {
    renderer,
    terminalMoved: () => body.terminalMoved(),
    resized() {
      const { width, height } = herSize(),
        { x, y } = box.rect();
      void box.setFrame({ x, y, width, height });
      body.resized();
    },
    async load(onProgress: (share: number) => void) {
      const { portrait } = await renderer.loadVRM(await fetchModel(onProgress), { portrait: true });
      showFace(portrait);
      liveliness.setConfig(avatar.liveliness);
      liveliness.start();
    },
    /** Settles when she stands on the floor and can be dragged, while she still waves. */
    async enter() {
      const stop = new AbortController();
      const done = enter({ renderer, box, page, signal: stop.signal });
      entering = { stop, done };
      await new Promise<void>((landed) => {
        const off = renderer.onTick(() => {
          const clip = renderer.getCurrentMotion()?.id,
            time = renderer.getCurrentMotionTime() ?? 0;
          if (clip === "entrance_peek" && time > 0) el.classList.remove("away");
          if (clip === "entrance_pop" && time >= POP_LANDS_S) landed();
        });
        void done.finally(() => {
          entering = null;
          el.classList.remove("away");
          off();
          landed();
        });
      });
      grab.hidden = false;
    },
    seated: () =>
      new Promise<void>((resolve) => {
        if (body.posture() === "sit") resolve();
        else sat = resolve;
      }),
    smile: () => {
      renderer.showFace({ id: "happy" }).releaseAfterHold();
    },
    /** Her waist on the page; null while she is dragged. */
    waist(): Point | null {
      const hips = renderer.getTapPoints()?.hips;
      if (!hips || body.posture() === "drag") return null;
      const { x, y } = box.rect();
      return { x: x + hips.x, y: y + hips.y };
    },
  };
}
