/**
 * Tauri-backed screen enumeration + capture implementation, plus per-environment selectors.
 * invoke is test-injectable (defaults to the real @tauri-apps/api/core invoke).
 */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { ScreenSource } from "../../../contract";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";
import { toCapturePoint } from "../geometry/tauri-frame-window";
import type { ScreenPoint } from "./screen-point";
import {
  createBrowserScreenSourceProvider,
  type MonitorInfo,
  noopScreenCapturer,
  type ScreenCapturer,
  type ScreenSourceProvider,
} from "./screen-source-provider";
import type { ScreenCapture } from "./screenshot-context";

const log = createLogger("screen");

// ─── DTO types ────────────────────────────────────────────────────────────────

interface ScreenSourceDto {
  index: number;
  name: string | null;
  width: number;
  height: number;
  isPrimary: boolean;
}

interface CaptureDto {
  dataUrl: string;
}

// ─── Injectable invoke signature ──────────────────────────────────────────────

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

// ─── Tauri screen source provider ────────────────────────────────────────────

export function createTauriScreenSourceProvider(
  invoke: InvokeFn = tauriInvoke,
): ScreenSourceProvider {
  return {
    async listMonitors(): Promise<MonitorInfo[]> {
      const dtos = await invoke<ScreenSourceDto[]>("list_screen_sources");
      return dtos.map((dto) => ({
        index: dto.index,
        label: dto.name ?? `Display ${dto.index + 1}`,
        width: dto.width,
        height: dto.height,
        primary: dto.isPrimary,
      }));
    },
  };
}

// ─── Tauri screen capturer ────────────────────────────────────────────────────

// The reserved IPC token the shell rejects with when macOS denies Screen Recording.
const SCREEN_RECORDING_DENIED = "screen_recording_denied";

export function createTauriScreenCapturer(
  maxEdge = 1280,
  invoke: InvokeFn = tauriInvoke,
  onBlocked?: () => void,
): ScreenCapturer {
  async function captureWith(
    command: string,
    args: Record<string, unknown>,
  ): Promise<ScreenCapture | "blocked" | null> {
    try {
      const dto = await invoke<CaptureDto>(command, args);
      return { data_url: dto.dataUrl };
    } catch (err) {
      if (err === SCREEN_RECORDING_DENIED) {
        log.warn("screen_capture_blocked");
        onBlocked?.();
        return "blocked";
      }
      log.error("screen_capture_failed", { error: String(err) });
      return null;
    }
  }

  return {
    captureAt(point: ScreenPoint, scale: number): Promise<ScreenCapture | "blocked" | null> {
      // The capture command takes integer coordinates; a screen point may be fractional.
      const at = toCapturePoint(point, scale);
      return captureWith("capture_screen_at", {
        x: Math.round(at.x),
        y: Math.round(at.y),
        maxEdge,
      });
    },
    capture(source: ScreenSource): Promise<ScreenCapture | "blocked" | null> {
      if (source.kind !== "monitor") return Promise.resolve(null);
      return captureWith("capture_screen", { index: source.index, maxEdge });
    },
  };
}

// ─── Environment selectors ────────────────────────────────────────────────────

export function resolveScreenSourceProvider(): ScreenSourceProvider {
  return isTauri() ? createTauriScreenSourceProvider() : createBrowserScreenSourceProvider();
}

export function resolveScreenCapturer(onBlocked?: () => void): ScreenCapturer {
  return isTauri() ? createTauriScreenCapturer(1280, undefined, onBlocked) : noopScreenCapturer;
}
