/** look-screen.test.ts — yui_look_screen: the client tool that captures a display for the model. */

import { describe, expect, it, vi } from "vitest";
import type { ScreenMonitor } from "../../window/geometry/screen-geometry";
import { createLookScreenTool } from "./look-screen";
import type { ScreenQueryPorts } from "./screen-query";

const SHOT = "data:image/jpeg;base64,YQ==";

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
  return createLookScreenTool(screen, {
    displays: async () => DISPLAYS,
    recordingDenied: async () => false,
    allow,
  });
}

function ports(): ScreenQueryPorts {
  return {
    allowRequests: () => true,
    getWindow: () => ({ frame: async () => ({ x: 750, y: 200, width: 400, height: 400 }) }),
    listMonitors: async () => MONITORS,
    capturer: {
      capture: vi.fn(async () => ({
        ok: true as const,
        data_url: SHOT,
        window: { app: "Safari", title: "Docs" },
      })),
      captureAt: vi.fn(async () => ({ ok: true as const, data_url: SHOT })),
    },
    footprint: async () => null,
    floorTolerancePx: () => 24,
  };
}

describe("createLookScreenTool", () => {
  it("is a yui_look_screen function tool whose wait covers the 60 s Ask card", () => {
    const look = lookScreen(ports());

    expect(look.name).toBe("yui_look_screen");
    expect(look.definition.function.name).toBe("yui_look_screen");
    expect(look.definition.function.description).toContain("focused window");
    expect(look.definition.function.description).toContain('"front_window"');
    expect(look.definition.function.parameters).toEqual({
      type: "object",
      properties: {
        source: {
          type: "string",
          enum: ["front_window", "monitor"],
          description:
            'what to capture: "front_window" for the focused window, or "monitor" (default) for a display',
        },
        monitor: {
          type: ["integer", "string"],
          description:
            "the display to capture, by index or a part of its name; omit to capture the one she is on",
        },
        why: {
          type: "string",
          description:
            "her spoken line when the card opens (also shown on it): one sentence in her voice and the user's language",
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
      images: [SHOT],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("captures a display for source monitor", async () => {
    const screen = ports();
    const look = lookScreen(screen);

    await expect(look.execute({ source: "monitor", monitor: 1 })).resolves.toEqual({
      text: "screenshot of display 1",
      images: [SHOT],
    });
    expect(screen.capturer.captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("treats monitor: null as omitted and captures the display she is on", async () => {
    const screen = ports();
    const look = lookScreen(screen);

    await expect(look.execute({ monitor: null })).resolves.toEqual({
      text: "screenshot of display 0",
      images: [SHOT],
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

  it("does not ask while macOS denies Screen Recording, since the look would fail after Allow", async () => {
    const allow = vi.fn(async () => "ok");
    const look = createLookScreenTool(
      { ...ports(), allowRequests: () => false },
      { displays: async () => DISPLAYS, recordingDenied: async () => true, allow },
    );

    await expect(look.execute({})).resolves.toBe("error: screen recording permission is off");
    expect(allow).not.toHaveBeenCalled();
  });

  it("captures the display the name means after Allow, when the displays changed meanwhile", async () => {
    let displays = [
      { index: 0, name: "Built-in" },
      { index: 1, name: "LG" },
    ];
    let on = false;
    const screen = { ...ports(), allowRequests: () => on };
    const look = createLookScreenTool(screen, {
      displays: async () => displays,
      recordingDenied: async () => false,
      allow: async () => {
        on = true;
        displays = [
          { index: 0, name: "Built-in" },
          { index: 1, name: "Dell" },
        ];
        return "ok";
      },
    });

    await expect(look.execute({ monitor: "LG" })).resolves.toBe(
      'error: no such display; displays: 0 "Built-in", 1 "Dell"',
    );
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it("hands the user's note on Allow to the model", async () => {
    let on = false;
    const look = lookScreen({ ...ports(), allowRequests: () => on }, async () => {
      on = true;
      return "ok: only this once";
    });

    await expect(look.execute({})).resolves.toMatchObject({
      text: "screenshot of display 0; the user's note: only this once",
    });
  });

  it.each([
    ["while the card is open", false],
    ["while the displays are read", true],
  ])("takes no screenshot for a turn stopped %s", async (_when, on) => {
    const stop = new AbortController();
    const screen = { ...ports(), allowRequests: () => on };
    const look = createLookScreenTool(screen, {
      displays: async () => {
        if (on) stop.abort();
        return DISPLAYS;
      },
      recordingDenied: async () => false,
      allow: async () => {
        stop.abort();
        return "no answer";
      },
    });

    await expect(look.execute({ monitor: 0 }, stop.signal)).resolves.toBe("error: turn stopped");
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it.each([
    ["denied", "denied"],
    ["denied: not now", "denied: not now"],
    ["no answer", "denied: no answer in 60 s"],
  ])("takes no screenshot when the request answers %s", async (answer, result) => {
    const screen = { ...ports(), allowRequests: () => false };

    await expect(lookScreen(screen, async () => answer).execute({})).resolves.toBe(result);
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { monitor: null },
  ])("captures the focused window for source front_window without reading displays (%j)", async (monitorArg) => {
    const screen = ports();
    const displays = vi.fn(async () => DISPLAYS);
    const look = createLookScreenTool(screen, {
      displays,
      recordingDenied: async () => false,
      allow: async () => "ok",
    });

    await expect(look.execute({ source: "front_window", ...monitorArg })).resolves.toEqual({
      text: 'screenshot of front_window Safari — "Docs"',
      images: [SHOT],
    });
    expect(screen.capturer.capture).toHaveBeenCalledExactlyOnceWith({ kind: "front_window" });
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
    expect(displays).not.toHaveBeenCalled();
  });

  it.each([
    "window",
    "",
    1,
  ])("refuses an invalid source %j before asking the user or reading displays", async (source) => {
    const screen = { ...ports(), allowRequests: () => false };
    const allow = vi.fn(async () => "ok");
    const displays = vi.fn(async () => DISPLAYS);
    const look = createLookScreenTool(screen, {
      displays,
      recordingDenied: async () => false,
      allow,
    });

    await expect(look.execute({ source, monitor: 0 })).resolves.toBe("error: invalid field source");
    expect(allow).not.toHaveBeenCalled();
    expect(displays).not.toHaveBeenCalled();
    expect(screen.capturer.capture).not.toHaveBeenCalled();
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it.each([
    0,
    1,
    "LG",
  ])("refuses monitor %j with source front_window before asking the user or reading displays", async (monitor) => {
    const screen = { ...ports(), allowRequests: () => false };
    const allow = vi.fn(async () => "ok");
    const displays = vi.fn(async () => DISPLAYS);
    const look = createLookScreenTool(screen, {
      displays,
      recordingDenied: async () => false,
      allow,
    });

    await expect(look.execute({ source: "front_window", monitor })).resolves.toBe(
      "error: monitor cannot be used with front_window",
    );
    expect(allow).not.toHaveBeenCalled();
    expect(displays).not.toHaveBeenCalled();
    expect(screen.capturer.capture).not.toHaveBeenCalled();
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });

  it("asks the user for a front_window while screen requests are off, without reading displays", async () => {
    let on = false;
    const displays = vi.fn(async () => DISPLAYS);
    const screen = { ...ports(), allowRequests: () => on };
    const look = createLookScreenTool(screen, {
      displays,
      recordingDenied: async () => false,
      allow: async () => {
        on = true;
        return "ok";
      },
    });

    await expect(
      look.execute({ source: "front_window", why: "to see the error" }),
    ).resolves.toEqual({
      text: 'screenshot of front_window Safari — "Docs"',
      images: [SHOT],
    });
    expect(displays).not.toHaveBeenCalled();
    expect(screen.capturer.capture).toHaveBeenCalledExactlyOnceWith({ kind: "front_window" });
  });

  it("returns a front_window capture failure as the tool error", async () => {
    const screen = ports();
    vi.mocked(screen.capturer.capture).mockResolvedValue({
      ok: false,
      reason: "no_user_window",
    });
    const look = lookScreen(screen);

    await expect(look.execute({ source: "front_window" })).resolves.toBe("error: no_user_window");
    expect(screen.capturer.captureAt).not.toHaveBeenCalled();
  });
});
