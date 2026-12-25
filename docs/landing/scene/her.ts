import { createTier1Engine } from "../../../src/ambient/liveliness/tier1";
import { createRenderer } from "../../../src/renderer";
import { avatar, emotionRegistry, fetchModel, motionRegistry } from "../her/assets";
import { createBody } from "../her/body";
import { createBox } from "../her/box";
import { createClimb } from "../her/climb";
import { type Entrance, enter, watchFeetDown } from "../her/entrance";
import { resizeHer } from "../her/resize";
import { wait } from "../shared/clock";
import { $ } from "../shared/dom";
import { onPause } from "../shared/pause";
import { aside, mouth, preloadSounds, showFace } from "../voice";
import { type Cue, createActing } from "./acting";
import { takeHermesDown } from "./hermes-screen";
import { arrivalX, layout, placeBrowser } from "./layout";
import { herSize, page } from "./page";
import { createPat } from "./pat";
import {
  browserRect,
  cutToPage,
  movedByVisitor,
  onDrag,
  onMoved,
  placeWindow,
  setDraggable,
} from "./window";

const FADE_MS = 200;

export interface HerPlace {
  head: { x: number; y: number };
  where: "standing" | "seated" | "close";
}

export interface Her {
  renderer: ReturnType<typeof createRenderer>;
  box: ReturnType<typeof createBox>;
  load(onProgress: (share: number) => void): Promise<void>;
  enter(): Promise<void>;
  climb(): Promise<void>;
  comeDown(): Promise<void>;
  act(cue: Cue | null): void;
  resized(): Promise<void>;
  layoutInfo(): HerPlace | null;
}

/** Her on the page: loaded, at the floor, on the browser and dropped beside it. */
export function createHer(): Her {
  const el = $("her");
  const handle = $<HTMLButtonElement>("grab");
  const first = herSize();
  const box = createBox(el, {
    ...first,
    x: arrivalX() - first.width / 2,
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
  renderer.onTick(({ elapsed }) => renderer.setMouthOpen(mouth(elapsed * 1000)));
  addEventListener("pointermove", (e) => renderer.setGazeCursor({ x: e.clientX, y: e.clientY }), {
    passive: true,
  });
  document.addEventListener("pointerleave", () => renderer.setGazeCursor(null));

  const acting = createActing(renderer);
  let entering: Entrance | null = null;
  let searchingSeated = false;
  let climbs = 0;
  let placed = false;
  let standOffShare = 0;

  const fade = async (move: () => void | Promise<void>): Promise<void> => {
    el.classList.add("away");
    await wait(FADE_MS);
    await move();
    el.classList.remove("away");
    await wait(FADE_MS);
  };

  function layoutInfo(): HerPlace | null {
    const points = renderer.getTapPoints();
    if (!points?.head) return null;
    const origin = box.origin();
    return {
      head: { x: origin.x + points.head.x, y: origin.y + points.head.y },
      where: body.posture() === "sit" ? "seated" : "standing",
    };
  }

  function relayout(): void {
    layout(layoutInfo());
  }

  /** The Entrance's page: wider on the right by what her box overhangs, so she lands on arrivalX. */
  function entrancePage() {
    const p = page();
    const width = p.width + Math.max(0, arrivalX() + herSize().width / 2 - p.width);
    return { ...p, width };
  }

  function placeBrowserBesideHer(force = false): void {
    if (placed && !force) return;
    const probe = renderer.getPerchProbe();
    const anchor = renderer.getCharacterAnchor();
    if (!probe || !anchor) return;
    const rect = box.rect();
    if (!placed) standOffShare = (avatar.climb.wall_offset_frac * probe.charHpx) / rect.height;
    placed = true;
    const size = herSize();
    const k = size.height / rect.height;
    const at = placeBrowser(rect.x + anchor.x * k, standOffShare * size.height);
    placeWindow(at.x, at.y);
  }

  const patAllowed = () => searchingSeated && body.posture() === "sit";
  const syncPat = () => {
    handle.hidden = !patAllowed();
  };
  const body = createBody({
    renderer,
    box,
    page,
    browser: browserRect,
    onPosture: () => {
      syncPat();
      relayout();
    },
    draggable: (on, limits) => {
      if (on && !searchingSeated) return;
      setDraggable(on, limits);
    },
    fade,
  });
  const climb = createClimb({ renderer, box, page, browser: browserRect, body, fade });

  createPat({
    handle,
    renderer,
    acting,
    enabled: patAllowed,
    speak: () => {
      void aside("pat");
      relayout();
    },
  });

  onMoved(() => {
    body.browserMoved();
    relayout();
  });
  onDrag((dragging) => {
    if (dragging) {
      void aside("drag");
      acting.react("riding");
      relayout();
    } else {
      acting.react(null);
    }
  });

  return {
    renderer,
    box,
    layoutInfo,
    async load(onProgress) {
      const { portrait } = await renderer.loadVRM(await fetchModel(onProgress), { portrait: true });
      showFace(portrait);
      liveliness.setConfig(avatar.liveliness);
      liveliness.start();
    },
    async enter() {
      const stop = new AbortController();
      let slipped = false;
      const slip = () => {
        if (slipped) return;
        slipped = true;
        void takeHermesDown();
      };
      const done = enter({
        renderer,
        box,
        page: entrancePage,
        signal: stop.signal,
        onSlip: slip,
      });
      entering = { stop, done };
      await watchFeetDown({
        renderer,
        done,
        onReveal: () => el.classList.remove("away"),
        onEnd: () => {
          entering = null;
          el.classList.remove("away");
          slip();
          relayout();
        },
        onSlip: slip,
      });
      preloadSounds();
      syncPat();
      relayout();
    },
    async climb() {
      if (entering) await entering.done;
      placeBrowserBesideHer();
      searchingSeated = climbs === 0;
      climbs += 1;
      await climb.climb();
      syncPat();
      relayout();
    },
    async comeDown() {
      searchingSeated = false;
      syncPat();
      await body.comeDown();
      syncPat();
      relayout();
    },
    act(cue) {
      acting.act(cue);
    },
    async resized() {
      await resizeHer({
        box,
        size: herSize,
        body,
        renderer,
        entrance: () => entering,
        endClimb: () => climb.end(),
        seatOnBrowser: () => climb.seat(),
        freezeFall: () => body.freezeFall(),
        seated: () => body.posture() === "sit",
        browser: {
          placed: () => placed,
          moved: movedByVisitor,
          place: () => placeBrowserBesideHer(true),
          cut: cutToPage,
        },
        layout: relayout,
      });
    },
  };
}
