import { createTier1Engine } from "../../../src/ambient/liveliness/tier1";
import { createRenderer } from "../../../src/renderer";
import { avatar, emotionRegistry, fetchModel, motionRegistry } from "../her/assets";
import { createBody } from "../her/body";
import { createBox } from "../her/box";
import { type Entrance, enter, watchFeetDown } from "../her/entrance";
import { resizeHer } from "../her/resize";
import { $ } from "../shared/dom";
import { onPause } from "../shared/pause";
import { mouth, showFace } from "../voice";
import { createGrab } from "./grab";
import { herSize, narrow, page } from "./page";
import { seatPoint, terminalRect } from "./terminal";

type Point = { x: number; y: number };

/** Her on the page: loaded, climbing in, dragged by the visitor, seated on the terminal. */
export function createHer() {
  const el = $("her"),
    handle = $("grab");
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
  onPause((paused) => {
    if (paused) renderer.suspend();
    else renderer.resume();
  });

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
  renderer.onTick(({ elapsed }) => renderer.setMouthOpen(mouth(elapsed * 1000)));
  addEventListener("pointermove", (e) => renderer.setGazeCursor({ x: e.clientX, y: e.clientY }), {
    passive: true,
  });
  document.addEventListener("pointerleave", () => renderer.setGazeCursor(null));

  let entering: Entrance | null = null;
  const controls = createGrab({
    handle,
    body,
    renderer,
    entrance: () => entering,
    seatAt: () => seatPoint().x,
  });

  return {
    renderer,
    seat: controls.seat,
    terminalMoved: () => body.terminalMoved(),
    resized() {
      resizeHer({
        box,
        size: herSize,
        body,
        renderer,
        entrance: () => entering,
      });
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
      await watchFeetDown({
        renderer,
        done,
        onReveal: () => el.classList.remove("away"),
        onEnd: () => {
          entering = null;
          el.classList.remove("away");
        },
      });
      handle.hidden = false;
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
