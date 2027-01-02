/**
 * Monitor enumeration seam. The Tauri native implementation is swapped in later.
 * The browser only recognizes its own single screen.
 */

import type { ScreenPoint, ScreenSource } from "../../../contract";
import type { ScreenCaptureResult } from "./screenshot-context";

export interface MonitorInfo {
  index: number;
  label?: string;
  width?: number;
  height?: number;
  primary?: boolean;
}

export interface ScreenSourceProvider {
  listMonitors(): Promise<MonitorInfo[]>;
  frontWindowSupported(): Promise<boolean>;
  screenRecording(): Promise<"granted" | "denied" | "unknown">;
}

export interface ScreenCapturer {
  /** A capture of the selected source, or the reason none was taken. */
  capture(source: ScreenSource): Promise<ScreenCaptureResult>;
  /** A capture at a screen point, with the scale of the monitor that holds it. */
  captureAt(point: ScreenPoint, scale: number): Promise<ScreenCaptureResult>;
}

export const noopScreenCapturer: ScreenCapturer = {
  captureAt(): Promise<ScreenCaptureResult> {
    return Promise.resolve({ ok: false, reason: "unsupported_platform" });
  },
  capture(_source: ScreenSource): Promise<ScreenCaptureResult> {
    return Promise.resolve({ ok: false, reason: "unsupported_platform" });
  },
};

export function createBrowserScreenSourceProvider(screen?: {
  width: number;
  height: number;
}): ScreenSourceProvider {
  return {
    listMonitors(): Promise<MonitorInfo[]> {
      const src =
        screen ?? (typeof globalThis.screen !== "undefined" ? globalThis.screen : undefined);
      const monitor: MonitorInfo = {
        index: 0,
        label: "This screen",
        primary: true,
      };
      if (src) {
        monitor.width = src.width;
        monitor.height = src.height;
      }
      return Promise.resolve([monitor]);
    },
    frontWindowSupported(): Promise<boolean> {
      return Promise.resolve(true);
    },
    screenRecording(): Promise<"granted" | "denied" | "unknown"> {
      return Promise.resolve("unknown");
    },
  };
}
