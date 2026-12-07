import { describe, expect, it, vi } from "vitest";
import type { ScreenMonitor } from "../../window/geometry/screen-geometry";
import { queryScreen, type ScreenQueryPorts } from "./screen-query";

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
    const captureAt = vi.fn(async () => ({ data_url: "data:image/jpeg;base64,YQ==" }));
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({
        frame: async () => ({ x: 750, y: 200, width: 400, height: 400 }),
      }),
      listMonitors: async () => MONITORS,
      capturer: { captureAt },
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
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("captures a dockless display at its centre when her feet stand on its bounds bottom", async () => {
    const captureAt = vi.fn(async () => ({ data_url: "data:image/jpeg;base64,YQ==" }));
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
      capturer: { captureAt },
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
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });

  it("captures the display her feet stand on when macOS left them a point and a half below its floor", async () => {
    // Display 1's floor is y 800; the window centre (900, 400) lies on display 0 (#2423).
    const captureAt = vi.fn(async () => ({ data_url: "data:image/jpeg;base64,YQ==" }));
    const ports: ScreenQueryPorts = {
      allowRequests: () => true,
      getWindow: () => ({
        frame: async () => ({ x: 750, y: 200, width: 300, height: 400 }),
      }),
      listMonitors: async () => MONITORS,
      capturer: { captureAt },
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
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1500, y: 400 }, 1);
  });
});
