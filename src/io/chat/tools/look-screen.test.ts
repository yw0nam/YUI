/** look-screen.test.ts — yui_look_screen: the client tool that captures a display for the model. */

import { describe, expect, it, vi } from "vitest";
import type { ScreenMonitor } from "../../window/geometry/screen-geometry";
import { createLookScreenTool } from "./look-screen";
import type { ScreenQueryPorts } from "./screen-query";

const MONITORS: ScreenMonitor[] = [
  {
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    workArea: { x: 0, y: 40, width: 1000, height: 760 },
    scaleFactor: 2,
  },
  {
    bounds: { x: 1000, y: 0, width: 1000, height: 800 },
    workArea: { x: 1000, y: 40, width: 1000, height: 760 },
    scaleFactor: 1,
  },
];

function ports(): ScreenQueryPorts {
  return {
    allowRequests: () => true,
    getWindow: () => ({ frame: async () => ({ x: 750, y: 200, width: 400, height: 400 }) }),
    listMonitors: async () => MONITORS,
    capturer: { captureAt: vi.fn(async () => ({ data_url: "data:image/jpeg;base64,YQ==" })) },
    footprint: async () => null,
    floorTolerancePx: () => 24,
  };
}

describe("createLookScreenTool", () => {
  it("is a yui_look_screen function tool with an optional monitor and a 70 s wait", () => {
    const look = createLookScreenTool(ports());

    expect(look.name).toBe("yui_look_screen");
    expect(look.definition.function.name).toBe("yui_look_screen");
    expect(look.definition.function.parameters).toEqual({
      type: "object",
      properties: {
        monitor: {
          type: "integer",
          minimum: 0,
          description: "the display to capture; omit to capture the one she is on",
        },
      },
      additionalProperties: false,
    });
    expect(look.waitMs).toBe(70_000);
    expect(look.failed?.("error: screen capture is off")).toBe(true);
    expect(look.failed?.("ok")).toBe(false);
  });

  it("returns the screenshot's text and image for a chosen display", async () => {
    const screen = ports();
    const look = createLookScreenTool(screen);

    await expect(look.execute({ monitor: 1 })).resolves.toEqual({
      text: "screenshot of display 1",
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("treats monitor: null as omitted and captures the display she is on", async () => {
    const screen = ports();
    const look = createLookScreenTool(screen);

    await expect(look.execute({ monitor: null })).resolves.toEqual({
      text: "screenshot of display 0",
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 950, y: 400 }, 2);
  });

  it.each([
    0.5,
    -1,
    "1",
  ])("answers error: yui_look_screen: monitor must be an integer for %s", async (monitor) => {
    const screen = ports();
    const look = createLookScreenTool(screen);

    await expect(look.execute({ monitor })).resolves.toBe(
      "error: yui_look_screen: monitor must be an integer",
    );
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });
});
