/**
 * Pure encoder for InputContext["screenshot"] block.
 * Actual screen capture is outside this module's scope — native capture layer fills ScreenCaptureResult.
 */

import type { CaptureFailureReason, InputContext } from "../../../contract";
import type { ScreenshotSettings } from "../../../settings/capture/screenshot-settings";

export type ScreenCaptureResult =
  | { ok: true; data_url: string; window?: { app: string; title?: string } }
  | { ok: false; reason: CaptureFailureReason };

export function buildScreenshotBlock(
  settings: ScreenshotSettings,
  result?: ScreenCaptureResult,
): InputContext["screenshot"] | undefined {
  if (!settings.enabled) return undefined;

  if (result?.ok) {
    return {
      enabled: true,
      source: settings.source,
      ...(result.window ? { window: result.window } : {}),
      data_url: result.data_url,
    };
  }

  return {
    enabled: true,
    source: settings.source,
    not_attached:
      result?.reason ??
      (settings.source.kind === "front_window" ? "window_capture_failed" : "screen_capture_failed"),
  };
}
