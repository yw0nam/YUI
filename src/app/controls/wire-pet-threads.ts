/** Wires the pet window's Threads chip and Thread reactions. */

import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import type { ConfigStore } from "../../config/store";
import type { EffectiveHold } from "../../features/step-aside";
import {
  type ThreadReactionDeps,
  wireThreadReactions,
  wireThreadsChip,
} from "../../features/threads";
import type { TerminalClient } from "../../io/terminal/terminal-client";
import type { ThreadsClient } from "../../io/threads/threads-client";
import type { SpeechPlayback } from "../../io/voice/tts/speech-playback";
import type { ThreadsWindowController } from "../../io/window/openers/threads-window";
import type { Renderer } from "../../renderer";
import type { DelegationChipSettingsStore } from "../../settings/panels/delegation-chip-settings";
import type { SettingsStores } from "../../settings/settings-stores";
import type { wireLocomotion } from "../stage/wire-locomotion";

export function wirePetThreads(deps: {
  threads: ThreadsClient | null;
  terminal: TerminalClient | null;
  threadsWindow: ThreadsWindowController | null;
  chipColumn: HTMLElement;
  chipFold: DelegationChipSettingsStore;
  hold: EffectiveHold;
  availability: CharacterAvailability;
  speechPlayback: Pick<SpeechPlayback, "speakAsideAndWait">;
  locomotion: Pick<ReturnType<typeof wireLocomotion>, "getAvatarExecutor" | "armedSit">;
  threadTurn: ThreadReactionDeps["turn"];
  renderer: Pick<Renderer, "showFace" | "land">;
  settings: Pick<
    SettingsStores,
    | "threadReactionsSettings"
    | "threadReactionThresholdsSettings"
    | "presenceSettings"
    | "fillerSettings"
  >;
  config: Pick<ConfigStore, "get">;
  register: (dispose: () => void) => void;
}): void {
  const { register } = deps;
  // After the signal chips, before the delegation chip.
  const threadsChip = wireThreadsChip({
    client: deps.threads,
    terminal: deps.terminal,
    threadsWindow: deps.threadsWindow,
    mount: deps.chipColumn,
    collapsed: deps.chipFold,
    isDndOn: () => deps.hold.held(),
  });
  register(threadsChip.dispose);
  register(
    wireThreadReactions({
      threads: deps.threads,
      threadsWindow: deps.threadsWindow,
      slotRect: threadsChip.slotRect,
      chipTaps: threadsChip.onTap,
      availability: deps.availability,
      speechPlayback: deps.speechPlayback,
      locomotion: deps.locomotion,
      renderer: deps.renderer,
      settings: deps.settings,
      hold: deps.hold,
      config: deps.config,
      threadTurn: deps.threadTurn,
    }),
  );
}
