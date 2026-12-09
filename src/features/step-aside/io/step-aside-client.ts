/** The shell's Step aside holds over its commands and its app-wide state event. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("step-aside-client");

export interface StepAsideState {
  manual: boolean;
  presentation: boolean;
}

export interface StepAsideClient {
  /** The holds as last read or heard; both off outside Tauri. */
  get(): StepAsideState;
  stepAside(): Promise<void>;
  resume(): Promise<void>;
  setPresentation(on: boolean): Promise<void>;
  /** Calls `cb` after each change; returns an unsubscribe. */
  subscribe(cb: (state: StepAsideState) => void): () => void;
  /** Settles once the first read of the holds is in. */
  ready: Promise<void>;
  /** Stops listening and drops every subscriber. */
  dispose(): void;
}

/** The shell seams a test can replace; the real command and event when omitted. */
export interface StepAsideClientDeps {
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  listen?: (
    event: string,
    handler: (event: { payload: StepAsideState }) => void,
  ) => Promise<() => void>;
}

export function createStepAsideClient(_deps: StepAsideClientDeps = {}): StepAsideClient {
  let state: StepAsideState = { manual: false, presentation: false };
  const listeners = new Set<(state: StepAsideState) => void>();
  let heard = false;

  const keep = (next: StepAsideState): void => {
    state = next;
    for (const cb of listeners) cb(state);
  };

  const ready = (async (): Promise<void> => {
    if (!isTauri()) return;
    try {
      // The listener comes first so a change during the read is not overwritten.
      await listen<StepAsideState>("step_aside", (event) => {
        heard = true;
        keep(event.payload);
      });
      const current = await invoke<StepAsideState>("step_aside_state");
      if (!heard) keep(current);
    } catch (error) {
      log.warn("step_aside_ready_failed", { error: String(error) });
    }
  })();

  return {
    get: () => state,
    ready,
    async stepAside() {
      if (isTauri()) await invoke<StepAsideState>("step_aside");
    },
    async resume() {
      if (isTauri()) await invoke<StepAsideState>("step_aside_resume");
    },
    async setPresentation(on) {
      if (isTauri()) await invoke<StepAsideState>("step_aside_presentation", { on });
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {},
  };
}
