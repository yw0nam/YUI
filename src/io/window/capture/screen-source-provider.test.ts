/**
 * screen-source-provider.test.ts — createBrowserScreenSourceProvider seam.
 *
 * Verify:
 *  - returns single primary monitor using injected screen dims
 *  - omits width/height if screen absent
 *  - index=0, label="This screen", primary=true
 */

import { describe, expect, it } from "vitest";
import {
  createBrowserScreenSourceProvider,
  noopScreenCapturer,
  type ScreenCapturer,
} from "./screen-source-provider";
import type { ScreenCaptureResult } from "./screenshot-context";

describe("createBrowserScreenSourceProvider — with injected screen", () => {
  it("returns a single monitor with injected width/height", async () => {
    const provider = createBrowserScreenSourceProvider({ width: 2560, height: 1440 });
    const monitors = await provider.listMonitors();
    expect(monitors).toHaveLength(1);
    expect(monitors[0]).toEqual({
      index: 0,
      label: "This screen",
      width: 2560,
      height: 1440,
      primary: true,
    });
  });
});

describe("createBrowserScreenSourceProvider — without injected screen", () => {
  it("returns a monitor without width/height when screen not provided", async () => {
    const provider = createBrowserScreenSourceProvider(undefined);
    const monitors = await provider.listMonitors();
    expect(monitors).toHaveLength(1);
    const m = monitors[0];
    expect(m.index).toBe(0);
    expect(m.label).toBe("This screen");
    expect(m.primary).toBe(true);
    expect(m.width).toBeUndefined();
    expect(m.height).toBeUndefined();
  });
});

describe("createBrowserScreenSourceProvider — structure", () => {
  it("index is always 0, label is 'This screen', primary is true", async () => {
    const provider = createBrowserScreenSourceProvider({ width: 800, height: 600 });
    const [m] = await provider.listMonitors();
    expect(m.index).toBe(0);
    expect(m.label).toBe("This screen");
    expect(m.primary).toBe(true);
  });
});

describe("noopScreenCapturer", () => {
  it.each<[string, (capturer: ScreenCapturer) => Promise<ScreenCaptureResult>]>([
    ["capture", (capturer) => capturer.capture({ kind: "monitor", index: 0 })],
    ["captureAt", (capturer) => capturer.captureAt({ x: 10, y: 20 }, 1)],
  ])("reports unsupported_platform for %s", async (_name, call) => {
    await expect(call(noopScreenCapturer)).resolves.toEqual({
      ok: false,
      reason: "unsupported_platform",
    });
  });
});
