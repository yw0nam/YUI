import type { ScreenRect } from "../../../src/contract";
import { HELD_PILL_CLIP_IDS, type HeldPillEvent, type Renderer } from "../../../src/renderer";
import { easeInOut } from "../../../src/renderer/motion/yaw/body-yaw";
import { iconMarkup } from "../../../src/ui/glyph/icon/icon-markup";
import type { Box } from "../her/box";
import { wait } from "../shared/clock";
import { $, reduced, show } from "../shared/dom";
import { setPaused } from "../shared/pause";
import { createFace } from "./acting";
import { handFocus } from "./focus";
import { glide } from "./glide";
import { arrange, type CloseUp, closeUp, leanIn, quitOnRight } from "./layout";
import { herSize, page } from "./page";

const CLOSER_MS = 800;
/** Her whole height by the seat probe's, which ends under her hair. */
const WHOLE = 1.166;
/** The button's flight into her hands; the app hands its own over in the same time. */
const HANDS_MS = 180;
const LEVEL = Math.PI / 2;
/** The camera's angle from straight above while she looks up to the visitor, in radians. */
const ABOVE = 1.3;
const CHIN_UP_DEG = 30;
/** Her second sentence; then she waits for the answer with her lips closed. */
const ASKS_MS = 2200;
const LABELS = { label: "Quit", heldLabel: "Quit?" };

const el = $<HTMLButtonElement>("quit");
el.innerHTML = `${iconMarkup("quit", 24)}<span>Quit</span>`;
const browser = $("browser");
const nextChoice = () => browser.querySelector<HTMLElement>(".play:enabled") ?? browser;

const pressed = new Promise<void>((resolve) => {
  el.addEventListener("click", () => {
    setPaused(false);
    resolve();
  });
});

type Deps = {
  renderer: Pick<
    Renderer,
    | "showFace"
    | "preloadMotion"
    | "setHeldPill"
    | "onHeldPill"
    | "setGazeAversion"
    | "setOrbit"
    | "setViewWindow"
    | "getCharacterAnchor"
    | "getPerchProbe"
  >;
  box: Box;
  /** Settles when no resize moves her any more. */
  settled(): Promise<void>;
};

