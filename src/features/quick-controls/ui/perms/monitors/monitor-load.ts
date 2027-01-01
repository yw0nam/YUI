/** The screen capture loads: displays, front-window support, and screen recording permission. */

import type {
  MonitorInfo,
  ScreenSourceProvider,
} from "../../../../../io/window/capture/screen-source-provider";
import type { Logger } from "../../../../../logger";

export type ScreenRecordingStatus = "granted" | "denied" | "unknown";

export type DisplaysLoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "list"; monitors: MonitorInfo[] }
  | { kind: "empty" }
  | { kind: "error" };

export interface MonitorLoadState {
  displays: DisplaysLoadState;
  frontWindowSupported: boolean;
  permission: ScreenRecordingStatus;
}

export interface MonitorLoad {
  /** The same object until the next change. */
  state(): MonitorLoadState;
  subscribe(cb: () => void): () => void;
  /** Lists the displays; a call while one is in flight returns that request. */
  load(): Promise<void>;
  /** Checks whether front-window capture works here once; overlapping calls share one request. */
  loadSupport(): Promise<void>;
  /** Reads screen recording permission; overlapping calls share one request. */
  loadPermission(): Promise<void>;
  /** A display list or an empty result is in; a failure leaves it false so the next trigger retries. */
  isLoaded(): boolean;
}

export function createMonitorLoad(deps: {
  sourceProvider: ScreenSourceProvider;
  log: Logger;
}): MonitorLoad {
  const { sourceProvider, log } = deps;
  let state: MonitorLoadState = {
    displays: { kind: "idle" },
    frontWindowSupported: true,
    permission: "unknown",
  };
  let inflight: Promise<void> | undefined;
  let supportInflight: Promise<void> | undefined;
  let supportResolved = false;
  let permissionInflight: Promise<void> | undefined;
  const subscribers = new Set<() => void>();

  function set(patch: Partial<MonitorLoadState>): void {
    state = { ...state, ...patch };
    for (const cb of subscribers) cb();
  }

  async function requestDisplays(): Promise<void> {
    if (state.displays.kind !== "loading") set({ displays: { kind: "loading" } });
    let monitors: MonitorInfo[];
    try {
      monitors = await sourceProvider.listMonitors();
    } catch (err) {
      log.error("monitor_list_failed", { error: String(err) });
      set({ displays: { kind: "error" } });
      return;
    }
    set({ displays: monitors.length === 0 ? { kind: "empty" } : { kind: "list", monitors } });
  }

  async function requestSupport(): Promise<void> {
    try {
      const supported = await sourceProvider.frontWindowSupported();
      supportResolved = true;
      if (supported !== state.frontWindowSupported) set({ frontWindowSupported: supported });
    } catch (err) {
      log.error("front_window_support_failed", { error: String(err) });
    }
  }

  async function requestPermission(): Promise<void> {
    try {
      const permission = await sourceProvider.screenRecording();
      if (permission !== state.permission) set({ permission });
    } catch (err) {
      log.error("screen_recording_check_failed", { error: String(err) });
      if (state.permission !== "unknown") set({ permission: "unknown" });
    }
  }

  return {
    state: () => state,
    subscribe(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    load() {
      inflight ??= requestDisplays().finally(() => {
        inflight = undefined;
      });
      return inflight;
    },
    loadSupport() {
      if (supportResolved) return Promise.resolve();
      supportInflight ??= requestSupport().finally(() => {
        supportInflight = undefined;
      });
      return supportInflight;
    },
    loadPermission() {
      permissionInflight ??= requestPermission().finally(() => {
        permissionInflight = undefined;
      });
      return permissionInflight;
    },
    isLoaded: () => state.displays.kind === "list" || state.displays.kind === "empty",
  };
}
