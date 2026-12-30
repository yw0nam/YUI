/** Main only: Thread reactions read the window's Threads client, the Threads window, the chip's taps, presence, the availability owner, the stage and the seat, and hold or fire the snapshot Threads' buffered turns; a window without a Threads client wires nothing. */

import { invoke } from "@tauri-apps/api/core";
import type { CharacterAvailability } from "../../../../ambient/availability/character-availability";
import type { ConfigStore } from "../../../../config/store";
import type { ScreenRect, WindowRect } from "../../../../contract";
import { createPresence } from "../../../../io/presence/presence";
import type { ThreadsClient } from "../../../../io/threads/threads-client";
import { effectiveFillerPool } from "../../../../io/voice/filler/filler-pool";
import type { SpeechPlayback } from "../../../../io/voice/tts/speech-playback";
import type { ThreadsWindowController } from "../../../../io/window/openers/threads-window";
import type { Renderer } from "../../../../renderer";
import type { SettingsStores } from "../../../../settings/settings-stores";
import { createThreadReaction, type ThreadReactionDeps } from "../../ambient/thread-reaction";

export function wireThreadReactions(deps: {
  threads: ThreadsClient | null;
  threadsWindow: ThreadsWindowController | null;
  /** The Threads chip's slot rect; null without a chip. */
  slotRect: (() => ScreenRect) | null;
  /** The chip's tap subscription; a no-op without a chip. */
  chipTaps: (cb: () => void) => () => void;
  /** Whether she is free for a staging of her own. */
  availability: Pick<CharacterAvailability, "isFree">;
  speechPlayback: Pick<SpeechPlayback, "speakAsideAndWait">;
  locomotion: {
    getAvatarExecutor: ThreadReactionDeps["getExecutor"];
    armedSit: ThreadReactionDeps["armedSit"];
  };
  renderer: Pick<Renderer, "showFace" | "land">;
  settings: Pick<
    SettingsStores,
    | "threadReactionsSettings"
    | "threadReactionThresholdsSettings"
    | "presenceSettings"
    | "fillerSettings"
  >;
  /** This pet window's effective hold: Rest, Step aside, presentation and the lock. */
  hold: { held(): boolean };
  config: Pick<ConfigStore, "get">;
  threadTurn: ThreadReactionDeps["turn"];
}): () => void {
  const {
    threads,
    threadsWindow,
    slotRect,
    chipTaps,
    speechPlayback,
    locomotion,
    renderer,
    settings,
  } = deps;
  if (!threads || !threadsWindow) return () => {};
  const presence = createPresence({
    threshold: () => settings.presenceSettings.get().value,
  });
  const reaction = createThreadReaction({
    threads,
    enabled: settings.threadReactionsSettings,
    thresholds: settings.threadReactionThresholdsSettings,
    isPresent: () => presence.isPresent(),
    isDndOn: () => deps.hold.held(),
    chipTaps,
    isFree: deps.availability.isFree,
    getExecutor: locomotion.getAvatarExecutor,
    armedSit: locomotion.armedSit,
    threadsWindow,
    slotRect: () => slotRect?.(),
    listWindows: () => invoke<WindowRect[]>("list_windows"),
    speak: (text, tier) => speechPlayback.speakAsideAndWait(text, tier),
    lines: () => effectiveFillerPool(settings.fillerSettings.get(), deps.config.get().filler),
    showFace: (signal) => renderer.showFace(signal),
    land: () => renderer.land(),
    turn: deps.threadTurn,
  });
  return () => {
    reaction.dispose();
    presence.dispose();
  };
}
