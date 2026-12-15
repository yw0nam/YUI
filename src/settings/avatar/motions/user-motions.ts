/** Device-wide custom motion clip library store under yui.user_motions. */
import type { PersistedStorage } from "../../persisted-store";

/** One added clip: its opaque clipId, the motion id the agent sees, and its absolute file path. */
export interface UserMotionClip {
  clipId: string;
  motionId: string;
  file: string;
}

export interface UserMotions {
  clips: UserMotionClip[];
}

export type UserMotionsStorage = PersistedStorage<UserMotions>;

export function createUserMotions(_opts?: { storage?: UserMotionsStorage }) {
  const state: UserMotions = { clips: [] };
  return {
    get: () => state,
    current: () => state,
    add: (
      _results: Array<{ clipId: string; file: string; fileName: string }>,
      _builtInIds: readonly string[],
    ): string[] => [],
    rename: (
      _clipId: string,
      _motionId: string,
      _builtInIds: readonly string[],
    ): "ok" | "invalid" | "taken" => "ok",
    remove: (_clipId: string): void => {},
    reloadFromStorage: (): void => {},
    subscribe: (_cb: (s: UserMotions) => void) => () => {},
    dispose: (): void => {},
  };
}
