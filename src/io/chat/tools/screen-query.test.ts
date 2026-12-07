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
    const ports = {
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
    } as ScreenQueryPorts;

    const result = await queryScreen(ports);

    expect(result).toEqual({
      text: "screenshot of display 1",
      images: ["data:image/jpeg;base64,YQ=="],
    });
    expect(captureAt).toHaveBeenCalledWith({ x: 1050, y: 500 }, 1);
  });
});
