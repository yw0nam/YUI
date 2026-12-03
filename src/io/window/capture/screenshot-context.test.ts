/**
 * screenshot-context.test.ts — buildScreenshotBlock pure encoder.
 *
 * Verify:
 *  - enabled=false → undefined
 *  - enabled=true, no capture → {enabled:true, source}
 *  - enabled=true, with capture → {enabled:true, source, data_url}
 */

import { describe, expect, it } from "vitest";
import type { ScreenshotSettings } from "../../../settings/capture/screenshot-settings";
import { buildScreenshotBlock, type ScreenCapture } from "./screenshot-context";

const BASE_SOURCE = { kind: "monitor" as const, index: 0 };

describe("buildScreenshotBlock — disabled", () => {
  it("returns undefined when enabled=false regardless of capture", () => {
    const settings: ScreenshotSettings = {
      enabled: false,
      allowRequests: false,
      source: BASE_SOURCE,
    };
    expect(buildScreenshotBlock(settings)).toBeUndefined();
    const capture: ScreenCapture = {
      data_url: "data:image/png;base64,abc",
    };
    expect(buildScreenshotBlock(settings, capture)).toBeUndefined();
  });
});

describe("buildScreenshotBlock — enabled, no capture", () => {
  it("returns {enabled:true, source} with no image fields", () => {
    const settings: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: { kind: "monitor", index: 1, label: "메인" },
    };
    const result = buildScreenshotBlock(settings);
    expect(result).toEqual({ enabled: true, source: settings.source });
  });
});

describe("buildScreenshotBlock — enabled, with capture", () => {
  it("carries the pixels and drops the capture dimensions no consumer reads", () => {
    const settings: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: { kind: "monitor", index: 0 },
    };
    const capture: ScreenCapture = {
      data_url: "data:image/png;base64,xyz",
    };
    const result = buildScreenshotBlock(settings, capture);
    expect(result).toEqual({
      enabled: true,
      source: settings.source,
      data_url: capture.data_url,
    });
  });

  it("states a blocked capture without an image", () => {
    const settings: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: { kind: "monitor", index: 0, label: "Built-in Retina Display" },
    };
    const result = buildScreenshotBlock(settings, "blocked");
    expect(result).toEqual({
      enabled: true,
      source: { kind: "monitor", index: 0, label: "Built-in Retina Display" },
      blocked: true,
    });
  });

  it("source in result matches settings.source (not mutated)", () => {
    const source = { kind: "monitor" as const, index: 2, label: "외부" };
    const settings: ScreenshotSettings = { enabled: true, allowRequests: false, source };
    const capture: ScreenCapture = {
      data_url: "data:image/png;base64,test",
    };
    const result = buildScreenshotBlock(settings, capture);
    expect(result?.source).toEqual(source);
  });
});
