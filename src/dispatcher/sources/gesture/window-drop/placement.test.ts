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
      renderer: { getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })) },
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
    );
  });

  it("reports not_found for a peek when no window is on screen", async () => {
    const placeOn = createPlacement(makeDeps([]).deps);

    expect(await placeOn({ kind: "peek", side: "left" })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("reports unsupported when there is no perch probe", async () => {
    const { deps } = makeDeps([win({ ownerName: "Notes" })]);
    deps.renderer.getPerchProbe = vi.fn(() => null as never);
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
