/** The pet window's playful wiring: the resistance and control-reaction gate, its store observers, the resisted pick's reaction, the Mouth tape and the Notepad. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { FillerConfig } from "../../../config/validators/filler";
import type { FrontmostState, Holding, ResistibleAction } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import { effectiveFillerPool } from "../../../io/voice/filler/filler-pool";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import { NOTEPAD_CLIP_IDS, type Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { RestState } from "../../../settings/rest/rest-choices";
import type { SettingsStores } from "../../../settings/settings-stores";
import { t } from "../../../ui/i18n";
import type { BubbleLook } from "../../../ui/message/speech-bubble";
import { createQuitTake, type QuitTake } from "../ambient/quit-take";
import { type ControlReactionsDeps, createControlReactions } from "../dispatcher/control-reactions";
import { createMouthTapeReaction } from "../dispatcher/mouth-tape";
import { createNotepadReaction } from "../dispatcher/notepad";
import { createPlayfulGate } from "../dispatcher/playful-gate";
import { createResistedReaction } from "../dispatcher/resisted-reaction";

export interface WirePlayfulDeps {
  bus: Pick<EventBus, "push">;
  /** Main's pet window observes the device-wide stores; bound windows observe only their own. */
  isMain: boolean;
  settings: Pick<
    SettingsStores,
    | "playfulReactionsSettings"
    | "mouthTapeSettings"
    | "ttsSettings"
    | "basePaceSettings"
    | "excludedAppsSettings"
    | "fillerSettings"
  >;
  /** This window's per-label Click-through flag. */
  clickThroughSettings: ControlReactionsDeps["clickThrough"];
  vrmSelection: ControlReactionsDeps["vrmSelection"];
  speakerSelection: ControlReactionsDeps["speakerSelection"];
  activeHours: { rest(now?: number): RestState | null };
  stepAside: { isAway(): boolean };
  frontmostTracker: {
    get(): FrontmostState | undefined;
    isPresenting(): boolean;
    isFullscreen(): boolean;
  };
  activeMood: { read(nowMs: number): ActiveMood | null };
  config: { get(): { avatar: { playful: PlayfulConfig }; filler: FillerConfig } };
  renderer: Pick<
    Renderer,
    | "setHeldPill"
    | "onHeldPill"
    | "showFace"
    | "preloadMotion"
    | "setMouthTape"
    | "setNotepad"
    | "isNotepadHeld"
    | "isMouthTaped"
  >;
  /** Her standing, conversation and body readiness, created after this wiring. */
  availability: () => Pick<
    CharacterAvailability,
    "isStanding" | "isConversationFree" | "canClaimBody" | "isInTurnBodyFree"
  >;
  /** Her speech playback, once the voice pipeline exists. */
  speech: Pick<SpeechPlayback, "speakAsideAndWait">;
  /** Whether her voice can speak now. */
  voiceOn: () => boolean;
  /** The pet window's composer, whose explicit Stop is one control reaction. */
  surfaces: {
    onStop(cb: () => void): void;
    onLineChange(listener: (line: { look: BubbleLook } | null) => void): () => void;
  };
  now?: () => number;
  reducedMotion?: () => boolean;
}

export interface PlayfulWiring {
  /** The picks the open menu session may resist now. */
  getResistibleActions(sessionId: string): readonly ResistibleAction[];
  /** The menu's first pick on a resisted action: record it, show a sulky face and fire the trigger. */
  handleResisted(sessionId: string, action: ResistibleAction): void;
  /** Her side of the Quit take. */
  quitTake: QuitTake;
  /** The look her next line begins in. */
  bubbleLook(): BubbleLook;
  /** What she holds now: the Quit pill first, else the Notepad. */
  holding(): Holding;
  /** Runs agent-driven writes with control reactions muted. */
  runSuppressed<T>(fn: () => Promise<T> | T): Promise<T>;
  dispose(): void;
}

export function wirePlayful(deps: WirePlayfulDeps): PlayfulWiring {
  const now = deps.now ?? Date.now;
  const reducedMotion = deps.reducedMotion ?? prefersReducedMotion;
  const gate = createPlayfulGate({
    playfulEnabled: () => deps.settings.playfulReactionsSettings.get().enabled,
    reducedMotion,
    dnd: () => deps.activeHours.rest() !== null,
    stepAside: () => deps.stepAside.isAway(),
    presenting: () => deps.frontmostTracker.isPresenting(),
    fullscreen: () => deps.frontmostTracker.isFullscreen(),
    frontmostApp: () => deps.frontmostTracker.get()?.app,
    excludedApps: deps.settings.excludedAppsSettings,
    getConfig: () => deps.config.get().avatar.playful,
    now,
  });
  const reactions = createControlReactions({
    playfulGate: gate,
    bus: deps.bus,
    speakerSelection: deps.speakerSelection,
    clickThrough: deps.clickThroughSettings,
    vrmSelection: deps.vrmSelection,
    ...(deps.isMain
      ? {
          ttsSettings: deps.settings.ttsSettings,
          basePaceSettings: deps.settings.basePaceSettings,
        }
      : {}),
    onExplicitStop: (cb) => {
      let active = true;
      deps.surfaces.onStop(() => {
        if (active) cb();
      });
      return () => {
        active = false;
      };
    },
    now,
  });
  const resistedReaction = createResistedReaction({
    playfulGate: gate,
    bus: deps.bus,
    face: deps.renderer,
    mood: deps.activeMood,
    now,
  });
  const quitTake = createQuitTake({
    gate,
    availability: {
      isStanding: () => deps.availability().isStanding(),
      isConversationFree: () => deps.availability().isConversationFree(),
      canClaimBody: () => deps.availability().canClaimBody(),
    },
    renderer: deps.renderer,
    bus: deps.bus,
    speech: deps.speech,
    lines: () =>
      effectiveFillerPool(deps.settings.fillerSettings.get(), deps.config.get().filler)
        .quit_confirm,
    labels: () => ({
      label: t("character_menu.quit"),
      heldLabel: t("character_menu.quit_held"),
    }),
    now,
  });
  const mouthTape = createMouthTapeReaction({
    playfulGate: gate,
    voiceOn: deps.voiceOn,
    enabled: () => deps.settings.mouthTapeSettings.get().enabled,
    setMouthTape: deps.renderer.setMouthTape,
  });
  const notepad = createNotepadReaction({
    taped: deps.renderer.isMouthTaped,
    onLineChange: deps.surfaces.onLineChange,
    canPerform: () => deps.availability().isStanding() && deps.availability().isInTurnBodyFree(),
    preload: async () => {
      await Promise.all(NOTEPAD_CLIP_IDS.map((id) => deps.renderer.preloadMotion(id)));
    },
    setNotepad: deps.renderer.setNotepad,
  });

  return {
    getResistibleActions: (sessionId) => gate.getResistibleActions(sessionId),
    handleResisted: resistedReaction.handleResisted,
    quitTake,
    bubbleLook: notepad.bubbleLook,
    holding: () => quitTake.holding() ?? (deps.renderer.isNotepadHeld() ? "notepad" : null),
    runSuppressed: reactions.runSuppressed,
    dispose() {
      notepad.dispose();
      mouthTape.dispose();
      quitTake.dispose();
      reactions.dispose();
    },
  };
}
