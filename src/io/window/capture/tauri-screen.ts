/**
 * Tauri-backed screen enumeration + capture implementation, plus per-environment selectors.
 * invoke is test-injectable (defaults to the real @tauri-apps/api/core invoke).
 */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { CaptureFailureReason, ScreenPoint, ScreenSource } from "../../../contract";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";
import { toCapturePoint } from "../geometry/tauri-frame-window";
import {
  createBrowserScreenSourceProvider,
  type MonitorInfo,
  noopScreenCapturer,
  type ScreenCapturer,
  type ScreenSourceProvider,
} from "./screen-source-provider";
import type { ScreenCaptureResult } from "./screenshot-context";

const log = createLogger("tauri-screen");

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

interface WindowCaptureDto extends CaptureDto {
  app: string;
  title?: string | null;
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
    frontWindowSupported(): Promise<boolean> {
      return invoke<boolean>("front_window_capture_supported");
    },
    screenRecording(): Promise<"granted" | "denied" | "unknown"> {
      return invoke<"granted" | "denied" | "unknown">("screen_recording_permission");
    },
  };
}

// ─── Tauri screen capturer ────────────────────────────────────────────────────

const CAPTURE_FAILURE_RECORD: Record<CaptureFailureReason, true> = {
  screen_recording_denied: true,
  app_excluded: true,
  no_user_window: true,
  window_hung: true,
  window_minimized: true,
  window_cloaked: true,
  window_access_denied: true,
  capture_policy_unavailable: true,
  unsupported_platform: true,
  window_capture_failed: true,
  screen_capture_failed: true,
};

const CAPTURE_FAILURE_REASONS = new Set<string>(Object.keys(CAPTURE_FAILURE_RECORD));

export function createTauriScreenCapturer(
  maxEdge = 1280,
  invoke: InvokeFn = tauriInvoke,
  onBlocked?: () => void,
): ScreenCapturer {
  function failureReason(err: unknown, fallback: CaptureFailureReason): CaptureFailureReason {
    if (typeof err === "string" && CAPTURE_FAILURE_REASONS.has(err as CaptureFailureReason)) {
      if (err === "screen_recording_denied") {
        log.warn("screen_capture_blocked");
        onBlocked?.();
      }
      return err as CaptureFailureReason;
    }
    log.error("screen_capture_failed", { error: String(err) });
    return fallback;
  }

  async function callCapture<T extends CaptureDto>(
    command: string,
    args: Record<string, unknown>,
    fallback: CaptureFailureReason,
  ): Promise<{ ok: true; dto: T } | { ok: false; reason: CaptureFailureReason }> {
    try {
      return { ok: true, dto: await invoke<T>(command, args) };
    } catch (err) {
      return { ok: false, reason: failureReason(err, fallback) };
    }
  }

  return {
    async captureAt(point: ScreenPoint, scale: number): Promise<ScreenCaptureResult> {
      // The capture command takes integer coordinates; a screen point may be fractional.
      const at = toCapturePoint(point, scale);
      const shot = await callCapture<CaptureDto>(
        "capture_screen_at",
        { x: Math.round(at.x), y: Math.round(at.y), maxEdge },
        "screen_capture_failed",
      );
      return shot.ok ? { ok: true, data_url: shot.dto.dataUrl } : shot;
    },
    async capture(source: ScreenSource): Promise<ScreenCaptureResult> {
      if (source.kind === "front_window") {
        const shot = await callCapture<WindowCaptureDto>(
          "capture_front_window",
          { maxEdge },
          "window_capture_failed",
        );
        if (!shot.ok) return shot;
        const { dataUrl, app, title } = shot.dto;
        return {
          ok: true,
          data_url: dataUrl,
          window: { app, ...(title ? { title } : {}) },
        };
      }
      const shot = await callCapture<CaptureDto>(
        "capture_screen",
        { index: source.index, maxEdge },
        "screen_capture_failed",
      );
      return shot.ok ? { ok: true, data_url: shot.dto.dataUrl } : shot;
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
