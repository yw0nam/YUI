/**
 * tauri-screen.test.ts — Tauri-backed screen source provider + capturer.
 *
 * Verifies:
 *  - createTauriScreenSourceProvider: DTO → MonitorInfo mapping (label fallback when name is null, primary mapping)
 *  - createTauriScreenCapturer: capture_screen DTO → capture result (data_url)
 *  - createTauriScreenCapturer: capture_front_window DTO → capture result with window
 *  - createTauriScreenCapturer: passes { index, maxEdge } to invoke
 *  - createTauriScreenCapturer: keeps a known failure token as the reason
 *  - createTauriScreenCapturer: returns a fallback reason when invoke rejects (does not throw)
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaptureFailureReason, ScreenSource } from "../../../contract";
import { createTauriScreenCapturer, createTauriScreenSourceProvider } from "./tauri-screen";

// ─── createTauriScreenSourceProvider ──────────────────────────────────────────

describe("createTauriScreenSourceProvider — DTO mapping", () => {
  it("maps a single DTO with name to MonitorInfo", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue([
      {
        index: 0,
        name: "Built-in Retina Display",
        width: 2560,
        height: 1600,
        isPrimary: true,
        x: 0,
        y: 0,
      },
    ]);
    const provider = createTauriScreenSourceProvider(fakeInvoke);
    const monitors = await provider.listMonitors();
    expect(fakeInvoke).toHaveBeenCalledWith("list_screen_sources");
    expect(monitors).toHaveLength(1);
    expect(monitors[0]).toEqual({
      index: 0,
      label: "Built-in Retina Display",
      width: 2560,
      height: 1600,
      primary: true,
    });
  });

  it("uses fallback label 'Display N+1' when name is null", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue([
      { index: 0, name: null, width: 1920, height: 1080, isPrimary: true, x: 0, y: 0 },
      { index: 1, name: null, width: 2560, height: 1440, isPrimary: false, x: 1920, y: 0 },
    ]);
    const provider = createTauriScreenSourceProvider(fakeInvoke);
    const monitors = await provider.listMonitors();
    expect(monitors[0].label).toBe("Display 1");
    expect(monitors[1].label).toBe("Display 2");
  });

  it("maps isPrimary to primary field", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue([
      { index: 0, name: "Primary", width: 1920, height: 1080, isPrimary: true, x: 0, y: 0 },
      { index: 1, name: "Secondary", width: 1920, height: 1080, isPrimary: false, x: 1920, y: 0 },
    ]);
    const provider = createTauriScreenSourceProvider(fakeInvoke);
    const monitors = await provider.listMonitors();
    expect(monitors[0].primary).toBe(true);
    expect(monitors[1].primary).toBe(false);
  });

  it("maps width and height from DTO", async () => {
    const fakeInvoke = vi
      .fn()
      .mockResolvedValue([
        { index: 2, name: "External", width: 3840, height: 2160, isPrimary: false, x: 0, y: 0 },
      ]);
    const provider = createTauriScreenSourceProvider(fakeInvoke);
    const monitors = await provider.listMonitors();
    expect(monitors[0].width).toBe(3840);
    expect(monitors[0].height).toBe(2160);
    expect(monitors[0].index).toBe(2);
  });
});

describe("createTauriScreenSourceProvider — host capabilities", () => {
  it.each<
    [
      string,
      boolean | "granted" | "denied" | "unknown",
      (p: ReturnType<typeof createTauriScreenSourceProvider>) => Promise<unknown>,
    ]
  >([
    ["front_window_capture_supported", true, (p) => p.frontWindowSupported()],
    ["front_window_capture_supported", false, (p) => p.frontWindowSupported()],
    ["screen_recording_permission", "granted", (p) => p.screenRecording()],
    ["screen_recording_permission", "denied", (p) => p.screenRecording()],
    ["screen_recording_permission", "unknown", (p) => p.screenRecording()],
  ])("returns what %s answers (%j)", async (command, answer, read) => {
    const invoke = <T>(cmd: string): Promise<T> => {
      if (cmd !== command) return Promise.reject(new Error(`unexpected command ${cmd}`));
      return Promise.resolve(answer as unknown as T);
    };
    await expect(read(createTauriScreenSourceProvider(invoke))).resolves.toBe(answer);
  });
});

// ─── createTauriScreenCapturer ────────────────────────────────────────────────

describe("createTauriScreenCapturer — monitor source", () => {
  it("maps capture_screen DTO to a capture result", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue({
      dataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });
    const capturer = createTauriScreenCapturer(1280, fakeInvoke);
    const source: ScreenSource = { kind: "monitor", index: 0 };
    const result = await capturer.capture(source);
    expect(result).toEqual({ ok: true, data_url: "data:image/png;base64,iVBORw0KGgo=" });
  });

  it("calls invoke with { index, maxEdge } matching the source and config", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue({
      dataUrl: "data:image/png;base64,abc",
      width: 640,
      height: 400,
    });
    const capturer = createTauriScreenCapturer(960, fakeInvoke);
    const source: ScreenSource = { kind: "monitor", index: 3 };
    await capturer.capture(source);
    expect(fakeInvoke).toHaveBeenCalledWith("capture_screen", { index: 3, maxEdge: 960 });
  });

  it("uses default maxEdge of 1280 when not specified", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue({
      dataUrl: "data:image/png;base64,def",
      width: 1280,
      height: 720,
    });
    const capturer = createTauriScreenCapturer(undefined, fakeInvoke);
    const source: ScreenSource = { kind: "monitor", index: 0 };
    await capturer.capture(source);
    expect(fakeInvoke).toHaveBeenCalledWith("capture_screen", { index: 0, maxEdge: 1280 });
  });
});

describe("createTauriScreenCapturer — front_window source", () => {
  it("maps capture_front_window DTO to a capture result with the window", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue({
      dataUrl: "data:image/jpeg;base64,YQ==",
      app: "Cursor",
      title: "contract.md",
    });
    const capturer = createTauriScreenCapturer(960, fakeInvoke);
    await expect(capturer.capture({ kind: "front_window" })).resolves.toEqual({
      ok: true,
      data_url: "data:image/jpeg;base64,YQ==",
      window: { app: "Cursor", title: "contract.md" },
    });
    expect(fakeInvoke).toHaveBeenCalledWith("capture_front_window", { maxEdge: 960 });
  });

  it("omits the title when the DTO has none", async () => {
    const fakeInvoke = vi.fn().mockResolvedValue({
      dataUrl: "data:image/jpeg;base64,YQ==",
      app: "Finder",
      title: null,
    });
    const capturer = createTauriScreenCapturer(1280, fakeInvoke);
    await expect(capturer.capture({ kind: "front_window" })).resolves.toEqual({
      ok: true,
      data_url: "data:image/jpeg;base64,YQ==",
      window: { app: "Finder" },
    });
  });
});

describe("createTauriScreenCapturer — invoke failure", () => {
  it.each<[string, ScreenSource, string]>([
    ["a monitor capture", { kind: "monitor", index: 0 }, "screen_capture_failed"],
    ["a front_window capture", { kind: "front_window" }, "window_capture_failed"],
  ])("returns the fallback reason when %s rejects with an unknown error", async (_name, source, reason) => {
    const fakeInvoke = vi.fn().mockRejectedValue(new Error("capture permission denied"));
    const capturer = createTauriScreenCapturer(1280, fakeInvoke);
    await expect(capturer.capture(source)).resolves.toEqual({ ok: false, reason });
  });
});

describe("createTauriScreenCapturer — typed failure reasons", () => {
  const REASONS: CaptureFailureReason[] = [
    "screen_recording_denied",
    "app_excluded",
    "no_user_window",
    "window_hung",
    "window_minimized",
    "window_cloaked",
    "window_access_denied",
    "capture_policy_unavailable",
    "unsupported_platform",
    "window_capture_failed",
    "screen_capture_failed",
  ];

  it.each(REASONS)("keeps the %s token as the failure reason", async (reason) => {
    const fakeInvoke = vi.fn().mockRejectedValue(reason);
    const capturer = createTauriScreenCapturer(1280, fakeInvoke);
    await expect(capturer.capture({ kind: "monitor", index: 0 })).resolves.toEqual({
      ok: false,
      reason,
    });
  });

  it("calls the denial callback only for screen_recording_denied", async () => {
    const onBlocked = vi.fn();
    const denied = createTauriScreenCapturer(
      1280,
      vi.fn().mockRejectedValue("screen_recording_denied"),
      onBlocked,
    );
    await expect(denied.capture({ kind: "monitor", index: 0 })).resolves.toEqual({
      ok: false,
      reason: "screen_recording_denied",
    });
    expect(onBlocked).toHaveBeenCalledTimes(1);

    const other = createTauriScreenCapturer(
      1280,
      vi.fn().mockRejectedValue("no_user_window"),
      onBlocked,
    );
    await expect(other.capture({ kind: "front_window" })).resolves.toEqual({
      ok: false,
      reason: "no_user_window",
    });
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it("calls the denial callback for a denied point capture", async () => {
    const onBlocked = vi.fn();
    const capturer = createTauriScreenCapturer(
      1280,
      vi.fn().mockRejectedValue("screen_recording_denied"),
      onBlocked,
    );
    await expect(capturer.captureAt({ x: 10, y: 20 }, 1)).resolves.toEqual({
      ok: false,
      reason: "screen_recording_denied",
    });
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });
});

describe("Tauri point capture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("passes a screen point to capture_screen_at unchanged at scale 1", async () => {
    const invoke = vi.fn().mockResolvedValue({ dataUrl: "data:image/jpeg;base64,YQ==" });
    const capturer = createTauriScreenCapturer(undefined, invoke);
    await expect(capturer.captureAt({ x: -600, y: -100 }, 1)).resolves.toEqual({
      ok: true,
      data_url: "data:image/jpeg;base64,YQ==",
    });
    expect(invoke).toHaveBeenCalledWith("capture_screen_at", { x: -600, y: -100, maxEdge: 1280 });
  });

  it("rounds a fractional screen point to whole capture coordinates", async () => {
    const invoke = vi.fn().mockResolvedValue({ dataUrl: "data:image/jpeg;base64,YQ==" });
    const capturer = createTauriScreenCapturer(undefined, invoke);
    await capturer.captureAt({ x: 1750.5, y: -449.5 }, 1);
    expect(invoke).toHaveBeenCalledWith("capture_screen_at", { x: 1751, y: -449, maxEdge: 1280 });
  });

  it("Windows: scales the screen point into the capture's physical px", async () => {
    vi.stubGlobal("navigator", { platform: "Win32" });
    const invoke = vi.fn().mockResolvedValue({ dataUrl: "data:image/jpeg;base64,YQ==" });
    const capturer = createTauriScreenCapturer(undefined, invoke);
    await capturer.captureAt({ x: 10, y: 20 }, 1.5);
    expect(invoke).toHaveBeenCalledWith("capture_screen_at", { x: 15, y: 30, maxEdge: 1280 });
  });

  it("point capture reports the fallback reason when invoke rejects", async () => {
    const invoke = vi.fn().mockRejectedValue(new Error("capture denied"));
    await expect(
      createTauriScreenCapturer(1280, invoke).captureAt({ x: 10, y: 20 }, 1),
    ).resolves.toEqual({ ok: false, reason: "screen_capture_failed" });
  });
});
