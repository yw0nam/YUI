/** Wires the window push: its three rules, the idle tick, the Settings kick trigger and the clip preload. */

import { invoke } from "@tauri-apps/api/core";
import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { PlayfulConfig, WalkConfig } from "../../../config/validators/avatar/types";
import type { WindowRect } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner } from "../../../dispatcher/sources/idle-tick-runner";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import { screenCursor, screenWindowByLabel } from "../../../io/window/geometry/tauri-frame-window";
import { settingsWindowLabel } from "../../../io/window/openers/settings-window";
import { THREADS_WINDOW_LABEL } from "../../../io/window/openers/threads-window";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import {
  createWindowMovePermission,
  type WindowMovePermissionState,
} from "../../../io/window/window-move-permission";
import { createLogger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { createAngryOpen } from "../ambient/window-push/angry-open";
import type { ForeignWindowCheck } from "../ambient/window-push/find-target";
import { createIdlePush } from "../ambient/window-push/idle-push";
import {
  createWindowPush,
  type OtherAppsDeps,
  type WindowPushDeps,
  type WindowPushLast,
} from "../ambient/window-push/window-push";
import type { PlayfulGate } from "../dispatcher/playful-gate";

/** The registered clips a push plays, preloaded before the first one starts. */
const WINDOW_PUSH_CLIP_IDS = [
  "window_kick",
  "window_push_in",
  "window_push_heave",
  "window_push_out",
] as const;

export interface WindowPushWireDeps {
  /** This pet window's bound preset, or null for main. */
  boundId: string | null;
  bus: Pick<EventBus, "push">;
  gate: Pick<PlayfulGate, "canKickWindow" | "markWindowKick" | "etiquetteAllows">;
  renderer: WindowPushDeps["renderer"] & Pick<Renderer, "preloadMotion">;
  locomotion: WindowPushDeps["locomotion"] & {
    frame: WindowPushDeps["frame"];
    walker: WindowPushDeps["walker"];
  };
  peek: WindowPushDeps["peek"];
  availability: Pick<
    CharacterAvailability,
    "isFree" | "isConversationFree" | "canClaimBody" | "canStartMotion"
  >;
  hold: WindowPushDeps["hold"];
  footprint: ReadFootprint;
  hitTest: WindowPushDeps["hitTest"];
  walk: () => WalkConfig;
  /** Her Mood in force, or null when neutral. */
  mood: () => MoodEmotion | null;
  /** Read at use. */
  config: () => Pick<PlayfulConfig, "window_push_idle_ms" | "window_push_wait_min">;
  reducedMotion: () => boolean;
  /** The device-wide other-apps switch, read at each look. */
  otherAppsEnabled?: () => boolean;
  /** The device-wide Excluded apps list, read at each look and in lastPush. */
  excludedApps?: Pick<ExcludedAppsSettings, "includes">;
  /** A draw in [0, 1) for the idle wait; defaults to Math.random. */
  random?: () => number;
  now?: () => number;
  listWindows?: WindowPushDeps["listWindows"];
  windowByLabel?: WindowPushDeps["windowByLabel"];
  primaryButtonDown?: WindowPushDeps["primaryButtonDown"];
  cursor?: WindowPushDeps["cursor"];
  windowMovePermission?: () => Promise<WindowMovePermissionState>;
  foreignWindowCheck?: (pid: number, windowNumber: number) => Promise<ForeignWindowCheck>;
  moveForeignWindow?: (pid: number, windowNumber: number, x: number) => Promise<boolean>;
  windowBounds?: (windowNumber: number) => Promise<WindowRect | null>;
  listen?: OsEventListen;
}

export type WindowPushStageDeps = Pick<
  WindowPushWireDeps,
  "boundId" | "locomotion" | "peek" | "availability" | "hold" | "footprint" | "hitTest"
>;

export interface WindowPushWiring {
  /** Runs as the Settings visit's onAngryStay. */
  onSettingsOpenedAngry(): Promise<void>;
  /** The last idle push that moved a window, or null. */
  lastPush(): WindowPushLast | null;
  dispose(): void;
}

export function wireWindowPush(deps: WindowPushWireDeps): WindowPushWiring {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const log = createLogger("wire-window-push");
  const settingsLabel = settingsWindowLabel(deps.boundId);
  const targets = deps.boundId === null ? [settingsLabel, THREADS_WINDOW_LABEL] : [settingsLabel];
  // Only the main window pushes foreign windows; bound characters keep their Settings window as the only target.
  const otherApps: OtherAppsDeps | undefined =
    deps.boundId === null
      ? {
          enabled: () => deps.otherAppsEnabled?.() ?? false,
          excluded: (app) => deps.excludedApps?.includes(app) ?? false,
          permission: deps.windowMovePermission ?? (() => createWindowMovePermission().read()),
          check:
            deps.foreignWindowCheck ??
            ((pid, windowNumber) =>
              invoke<ForeignWindowCheck>("foreign_window_check", { pid, windowNumber })),
          move:
            deps.moveForeignWindow ??
            ((pid, windowNumber, x) =>
              invoke<boolean>("move_foreign_window", { pid, windowNumber, x })),
          bounds:
            deps.windowBounds ??
            ((windowNumber) => invoke<WindowRect | null>("window_bounds", { windowNumber })),
        }
      : undefined;
  const windowPush = createWindowPush({
    listWindows:
      deps.listWindows ?? (() => invoke<WindowRect[]>("list_windows", { ownWindows: true })),
    windowByLabel:
      deps.windowByLabel ??
      (async (label) => {
        const win = await screenWindowByLabel(label);
        return (
          win && {
            frame: win.frame,
            moveTo: async (x, y) => {
              await win.moveTo(x, y);
              return true;
            },
            blockedReason: async (idle) => {
              if (idle && (await win.isFocused())) return "focused";
              return (await win.isFullscreen()) ? "fullscreen" : null;
            },
          }
        );
      }),
    primaryButtonDown: deps.primaryButtonDown ?? (() => invoke<boolean>("primary_button_is_down")),
    cursor: deps.cursor ?? { point: (fresh) => screenCursor().point(fresh) },
    frame: deps.locomotion.frame,
    footprint: deps.footprint,
    walk: deps.walk,
    locomotion: deps.locomotion,
    peek: deps.peek,
    gate: deps.gate,
    hold: deps.hold,
    walker: deps.locomotion.walker,
    targets,
    ...(otherApps ? { otherApps } : {}),
    renderer: deps.renderer,
    hitTest: deps.hitTest,
    now,
  });
  let lastIdleMs = 0;
  const idlePush = createIdlePush({
    pushNearby: (clip) => windowPush.pushNearby(clip),
    idleMs: () => lastIdleMs,
    canStartMotion: () => deps.availability.canStartMotion(),
    isFree: () => deps.availability.isFree(),
    etiquetteAllows: () => deps.gate.etiquetteAllows(),
    mood: deps.mood,
    random,
    getConfig: deps.config,
    now,
  });
  const runner = createIdleTickRunner({
    listen: deps.listen,
    log,
    onTick: (tick) => {
      lastIdleMs = tick.idleMs;
      void idlePush.onTick();
    },
  });
  const angryOpen = createAngryOpen({
    gate: deps.gate,
    availability: deps.availability,
    kick: () => windowPush.kickSettings(settingsLabel),
    renderer: deps.renderer,
    reducedMotion: deps.reducedMotion,
  });
  const offDone = windowPush.onDone((done) => {
    if (done.cause !== "settings_opened") return;
    deps.bus.push({
      source: "os_event_watcher",
      event_name: "proactive.window_kicked",
      ts: now(),
      payload: { reacted: done.reacted },
    });
  });
  void Promise.all(WINDOW_PUSH_CLIP_IDS.map((id) => deps.renderer.preloadMotion(id))).catch((err) =>
    log.warn("preload_failed", { error: String(err) }),
  );
  void runner.start();
  return {
    onSettingsOpenedAngry: angryOpen,
    lastPush: () => {
      const last = windowPush.lastPush();
      return last && deps.excludedApps?.includes(last.window) ? null : last;
    },
    dispose() {
      runner.stop();
      offDone();
      windowPush.dispose();
    },
  };
}