/** The Quit button, and what she does with it. */
export function createQuit({ renderer, box, settled }: Deps) {
  const face = createFace(renderer);
  let turn = 0;
  /** Her feet, her whole height and her way to the browser's edge, by her canvas's height at her own size. */
  let me = { x: 0, foot: 0, tall: 0, edge: 0 };
  /** Her own place, the close one, her canvas over the whole way, and how far she has come, 0 to 1. */
  let way: { home: ScreenRect; to: CloseUp; park: ScreenRect; share: number } | null = null;

  function draw(share: number) {
    if (!way) return;
    way.share = share;
    const { home, to, park } = way;
    const mix = (from: number, end: number) => from + (end - from) * share;
    const k = mix(1, to.height / (me.tall * home.height));
    const x = me.x * home.height;
    const hair = (me.foot - me.tall) * home.height;
    renderer.setViewWindow({
      x: mix(home.x + x, to.x) - x * k - park.x,
      y: mix(home.y + hair, to.top) - hair * k - park.y,
      width: home.width * k,
      height: home.height * k,
    });
  }
  /** Parks her canvas over the whole way once, so that it never changes its size on the way. */
  function chart(home: ScreenRect, share: number) {
    const p = page();
    const to = closeUp();
    const left = Math.max(0, Math.min(home.x, to.x - 0.24 * to.height));
    const right = Math.min(p.width, Math.max(home.x + home.width, to.x + 0.24 * to.height));
    const top = Math.max(0, Math.min(home.y, to.top - 0.07 * to.height));
    const park = { x: left, y: top, width: right - left, height: p.height - top };
    void box.setFrame(park);
    way = { home, to, park, share };
    draw(share);
    leanIn(to);
  }
  const move = (from: number, to: number): Promise<void> =>
    glide(CLOSER_MS, (share) => draw(from + (to - from) * easeInOut(share)));
  async function come(): Promise<void> {
    const home = box.rect();
    const feet = renderer.getCharacterAnchor();
    const probe = renderer.getPerchProbe();
    if (!feet || !probe) return;
    me = {
      x: feet.x / home.height,
      foot: feet.y / home.height,
      tall: (probe.charHpx * WHOLE) / home.height,
      edge: (home.x + feet.x - browser.getBoundingClientRect().right) / home.height,
    };
    chart(home, 0);
    renderer.setGazeAversion({ yawDeg: 0, pitchDeg: 0 });
    await move(0, 1);
  }

  /** Settles at this beat, or when the clip is cut short. */
  function beat(name: HeldPillEvent["beat"]): Promise<HeldPillEvent> {
    return new Promise((resolve) => {
      const off = renderer.onHeldPill((event) => {
        if (event.beat !== "dropped" && event.beat !== name) return;
        off();
        resolve(event);
      });
    });
  }
  /** The button flies into her hands and gives way to the one she holds. */
  async function handOver({ rect }: HeldPillEvent) {
    if (rect) {
      const { x, y } = box.rect();
      const from = el.getBoundingClientRect();
      const dx = x + rect.x + rect.width / 2 - (from.left + from.width / 2);
      const dy = y + rect.y + rect.height / 2 - (from.top + from.height / 2);
      const k = rect.height / from.height;
      await glide(HANDS_MS, (share) => {
        el.style.translate = `${dx * share}px ${dy * share}px`;
        el.style.scale = String(1 + (k - 1) * share);
        el.style.opacity = String(Math.min(1, (1 - share) * 2));
      });
    }
    withdraw();
    for (const name of ["translate", "scale", "opacity"]) el.style.removeProperty(name);
  }

  function withdraw(): void {
    show(el, false);
    el.disabled = true;
    handFocus(nextChoice());
  }

  return {
    /** She is close, or on her way there or back. */
    isClose: (): boolean => way !== null,
    /** The page has a new size and the browser its place on it: she stays close, and her own place is by the browser. */
    resized(): void {
      if (!way) return;
      const size = herSize();
      const x = browser.getBoundingClientRect().right + (me.edge - me.x) * size.height;
      chart({ ...size, x, y: page().height - me.foot * size.height }, way.share);
    },
    /** Shows the button, fainter than Play. */
    offer(): void {
      el.disabled = false;
      arrange();
      show(el, true);
    },
    withdraw,
    pressed: (): Promise<void> => pressed,
    /** She takes the button and hugs it, and comes close; settles when it is at her chest. */
    async take(): Promise<void> {
      turn += 1;
      if (reduced) {
        withdraw();
        face(["relaxed", 0.7]);
        return;
      }
      await Promise.all(HELD_PILL_CLIP_IDS.map((id) => renderer.preloadMotion(id)));
      await settled();
      const contact = beat("contact");
      const held = beat("at_chest");
      const mirror = quitOnRight();
      const takes = renderer.setHeldPill({ phase: "take", mirror, ...LABELS });
      if (takes) {
        face(["surprised", 0.35]);
        const met = await contact;
        void handOver(met);
      } else withdraw();
      face(["relaxed", 0.7]);
      await Promise.all([takes ? held : null, come()]);
    },
    /** She lifts her face to the visitor, asks, and waits for the answer. */
    lookUp(): void {
      turn += 1;
      const mine = turn;
      face(["happy", 0.42]);
      if (!reduced) {
        renderer.setOrbit({ azimuth: 0, polar: ABOVE });
        renderer.setGazeAversion({ yawDeg: 0, pitchDeg: CHIN_UP_DEG });
      }
      void wait(ASKS_MS).then(() => {
        if (turn === mine) face(["relaxed", 0.8]);
      });
    },
    /** Back to her size and place, the button gone. */
    async giveBack(): Promise<void> {
      turn += 1;
      if (reduced) {
        face(null);
        return;
      }
      renderer.setOrbit({ azimuth: 0, polar: LEVEL });
      renderer.setGazeAversion(null);
      const released = beat("release");
      const gives = renderer.setHeldPill({ phase: "return", mirror: false, ...LABELS });
      await Promise.all([gives ? released : null, way && move(way.share, 0)]);
      renderer.setHeldPill(null);
      if (way) void box.setFrame(way.home);
      way = null;
      renderer.setViewWindow(null);
      leanIn(null);
      face(null);
    },
  };
}
