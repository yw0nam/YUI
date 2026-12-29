import { expect, it } from "vitest";
import { createForeignWindow, type ForeignWindowPorts } from "./foreign-window";

it("passes the x of the last frame read to a move as fromX", async () => {
  let x = 1695;
  const moves: number[][] = [];
  const ports: ForeignWindowPorts = {
    enabled: () => true,
    excluded: () => false,
    check: async () => "movable",
    move: async (...args: number[]) => {
      moves.push(args);
    },
    bounds: async () => ({
      x,
      y: 300,
      width: 500,
      height: 680,
      name: null,
      ownerName: "Notes",
      pid: 200,
      windowNumber: 20,
      ownLabel: null,
    }),
  };
  const win = createForeignWindow(ports, 200, 20, "Notes");

  await win.frame();
  x = 1700;
  await win.frame();
  await win.moveTo(1710, 300);

  expect(moves).toEqual([[200, 20, 1700, 1710]]);
});
