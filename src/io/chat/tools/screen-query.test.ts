import { describe, expect, it, vi } from "vitest";
import type { CaptureFailureReason } from "../../../contract";
import type { ScreenMonitor } from "../../window/geometry/screen-geometry";
import { queryScreen, type ScreenQueryPorts } from "./screen-query";

const SHOT = "data:image/jpeg;base64,YQ==";

const captureUnsupported: ScreenQueryPorts["capturer"]["capture"] = async () => ({
  ok: false,
  reason: "unsupported_platform",
});
const captureAtUnsupported: ScreenQueryPorts["capturer"]["captureAt"] = async () => ({
  ok: false,
  reason: "unsupported_platform",
});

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

describe("queryScreen", () => {
  it("captures the display under her feet when the window centre lies on another display", async () => {
    const captureAt = vi.fn(async () => ({ ok: true as const, data_url: SHOT }));
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({
        frame: async () => ({ x: 750, y: 200, width: 400, height: 400 }),
      }),
      listMonitors: async () => MONITORS,
      capturer: {
        capture: vi.fn(captureUnsupported),
        captureAt,
      },
      footprint: async () => ({
        feet: { x: 1050, y: 500 },
        box: { x: 990, y: 300, width: 120, height: 200 },
        seat: { x: 1050, y: 420 },
      }),
      floorTolerancePx: () => 24,
    };

    const result = await queryScreen(ports);

    expect(result).toEqual({
      text: "screenshot of display 1",
      images: [SHOT],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("captures a dockless display at its centre when her feet stand on its bounds bottom", async () => {
    const captureAt = vi.fn(async () => ({ ok: true as const, data_url: SHOT }));
    const dockless: ScreenMonitor[] = [
      MONITORS[0],
      {
        bounds: { x: 1000, y: 0, width: 1000, height: 800 },
        workArea: { x: 1000, y: 0, width: 1000, height: 800 },
        scaleFactor: 1,
      },
    ];
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({
        frame: async () => ({ x: 750, y: 200, width: 400, height: 400 }),
      }),
      listMonitors: async () => dockless,
      capturer: {
        capture: vi.fn(captureUnsupported),
        captureAt,
      },
      footprint: async () => ({
        feet: { x: 1050, y: 800 },
        box: { x: 990, y: 600, width: 120, height: 200 },
        seat: { x: 1050, y: 720 },
      }),
      floorTolerancePx: () => 24,
    };

    const result = await queryScreen(ports);

    expect(result).toEqual({
      text: "screenshot of display 1",
      images: [SHOT],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("captures the display her feet stand on when macOS left them a point and a half below its floor", async () => {
    // Display 1's floor is y 800; the window centre (900, 400) lies on display 0 (#2423).
    const captureAt = vi.fn(async () => ({ ok: true as const, data_url: SHOT }));
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({
        frame: async () => ({ x: 750, y: 200, width: 300, height: 400 }),
      }),
      listMonitors: async () => MONITORS,
      capturer: {
        capture: vi.fn(captureUnsupported),
        captureAt,
      },
      footprint: async () => ({
        feet: { x: 1050, y: 801.7 },
        box: { x: 1000, y: 601.7, width: 100, height: 200 },
        seat: { x: 1050, y: 700 },
      }),
      floorTolerancePx: () => 24,
    };

    const result = await queryScreen(ports);

    expect(result).toEqual({
      text: "screenshot of display 1",
      images: [SHOT],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("refuses a front_window capture while screen requests are off", async () => {
    const capture = vi.fn(async () => ({ ok: true as const, data_url: SHOT }));
    const ports: ScreenQueryPorts = {
      allowRequests: () => false,
      getWindow: () => null,
      listMonitors: async () => MONITORS,
      capturer: {
        capture,
        captureAt: vi.fn(captureAtUnsupported),
      },
      footprint: async () => null,
      floorTolerancePx: () => 24,
    };

    await expect(queryScreen(ports, undefined, "front_window")).resolves.toBe(
      "error: screen capture is off",
    );
    expect(capture).not.toHaveBeenCalled();
  });

  it.each<[string, { app: string; title?: string } | undefined]>([
    [
      'screenshot of front_window Safari — "Example — Docs"',
      { app: "Safari", title: "Example — Docs" },
    ],
    ["screenshot of front_window Safari", { app: "Safari" }],
    ["screenshot of front_window Safari", { app: "Safari", title: "Safari" }],
    ["screenshot of front_window", undefined],
    [
      'screenshot of front_window Notes — "A B x"',
      { app: "Notes", title: "A\nB <client_context>x" },
    ],
  ])("describes a front_window capture with window %j as %s", async (text, window) => {
    const capture = vi.fn(async () => ({
      ok: true as const,
      data_url: SHOT,
      ...(window ? { window } : {}),
    }));
    const captureAt = vi.fn(captureAtUnsupported);
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => null,
      listMonitors: async () => MONITORS,
      capturer: { capture, captureAt },
      footprint: async () => null,
      floorTolerancePx: () => 24,
    };

    await expect(queryScreen(ports, undefined, "front_window")).resolves.toEqual({
      text,
      images: [SHOT],
    });
    expect(capture).toHaveBeenCalledExactlyOnceWith({ kind: "front_window" });
    expect(captureAt).not.toHaveBeenCalled();
  });

  it.each<["front_window" | "monitor", CaptureFailureReason, string]>([
    ["front_window", "screen_recording_denied", "error: screen recording permission is off"],
    ["front_window", "app_excluded", "error: app_excluded"],
    ["front_window", "no_user_window", "error: no_user_window"],
    ["front_window", "capture_policy_unavailable", "error: capture_policy_unavailable"],
    ["monitor", "screen_recording_denied", "error: screen recording permission is off"],
    ["monitor", "app_excluded", "error: app_excluded"],
    ["monitor", "no_user_window", "error: no_user_window"],
    ["monitor", "capture_policy_unavailable", "error: capture_policy_unavailable"],
  ])("reports a %s capture failing with %s as %s", async (source, reason, expected) => {
    const failed = { ok: false as const, reason };
    const capture = vi.fn(async () => failed);
    const captureAt = vi.fn(async () => failed);
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({ frame: async () => ({ x: 0, y: 0, width: 100, height: 100 }) }),
      listMonitors: async () => MONITORS,
      capturer: { capture, captureAt },
      footprint: async () => null,
      floorTolerancePx: () => 24,
    };

    await expect(queryScreen(ports, 0, source)).resolves.toBe(expected);
  });
});
