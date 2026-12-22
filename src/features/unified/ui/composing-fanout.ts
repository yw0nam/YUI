/** One composing signal toward every preset named, ending the session on presets it leaves. */

export interface ComposingFanout {
  /** Sends `composing` to `targets`, and `false` to any preset that received it before and is not in `targets`. */
  set(composing: boolean, targets: readonly string[]): void;
}

export function createComposingFanout(
  emit: (presetId: string, composing: boolean) => void,
): ComposingFanout {
  let active = new Set<string>();
  return {
    set(composing, targets) {
      const next = new Set(composing ? targets : []);
      for (const id of active) if (!next.has(id)) emit(id, false);
      for (const id of next) if (!active.has(id)) emit(id, true);
      active = next;
    },
  };
}
