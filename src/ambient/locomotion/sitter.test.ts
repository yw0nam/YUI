import { describe, expect, it, vi } from "vitest";
import type { MotionClaim, RenderMotionSignal, TickContext, TickFn } from "../../renderer";
import { createSitter, type SitterDeps } from "./sitter";

/** Feet and seat in canvas px while standing: the seat is 120 px up. */
const ANCHOR = { x: 200, y: 420 };
const SEAT = { x: 200, y: 300 };
const SIT = { id: "window_sit", fade_ms: 500 };

function makeHarness(over: { probe?: null } = {}) {
  let tick: TickFn | null = null;
  const visibilityListeners = new Set<() => void>();
  const doc = {
    visibilityState: "visible",
    addEventListener: (_t: "visibilitychange", cb: () => void) => {
      visibilityListeners.add(cb);
    },
    removeEventListener: (_t: "visibilitychange", cb: () => void) => {
      visibilityListeners.delete(cb);
    },
  };
  let claim: MotionClaim | null = null;
  const motions: Array<RenderMotionSignal | null> = [];
  const positions: Array<{ x: number; y: number }> = [];
  const win = {
    frame: vi.fn(async () => ({ x: 1000, y: 600, width: 400, height: 600 })),
    moveTo: vi.fn(async (x: number, y: number) => {
      positions.push({ x, y });
    }),
  };
  const deps: SitterDeps = {
    renderer: {
      onTick: (fn) => {
        tick = fn;
        return () => {
          tick = null;
        };
      },
      playMotion: (m) => {
        motions.push(m);
        if (!m) {
          claim = null;
          return null;
        }
        const own: MotionClaim = {
          id: m.id,
          isActive: () => claim === own,
          release: () => {
            if (claim !== own) return false;
            claim = null;
            motions.push(null);
            return true;
          },
        };
        claim = own;
        return own;
      },
    },
    footprint: async () =>
      over.probe === null
        ? null
        : {
            feet: { x: ANCHOR.x + 1000, y: ANCHOR.y + 600 },
            box: { x: ANCHOR.x + 1000 - 80, y: ANCHOR.y + 600 - 500, width: 160, height: 500 },
            seat: { x: SEAT.x + 1000, y: SEAT.y + 600 },
          },
    doc,
  };
  const sitter = createSitter(deps);
  let elapsed = 0;
  /** Advance the render tick by `ms` (a binary-exact fraction of a second), then let promises settle. */
  const frame = async (ms: number): Promise<void> => {
    elapsed += ms / 1000;
    tick?.({ vrm: {} as never, dt: ms / 1000, elapsed } as TickContext);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  return {
    sitter,
    win,
    motions,
    positions,
    frame,
    flush,
    /** Another clip takes the body, so the sitter's claim goes stale. */
    setCurrent: (_id: string) => {
      claim = null;
    },
    hide: () => {
      doc.visibilityState = "hidden";
      for (const cb of visibilityListeners) cb();
    },
  };
}

async function outcome(p: Promise<"done" | "lost">): Promise<"done" | "lost" | "pending"> {
  return Promise.race([p, Promise.resolve().then(() => "pending" as const)]);
}

describe("createSitter", () => {
  it("crossfades to window_sit while the window eases down the seat height over 500 ms", async () => {
    const h = makeHarness();
    h.sitter.start();
    // The seat sits 120 px above the feet: the window has that far to sink.
    const done = h.sitter.sitDown({ win: h.win });
    await h.flush();
    expect(h.motions).toEqual([SIT]);
    await h.frame(125);
    // Ease-in: 600 + 120 * 0.15625, short of the linear quarter at 630.
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 618.75 });
    await h.frame(125);
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 660 });
    expect(await outcome(done)).toBe("pending");
    await h.frame(125);
    await h.frame(125);
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 720 });
    expect(await outcome(done)).toBe("done");
  });

  it.each([
    { name: "no window", probe: undefined, target: null },
    { name: "a body the renderer cannot measure", probe: null, target: "win" },
  ])("crossfades to window_sit in place for $name", async ({ probe, target }) => {
    const h = makeHarness({ probe });
    h.sitter.start();
    const done = h.sitter.sitDown(target ? { win: h.win } : null);
    await h.flush();
    expect(h.motions).toEqual([SIT]);
    await h.frame(375);
    expect(await outcome(done)).toBe("pending");
    await h.frame(125);
    expect(await outcome(done)).toBe("done");
    expect(h.positions).toEqual([]);
  });

  it("stands up by easing the window to the standing origin over 500 ms", async () => {
    const h = makeHarness();
    h.sitter.start();
    const done = h.sitter.standUp(h.win, 400);
    await h.flush();
    expect(h.motions).toEqual([null]);
    await h.frame(250);
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 500 });
    expect(await outcome(done)).toBe("pending");
    await h.frame(250);
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 400 });
    expect(await outcome(done)).toBe("done");
  });

  it.each([
    {
      name: "sits",
      run: (h: ReturnType<typeof makeHarness>) => h.sitter.sitDown({ win: h.win }),
      y: 720,
    },
    {
      name: "stands",
      run: (h: ReturnType<typeof makeHarness>) => h.sitter.standUp(h.win, 400),
      y: 400,
    },
  ])("$name at once when the document is already hidden", async ({ run, y }) => {
    const h = makeHarness();
    h.sitter.start();
    h.hide();
    const done = run(h);
    await h.flush();
    expect(await outcome(done)).toBe("done");
    expect(h.positions).toEqual([{ x: 1000, y }]);
  });

  it.each([
    { name: "cancel", end: (h: ReturnType<typeof makeHarness>) => h.sitter.cancel() },
    { name: "stop", end: (h: ReturnType<typeof makeHarness>) => h.sitter.stop() },
    { name: "the document hiding", end: (h: ReturnType<typeof makeHarness>) => h.hide() },
    {
      name: "a new transition",
      end: (h: ReturnType<typeof makeHarness>) => void h.sitter.sitDown(null),
    },
  ])("ends a running sit as lost on $name, stops the window and hands the body back", async ({
    end,
  }) => {
    const h = makeHarness();
    h.sitter.start();
    const done = h.sitter.sitDown({ win: h.win });
    await h.flush();
    await h.frame(125);
    const moved = h.positions.length;
    end(h);
    expect(await outcome(done)).toBe("lost");
    expect(h.motions.slice(0, 2)).toEqual([SIT, null]);
    await h.frame(125);
    expect(h.positions.length).toBe(moved);
  });

  it("stops listening to the document once stopped", async () => {
    const h = makeHarness();
    h.sitter.start();
    h.sitter.stop();
    const done = h.sitter.sitDown({ win: h.win });
    await h.flush();
    h.hide();
    expect(await outcome(done)).toBe("pending");
  });

  it.each([
    {
      name: "sitDown",
      begin: (h: ReturnType<typeof makeHarness>) => h.sitter.sitDown({ win: h.win }),
    },
    { name: "standUp", begin: (h: ReturnType<typeof makeHarness>) => h.sitter.standUp(h.win, 400) },
  ])("loses $name cancelled while it reads the window position and plays nothing", async ({
    begin,
  }) => {
    const h = makeHarness();
    h.sitter.start();
    const done = begin(h);
    h.sitter.cancel();
    await h.flush();
    expect(await outcome(done)).toBe("lost");
    expect(h.motions).toEqual([]);
  });

  it.each([
    {
      name: "a sit while an emote is current",
      begin: (h: ReturnType<typeof makeHarness>) => h.sitter.sitDown({ win: h.win }),
      current: "happy",
    },
    {
      name: "a stand-up while window_sit is current",
      begin: (h: ReturnType<typeof makeHarness>) => h.sitter.standUp(h.win, 400),
      current: "window_sit",
    },
  ])("plays nothing when $name is cancelled", async ({ begin, current }) => {
    const h = makeHarness();
    h.sitter.start();
    const done = begin(h);
    await h.flush();
    h.setCurrent(current);
    const played = h.motions.length;
    h.sitter.cancel();
    expect(await outcome(done)).toBe("lost");
    expect(h.motions.length).toBe(played);
  });
});
