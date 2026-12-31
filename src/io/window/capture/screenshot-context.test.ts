/**
 * screenshot-context.test.ts — buildScreenshotBlock pure encoder.
 *
 * Verify:
 *  - enabled=false → undefined
 *  - enabled=true, no result → not_attached fallback by source kind
 *  - ok result → data_url and optional window
 *  - failed result → not_attached reason
 */

import { describe, expect, it } from "vitest";
import type { ScreenshotSettings } from "../../../settings/capture/screenshot-settings";
import { buildScreenshotBlock, type ScreenCaptureResult } from "./screenshot-context";

const BASE_SOURCE = { kind: "monitor" as const, index: 0 };
const BASE_SETTINGS: ScreenshotSettings = {
  enabled: true,
  allowRequests: false,
  source: BASE_SOURCE,
};

describe("buildScreenshotBlock — disabled", () => {
  it("returns undefined when enabled=false regardless of result", () => {
    const settings: ScreenshotSettings = {
      enabled: false,
      allowRequests: false,
      source: BASE_SOURCE,
    };
    expect(buildScreenshotBlock(settings)).toBeUndefined();
    const result: ScreenCaptureResult = {
      ok: true,
      data_url: "data:image/png;base64,abc",
    };
    expect(buildScreenshotBlock(settings, result)).toBeUndefined();
  });
});

describe("buildScreenshotBlock — no capture result", () => {
  it.each<[string, ScreenshotSettings["source"], string]>([
    ["monitor", { kind: "monitor", index: 1, label: "메인" }, "screen_capture_failed"],
    ["front_window", { kind: "front_window" }, "window_capture_failed"],
  ])("reports the %s fallback reason when no result arrived", (_name, source, reason) => {
    const settings: ScreenshotSettings = { enabled: true, allowRequests: false, source };
    expect(buildScreenshotBlock(settings)).toEqual({
      enabled: true,
      source,
      not_attached: reason,
    });
  });
});

describe("buildScreenshotBlock — ok capture", () => {
  it("carries the pixels", () => {
    const result: ScreenCaptureResult = {
      ok: true,
      data_url: "data:image/png;base64,xyz",
    };
    expect(buildScreenshotBlock(BASE_SETTINGS, result)).toEqual({
      enabled: true,
      source: BASE_SOURCE,
      data_url: "data:image/png;base64,xyz",
    });
  });

  it("carries the captured window owner and title", () => {
    const settings: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: { kind: "front_window" },
    };
    const result: ScreenCaptureResult = {
      ok: true,
      data_url: "data:image/jpeg;base64,YQ==",
      window: { app: "Cursor", title: "contract.md" },
    };
    expect(buildScreenshotBlock(settings, result)).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      window: { app: "Cursor", title: "contract.md" },
      data_url: "data:image/jpeg;base64,YQ==",
    });
  });

  it("omits window when the capture did not name one", () => {
    const settings: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: { kind: "front_window" },
    };
    const result: ScreenCaptureResult = {
      ok: true,
      data_url: "data:image/jpeg;base64,YQ==",
    };
    expect(buildScreenshotBlock(settings, result)).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      data_url: "data:image/jpeg;base64,YQ==",
    });
  });
});

describe("buildScreenshotBlock — failed capture", () => {
  it("states why no image is attached", () => {
    const result: ScreenCaptureResult = { ok: false, reason: "screen_recording_denied" };
    expect(buildScreenshotBlock(BASE_SETTINGS, result)).toEqual({
      enabled: true,
      source: BASE_SOURCE,
      not_attached: "screen_recording_denied",
    });
  });

  it("source in result matches settings.source (not mutated)", () => {
    const source = { kind: "monitor" as const, index: 2, label: "외부" };
    const settings: ScreenshotSettings = { enabled: true, allowRequests: false, source };
    const result: ScreenCaptureResult = {
      ok: true,
      data_url: "data:image/png;base64,test",
    };
    const block = buildScreenshotBlock(settings, result);
    expect(block?.source).toEqual(source);
  });
});
