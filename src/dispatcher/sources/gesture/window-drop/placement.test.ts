/**
 * placement.test.ts — programmatic placement driven directly, with the sit / peek
 * commits stubbed. Cases that assert the envelopes a placement pushes live in
 * window-drop-source.test.ts.
 */

import { describe, expect, it, vi } from "vitest";
import { avatarFixture } from "../../../../config/load-test-helpers";
import type { WindowRect } from "../../../../contract";
import { createPlacement } from "./placement";
import { makeFootprint, makeWindow, win } from "./test-helpers";

/** Seat at global (300, 400): frame origin (260, 370) + seatPx (40, 30). */
function makeDeps(windows: WindowRect[]) {
  let origin = { x: 260, y: 370 };
  const moveTo = vi.fn(async (x: number, y: number) => {
    origin = { x, y };
  });
  return {
    moveTo,
    deps: {
      footprint: async () => makeFootprint(origin),
      invoke: vi.fn(async () => windows),
      getWindow: () => ({
        frame: vi.fn(async () => ({ ...origin, width: 400, height: 600 })),
        moveTo,
      }),
      getPeekConfig: () => avatarFixture().peek,
      stopFollow: vi.fn(),
      commitSit: vi.fn(async () => ({ kind: "sit" as const })),
      commitPeek: vi.fn(() => ({ kind: "peek" as const })),
    },
  };
}

describe("placement", () => {
  it("moves the pet window so the seat lands on the named window's top edge", async () => {
    const { deps, moveTo } = makeDeps([win({ ownerName: "Notes" })]);
    const placeOn = createPlacement(deps);

    const result = await placeOn({ kind: "sit", app: "Notes" });

    // Desired seat = top-edge center (560, 400); seat is at (300, 400) → delta (260, 0) points.
    // New origin = (260 + 260, 370 + 0).
    expect(moveTo).toHaveBeenCalledWith(520, 370);
    expect(result).toEqual({ ok: true, kind: "sit" });
  });

  it("commits with the window's frame read after the move", async () => {
    // Starts at (520, 740); the move lands it at (520, 370).
    let landed = false;
    const moveTo = vi.fn(async () => {
      landed = true;
    });
    const { deps } = makeDeps([win({ ownerName: "Notes" })]);
    const placeOn = createPlacement({
      ...deps,
      footprint: async () => makeFootprint(landed ? { x: 520, y: 370 } : { x: 520, y: 740 }),
      getWindow: () => ({
        frame: async () =>
          landed
            ? { x: 520, y: 370, width: 400, height: 600 }
            : { x: 520, y: 740, width: 400, height: 600 },
        moveTo,
      }),
    });

    await placeOn({ kind: "sit", app: "Notes" });

    // Seat (560, 770) → target (560, 400): origin (520, 740) moves by (0, -370).
    expect(moveTo).toHaveBeenCalledWith(520, 370);
    expect(deps.commitSit).toHaveBeenCalledWith(
      expect.objectContaining({ windowNumber: 7 }),
      { x: 520, y: 370 },
      200,
      true,
      "commit",
    );
  });

  it("sits at the given place on a named window, even when another window of the app is in front", async () => {
    const front = win({
      ownerName: "Notes",
      windowNumber: 8,
      x: 300,
      y: 100,
      width: 200,
      height: 100,
    });
    const target = win({ ownerName: "Notes", windowNumber: 7 });
    const { deps, moveTo } = makeDeps([front, target]);
    const placeOn = createPlacement(deps);

    const result = await placeOn({
      kind: "sit",
      windowNumber: 7,
      at: { x: 420, y: 370 },
      origin: "adopt",
    });

    expect(moveTo).toHaveBeenCalledWith(420, 370);
    expect(deps.commitSit).toHaveBeenCalledWith(
      expect.objectContaining({ windowNumber: 7 }),
      { x: 420, y: 370 },
      200,
      true,
      "adopt",
    );
    expect(result).toEqual({ ok: true, kind: "sit" });
  });

  it("answers blocked without moving her window when the given place's seat is covered", async () => {
    const cover = win({
      ownerName: "Finder",
      windowNumber: 9,
      x: 400,
      y: 350,
      width: 200,
      height: 100,
    });
    const target = win({ ownerName: "Notes", windowNumber: 7 });
    const { deps, moveTo } = makeDeps([cover, target]);
    const placeOn = createPlacement(deps);

    const result = await placeOn({
      kind: "sit",
      windowNumber: 7,
      at: { x: 420, y: 370 },
      origin: "commit",
    });

    expect(result).toEqual({ ok: false, reason: "blocked" });
    expect(moveTo).not.toHaveBeenCalled();
    expect(deps.commitSit).not.toHaveBeenCalled();
  });

  it("reports not_found for a peek when no window is on screen", async () => {
    const placeOn = createPlacement(makeDeps([]).deps);

    expect(await placeOn({ kind: "peek", side: "left" })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("reports unsupported when there is no perch footprint", async () => {
    const { deps } = makeDeps([win({ ownerName: "Notes" })]);
    deps.footprint = async () => null;
    const placeOn = createPlacement(deps);

    expect(await placeOn({ kind: "sit", app: "Notes" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("reports unsupported when the window cannot be moved", async () => {
    const { deps } = makeDeps([win({ ownerName: "Notes" })]);
    const placeOn = createPlacement({
      ...deps,
      getWindow: () => makeWindow({ x: 260, y: 370 }),
    });

    expect(await placeOn({ kind: "sit", app: "Notes" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });
});
