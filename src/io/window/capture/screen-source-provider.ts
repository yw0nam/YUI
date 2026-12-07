/**
 * Monitor enumeration seam. The Tauri native implementation is swapped in later.
 * The browser only recognizes its own single screen.
 */

import type { ScreenSource } from "../../../contract";
import type { ScreenPoint } from "./screen-point";
import type { ScreenCapture } from "./screenshot-context";

export interface MonitorInfo {
  index: number;
  label?: string;
  width?: number;
  height?: number;
  primary?: boolean;
}

export interface ScreenSourceProvider {
  listMonitors(): Promise<MonitorInfo[]>;
}

export interface ScreenCapturer {
  /** A capture, `"blocked"` when the OS refused for lack of permission, or `null` for any other failure. */
  capture(source: ScreenSource): Promise<ScreenCapture | "blocked" | null>;
  /** A capture at a screen point, with the scale of the monitor that holds it. */
  captureAt(point: ScreenPoint, scale: number): Promise<ScreenCapture | "blocked" | null>;
}

export const noopScreenCapturer: ScreenCapturer = {
  captureAt(): Promise<ScreenCapture | "blocked" | null> {
    return Promise.resolve(null);
  },
  capture(_source: ScreenSource): Promise<ScreenCapture | "blocked" | null> {
    return Promise.resolve(null);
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
  };
}
