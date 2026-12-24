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

const DISPLAYS = [
  { index: 0, name: "Built-in Retina Display" },
  { index: 1, name: "LG ULTRAFINE" },
];

function lookScreen(
  screen: ScreenQueryPorts,
  allow: Parameters<typeof createLookScreenTool>[1]["allow"] = async () => "ok",
) {
  return createLookScreenTool(screen, { displays: async () => DISPLAYS, allow });
}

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
  it("is a yui_look_screen function tool whose wait covers the 60 s Ask card", () => {
    const look = lookScreen(ports());

    expect(look.name).toBe("yui_look_screen");
    expect(look.definition.function.name).toBe("yui_look_screen");
    expect(look.definition.function.parameters).toEqual({
      type: "object",
      properties: {
        monitor: {
          type: ["integer", "string"],
          description:
            "the display to capture, by index or a part of its name; omit to capture the one she is on",
        },
        why: {
          type: "string",
          description: "why this call is made, shown when the user is asked for access",
        },
      },
      additionalProperties: false,
    });
    expect(look.waitMs).toBe(75_000);
    expect(look.failed?.("error: screen capture is off")).toBe(true);
    expect(look.failed?.("ok")).toBe(false);
  });

  it("returns the screenshot's text and image for a chosen display", async () => {
    const screen = ports();
    const look = lookScreen(screen);

    await expect(look.execute({ monitor: 1 })).resolves.toEqual({
      text: "screenshot of display 1",
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("treats monitor: null as omitted and captures the display she is on", async () => {
    const screen = ports();
    const look = lookScreen(screen);

    await expect(look.execute({ monitor: null })).resolves.toEqual({
      text: "screenshot of display 0",
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 950, y: 400 }, 2);
  });

  it.each(["LG", "ultrafine", "1"])("captures the display %s names", async (monitor) => {
    await expect(lookScreen(ports()).execute({ monitor })).resolves.toMatchObject({
      text: "screenshot of display 1",
    });
  });

  it.each([
    0.5,
    -1,
    2,
    "Dell",
    "",
    "L",
  ])("answers the displays there are for %s, without asking the user", async (monitor) => {
    const screen = { ...ports(), allowRequests: () => false };
    const allow = vi.fn(async () => "ok");

    await expect(lookScreen(screen, allow).execute({ monitor })).resolves.toBe(
      'error: no such display; displays: 0 "Built-in Retina Display", 1 "LG ULTRAFINE"',
    );
    expect(allow).not.toHaveBeenCalled();
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it("asks the user once while screen requests are off, and looks after Allow", async () => {
    let on = false;
    const allow = vi.fn(async () => {
      on = true;
      return "ok";
    });
    const look = lookScreen({ ...ports(), allowRequests: () => on }, allow);

    await expect(look.execute({ why: "to read the error" })).resolves.toMatchObject({
      text: "screenshot of display 0",
    });
    expect(allow.mock.calls).toEqual([["to read the error", expect.any(AbortSignal)]]);
  });

  it.each([
    ["denied", "denied"],
    ["denied: not now", "denied: not now"],
    ["no answer", "denied: no answer in 60 s"],
    [undefined, "error: screen capture is off"],
  ])("takes no screenshot when the request answers %s", async (answer, result) => {
    const screen = { ...ports(), allowRequests: () => false };

    await expect(lookScreen(screen, async () => answer).execute({})).resolves.toBe(result);
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });
});
