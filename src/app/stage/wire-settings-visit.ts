/** Wires the Settings visit: her own settings window's stage spots, close and minimise drive it over the locomotion. */

import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { StageConfig } from "../../config/validators/avatar/types";
import type { Place } from "../../contract";
import { createSettingsVisit } from "../../features/settings-visit";
import type { SettingsBridge } from "../../io/bridge/settings-bridge";
import { readCharacterAnchor } from "../../io/window/geometry/footprint";
import { placeFrameAtScale } from "../../io/window/geometry/tauri-frame-window";
import type { HitTestController } from "../../io/window/pet/hit-test";
import { waitRefit } from "../../io/window/pet/page-refit";
import { attachDock, detachDock, onSettingsStageEnded } from "../../io/window/pet/window-dock";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer";
import type { ActiveMood } from "../../settings/mood/mood-store";
import { windowLabel } from "../../settings/preset/pet-windows";
import { isTauri, isWindows } from "../../tauri-env";
import type { wireLocomotion } from "./wire-locomotion";

const log = createLogger("wire-settings-visit");

export function wireSettingsVisit(deps: {
  /** This pet window's bound preset; null for main, whose settings window sends preset null. */
  boundId: string | null;
  onSettingsStage: SettingsBridge["onSettingsStage"];
  emitSettingsStageAsk: SettingsBridge["emitSettingsStageAsk"];
  /** Settles once this window's bridge listeners are in place. */
  bridgeListening: () => Promise<void>;
  locomotion: Pick<
    ReturnType<typeof wireLocomotion>,
    | "hold"
    | "abortTravel"
    | "widen"
    | "release"
    | "drop"
    | "frame"
    | "onHoldReleased"
    | "onMoverTakesOver"
    | "isTravelling"
    | "ready"
  >;
  peek: { active(): boolean; exit(): Promise<void> };
  /** Whether she may claim the body now, ignoring the Character menu's locomotion hold, and her standing and freedom. */
  availability: Pick<CharacterAvailability, "canClaimBody" | "isStanding" | "isFree">;
  /** Whether the launch Entrance still runs, so a spot must wait for it. */
  isEntranceRunning?: () => boolean;
  renderer: Renderer;
  hitTest: Pick<HitTestController, "setMoving">;
  getStageConfig: () => StageConfig;
  /** The Mood in force, read when a stage spot starts a session. */
  activeMood: { read(nowMs: number): ActiveMood | null };
  register: (teardown: () => void) => void;
  /** Test injection for the settings visit session controller. */
  createSettingsVisit?: typeof createSettingsVisit;
  /** Test injection for the native close listener on the settings window. */
  onSettingsStageEnded?: typeof onSettingsStageEnded;
}): { place(): Place } {
  if (!isTauri()) return { place: () => "desktop" };
  const { boundId, locomotion, register } = deps;
  const settingsLabel = boundId === null ? "settings" : windowLabel("settings", boundId);
  const settingsVisit = (deps.createSettingsVisit ?? createSettingsVisit)({
    settingsLabel,
    storage: sessionStorage,
    isBusy: () => !deps.availability.canClaimBody() || (deps.isEntranceRunning?.() ?? false),
    peek: deps.peek,
    locomotion,
    renderer: deps.renderer,
    hitTest: deps.hitTest,
    characterAnchor: () => readCharacterAnchor(deps.renderer),
    dock: { attach: attachDock, detach: detachDock },
    ...(isWindows() && { placeAtScale: placeFrameAtScale }),
    refitTo: waitRefit,
    reducedMotion: prefersReducedMotion,
    stage: deps.getStageConfig,
    mood: () => deps.activeMood.read(Date.now())?.emotion_id ?? "neutral",
    onAngryStay: () => {
      if (deps.availability.isStanding() && deps.availability.isFree() && !prefersReducedMotion()) {
        deps.renderer.playMotion({ id: "sulk" });
      }
    },
    random: Math.random,
  });
  const failed = (err: unknown): void => log.warn("settings_visit_failed", { error: String(err) });
  void (async () => {
    // Her real window must be wired before a spot moves it.
    await locomotion.ready;
    register(
      deps.onSettingsStage(({ preset, spot }) => {
        if (preset === boundId) void settingsVisit.onStage(spot).catch(failed);
      }),
    );
    register(
      await (deps.onSettingsStageEnded ?? onSettingsStageEnded)(
        settingsLabel,
        () => void settingsVisit.goHome().catch(failed),
      ),
    );
    // A holder that lets go may have kept her from a spot: the newest one applies then.
    register(locomotion.onHoldReleased(() => void settingsVisit.place().catch(failed)));
    register(locomotion.onMoverTakesOver(() => settingsVisit.restoreSize()));
    // Both listeners are in place before the answer can arrive.
    await deps.bridgeListening();
    deps.emitSettingsStageAsk();
  })().catch(failed);
  return { place: () => settingsVisit.placeOf() };
}
