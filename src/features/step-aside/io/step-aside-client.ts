/** The shell's Step aside holds over its commands and its app-wide state event. */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("step-aside-client");

export interface StepAsideState {
  manual: boolean;
  presentation: boolean;
}

/** Whether Step aside or presentation hold keeps characters away. */
export function isStepAsideAway(state: StepAsideState): boolean {
  return state.manual || state.presentation;
}

export interface StepAsideClient {
  /** The holds as last read or heard; both off outside Tauri. */
  get(): StepAsideState;
  /** True while manual Step aside or presentation hold is active. */
  isAway(): boolean;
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

type Call = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = (
  event: string,
  handler: (event: { payload: StepAsideState }) => void,
) => Promise<() => void>;

/** The shell seams a test can replace; the real command and event when omitted. */
export interface StepAsideClientDeps {
  invoke?: Call;
  listen?: Listen;
}

export function createStepAsideClient(deps: StepAsideClientDeps = {}): StepAsideClient {
  const call: Call = deps.invoke ?? tauriInvoke;
  const listen: Listen = deps.listen ?? tauriListen;
  // An injected pair is the seam itself; otherwise only the desktop runtime can answer.
  const live = (deps.invoke !== undefined && deps.listen !== undefined) || isTauri();
  let state: StepAsideState = { manual: false, presentation: false };
  const listeners = new Set<(state: StepAsideState) => void>();
  let heard = false;
  let unlisten: (() => void) | undefined;
  let disposed = false;

  const keep = (next: StepAsideState): void => {
    state = next;
    for (const cb of listeners) cb(state);
  };

  let ready: Promise<void> = Promise.resolve();
  if (live) {
    ready = (async (): Promise<void> => {
      try {
        // The listener comes first so a change during the read is not overwritten.
        const stop = await listen("step_aside", (event) => {
          if (disposed) return;
          heard = true;
          keep(event.payload);
        });
        if (disposed) stop();
        else unlisten = stop;
        const current = (await call("step_aside_state")) as StepAsideState | undefined;
        if (current && !heard && !disposed) keep(current);
      } catch (error) {
        log.warn("step_aside_ready_failed", { error: String(error) });
      }
    })();
  }

  return {
    get: () => state,
    isAway: () => isStepAsideAway(state),
    ready,
    async stepAside() {
      if (live) await call("step_aside");
    },
    async resume() {
      if (live) await call("step_aside_resume");
    },
    async setPresentation(on) {
      if (live) await call("step_aside_presentation", { on });
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {
      disposed = true;
      unlisten?.();
      unlisten = undefined;
      listeners.clear();
    },
  };
}
