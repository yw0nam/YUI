/** Single-owner observer for fourth-wall control reactions. */

import type { ControlReactionKind } from "../../../contract/types";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { SelectionChangeCause } from "../../../io/assets/selection-store";
import { isNoVoice } from "../../../io/voice/voices/speaker-selection";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import type { PlayfulGate } from "./playful-gate";

export interface ControlReactionsDeps {
  playfulGate: Pick<PlayfulGate, "canEmitControlReaction" | "markControlReaction">;
  bus: Pick<EventBus, "push">;
  speakerSelection: {
    getActiveId(): string;
    subscribe(cb: (active: { id: string }, cause: SelectionChangeCause) => void): () => void;
  };
  /** A device-wide store: only the main window observes it, so a user edit emits once. */
  ttsSettings?: {
    get(): { enabled: boolean };
    subscribe(cb: (state: { enabled: boolean }) => void): () => void;
  };
  /** A device-wide store: only the main window observes it, so a user edit emits once. */
  basePaceSettings?: {
    get(): { pace: BasePace };
    subscribe(cb: (state: { pace: BasePace }) => void): () => void;
  };
  clickThrough: {
    get(): { enabled: boolean };
    subscribe(cb: (state: { enabled: boolean }) => void): () => void;
  };
  vrmSelection: {
    getActiveId(): string;
    getActive(): { id: string; label?: string };
    subscribe(cb: (active: { id: string }, cause: SelectionChangeCause) => void): () => void;
  };
  /** The explicit Stop button/control only — never voice barge-in or unified-chat stop relays. */
  onExplicitStop: (cb: () => void) => () => void;
  now?: () => number;
}

export function createControlReactions(deps: ControlReactionsDeps): {
  dispose(): void;
  /** Runs agent-driven writes with emissions muted; snapshots still advance. */
  runSuppressed<T>(fn: () => Promise<T> | T): Promise<T>;
} {
  const now = deps.now ?? Date.now;
  const unsubscribes: Array<() => void> = [];
  let suppressed = 0;

  function emit(control: ControlReactionKind, value: string, at: number): void {
    if (suppressed > 0) return;
    if (!deps.playfulGate.canEmitControlReaction(control, at)) return;
    const pushed = deps.bus.push({
      source: "os_event_watcher",
      event_name: "proactive.ui_control_changed",
      ts: at,
      payload: { control, value },
    });
    if (pushed) deps.playfulGate.markControlReaction(control, at);
  }

  let prevSpeakerId = deps.speakerSelection.getActiveId();
  unsubscribes.push(
    deps.speakerSelection.subscribe((active, cause) => {
      const previous = prevSpeakerId;
      prevSpeakerId = active.id;
      if (
        (cause === "select" || cause === "reload") &&
        !isNoVoice(previous) &&
        isNoVoice(active.id)
      ) {
        emit("voice_muted", "muted", now());
      }
    }),
  );

  if (deps.ttsSettings) {
    const ttsSettings = deps.ttsSettings;
    let ttsEnabled = ttsSettings.get().enabled;
    unsubscribes.push(
      ttsSettings.subscribe(({ enabled }) => {
        const previous = ttsEnabled;
        ttsEnabled = enabled;
        if (previous && !enabled) emit("voice_muted", "muted", now());
      }),
    );
  }

  if (deps.basePaceSettings) {
    const basePaceSettings = deps.basePaceSettings;
    let basePace = basePaceSettings.get().pace;
    unsubscribes.push(
      basePaceSettings.subscribe(({ pace }) => {
        const previous = basePace;
        basePace = pace;
        if (previous !== "low" && pace === "low") emit("pace_less", "low", now());
      }),
    );
  }

  let clickThrough = deps.clickThrough.get().enabled;
  unsubscribes.push(
    deps.clickThrough.subscribe(({ enabled }) => {
      const previous = clickThrough;
      clickThrough = enabled;
      if (!previous && enabled) emit("click_through", "on", now());
    }),
  );

  // The first active id is the boot snapshot; only a user select or cross-window reload swaps the body.
  let prevVrmId = deps.vrmSelection.getActiveId();
  unsubscribes.push(
    deps.vrmSelection.subscribe((active, cause) => {
      const previous = prevVrmId;
      prevVrmId = active.id;
      if ((cause === "select" || cause === "reload") && previous !== active.id) {
        const activeVrm = deps.vrmSelection.getActive();
        emit("body_swapped", activeVrm.label ?? activeVrm.id, now());
      }
    }),
  );

  unsubscribes.push(
    deps.onExplicitStop(() => {
      emit("speech_stopped", "stopped", now());
    }),
  );

  return {
    dispose() {
      for (const off of unsubscribes) off();
      unsubscribes.length = 0;
    },
    async runSuppressed(fn) {
      suppressed += 1;
      try {
        return await fn();
      } finally {
        suppressed -= 1;
      }
    },
  };
}
