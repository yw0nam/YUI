// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { MotionKind, ScreenPoint, ScreenRect } from "../../../src/contract";
import type { MotionClaim, TickContext } from "../../../src/renderer";
import { type BodyDeps, createBody, type Posture } from "./body";
import { createBox } from "./box";

const PAGE: ScreenRect = { x: 0, y: 0, width: 1200, height: 800 };
const BOX: ScreenRect = { x: 400, y: 100, width: 400, height: 600 };
const FEET: ScreenPoint = { x: 200, y: 580 };
const SEAT: ScreenPoint = { x: 200, y: 400 };
const CHAR_HEIGHT = 560;
const CHAR_WIDTH = 160;
const TERMINAL: ScreenRect = { x: 400, y: 500, width: 500, height: 260 };

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const MOTION_KINDS: Record<string, MotionKind> = {
  drag: "reactive",
  falling: "reactive",
  landing: "oneshot",
  window_sit: "state",
};

function harness(opts: { box?: Partial<ScreenRect>; terminal?: ScreenRect } = {}) {
  const element = document.createElement("div");
  document.body.appendChild(element);
  const box = createBox(element, { ...BOX, ...opts.box });
  let page: ScreenRect = { ...PAGE };
  let terminal: ScreenRect = { ...(opts.terminal ?? TERMINAL) };
  const postures: Posture[] = [];
  const motions: string[] = [];
  const tickers = new Set<(ctx: TickContext) => void>();
  let perch: { edgeLocalYpx: number } | null = null;
  let current = "idle";
  let active: { active: boolean } | null = null;

  const renderer: BodyDeps["renderer"] = {
    onTick(fn) {
      tickers.add(fn);
      return () => {
        tickers.delete(fn);
      };
    },
    playMotion(signal): MotionClaim | null {
      if (!signal) {
        if (active) active.active = false;
        active = null;
        current = "idle";
        return null;
      }
      if (active) active.active = false;
      const state = { active: true };
      active = state;
      current = signal.id;
      motions.push(signal.id);
      return {
        id: signal.id,
        isActive: () => state.active,
        release: () => {
          if (!state.active) return false;
          state.active = false;
          current = "idle";
          return true;
        },
      };
    },
    getCurrentMotion: () =>
      current === "idle"
        ? { id: "idle", vrma_path: "", kind: "ambient", transient: false }
        : {
            id: current,
            vrma_path: "",
            kind: MOTION_KINDS[current] ?? "reactive",
            transient: false,
          },
    getCharacterAnchor: () => ({ ...FEET }),
    getCharacterWidthPx: () => CHAR_WIDTH,
    getPerchProbe: () => ({ seatPx: { ...SEAT }, charHpx: CHAR_HEIGHT }),
    setPerchTarget: (target) => {
      perch = target;
    },
  };

  const body = createBody({
    renderer,
    box,
    page: () => ({ ...page }),
    terminal: () => ({ ...terminal }),
    onPosture: (posture) => postures.push(posture),
  });

  return {
    body,
    box,
    element,
    postures,
    motions,
    perch: () => perch,
    terminal: () => ({ ...terminal }),
    setPage(next: ScreenRect): void {
      page = { ...next };
    },
    moveTerminal(dx: number, dy: number): void {
      terminal = { ...terminal, x: terminal.x + dx, y: terminal.y + dy };
    },
    setTerminal(rect: ScreenRect): void {
      terminal = { ...rect };
    },
    tick(dt: number): void {
      for (const fn of [...tickers]) fn({ dt, elapsed: 0, vrm: null as never });
    },
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createBody", () => {
  it("sits on the terminal's top edge when let go over it and glides the box to its seat height", async () => {
    const h = harness();
    h.body.grab({ x: 500, y: 200 });
    h.body.dragTo({ x: 520, y: 210 });
    const beforeRelease = h.box.rect();

    h.body.release();
    await flush();

    expect(h.box.rect()).toEqual(beforeRelease);
    expect(h.body.posture()).toBe("sit");
    expect(h.motions).toEqual(["drag", "window_sit"]);
    expect(h.perch()?.edgeLocalYpx).toBe(390);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);
    for (let i = 0; i < 3; i++) {
      h.tick(0.1);
      expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);
    }
    expect(h.perch()?.edgeLocalYpx).toBe(432);
    expect(h.box.rect().y).toBe(68);
  });

  it("follows the terminal when it is dragged", async () => {
    const h = harness();
    h.body.grab({ x: 500, y: 200 });
    h.body.dragTo({ x: 520, y: 210 });
    h.body.release();
    await flush();
    const before = h.box.rect();

    h.moveTerminal(30, -20);
    h.body.terminalMoved();
    const after = h.box.rect();

    expect(after.x - before.x).toBe(30);
    expect(after.y - before.y).toBe(-20);
    expect(h.perch()?.edgeLocalYpx).toBe(390);
    expect(after.y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);

    for (let i = 0; i < 3; i++) h.tick(0.1);
    expect(h.perch()?.edgeLocalYpx).toBe(432);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);
  });

  it("falls to the floor when let go beside the terminal", async () => {
    const h = harness({
      box: { x: 100, y: 0 },
      terminal: { x: 700, y: 650, width: 400, height: 100 },
    });
    h.body.grab({ x: 150, y: 100 });
    h.body.dragTo({ x: 150, y: 100 });
    h.body.release();
    await flush();
    for (let i = 0; i < 200 && h.body.posture() !== "stand"; i++) h.tick(0.016);
    await flush();

    expect(h.postures).toEqual(["drag", "fall", "stand"]);
    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(PAGE.height);
  });

  it("falls to the floor when the terminal leaves the page with her seated", async () => {
    const h = harness();
    h.body.grab({ x: 500, y: 200 });
    h.body.release();
    await flush();

    h.setTerminal({ ...h.terminal(), x: 1300 });
    h.body.terminalMoved();
    await flush();
    for (let i = 0; i < 200 && h.body.posture() !== "stand"; i++) h.tick(0.016);
    await flush();

    expect(h.postures).toEqual(["drag", "sit", "fall", "stand"]);
    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(PAGE.height);
  });

  it("falls to the floor when let go past the page's right edge", async () => {
    const h = harness();
    h.body.grab({ x: 500, y: 200 });
    h.body.dragTo({ x: 1400, y: 100 });
    h.body.release();
    await flush();
    for (let i = 0; i < 200 && h.body.posture() !== "stand"; i++) h.tick(0.016);
    await flush();

    expect(h.postures).toEqual(["drag", "fall", "stand"]);
    expect(h.body.posture()).toBe("stand");
    const rect = h.box.rect();
    const feetX = rect.x + FEET.x;
    const bodyLeft = feetX - CHAR_WIDTH / 2;
    const bodyRight = feetX + CHAR_WIDTH / 2;
    const bodyTop = rect.y + FEET.y - CHAR_HEIGHT;
    const bodyBottom = rect.y + FEET.y;
    expect(feetX).toBeGreaterThanOrEqual(PAGE.x);
    expect(feetX).toBeLessThanOrEqual(PAGE.x + PAGE.width);
    expect(bodyLeft).toBeGreaterThanOrEqual(PAGE.x);
    expect(bodyRight).toBeLessThanOrEqual(PAGE.x + PAGE.width);
    expect(bodyTop).toBeGreaterThanOrEqual(PAGE.y);
    expect(bodyBottom).toBeLessThanOrEqual(PAGE.y + PAGE.height);
  });

  it("seats her at the given page x on the terminal", () => {
    const h = harness({ box: { x: 50, y: 0 } });

    h.body.seat(500);

    expect(h.box.rect().x + SEAT.x).toBe(500);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);
    expect(h.body.posture()).toBe("sit");
  });

  it("stays seated when seated half way through a fall", async () => {
    const h = harness({
      box: { x: 100, y: 0 },
      terminal: { x: 700, y: 650, width: 400, height: 100 },
    });
    h.body.grab({ x: 150, y: 100 });
    h.body.dragTo({ x: 150, y: 100 });
    h.body.release();
    await flush();
    h.tick(0.016);
    expect(h.body.posture()).toBe("fall");

    h.body.seat(500);
    for (let i = 0; i < 3; i++) {
      h.tick(0.1);
      expect(h.body.posture()).toBe("sit");
      expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(h.terminal().y);
    }
    expect(h.box.rect().x + SEAT.x).toBe(500);

    expect(h.postures).toEqual(["drag", "fall", "sit"]);
  });

  it("a resize during a fall starts the fall again from where she is against the new page", async () => {
    const h = harness({
      box: { x: 100, y: 0 },
      terminal: { x: 700, y: 650, width: 400, height: 100 },
    });
    h.body.grab({ x: 150, y: 100 });
    h.body.dragTo({ x: 150, y: 100 });
    h.body.release();
    await flush();
    h.tick(0.016);
    expect(h.body.posture()).toBe("fall");
    const midY = h.box.rect().y;
    expect(midY).toBeLessThan(220);

    h.setPage({ ...PAGE, height: 1100 });
    h.body.resized();
    await flush();
    expect(h.box.rect().y).toBe(midY);
    for (let i = 0; i < 400 && h.body.posture() !== "stand"; i++) h.tick(0.016);
    await flush();

    expect(h.postures).toEqual(["drag", "fall", "stand"]);
    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(1100);
  });
});
