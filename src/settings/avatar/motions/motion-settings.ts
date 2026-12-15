/** Per-character motion choices: clip overrides, variant switches and agent switches under yui.motion_settings. */
import type { PersistedStorage } from "../../persisted-store";

export interface MotionSettings {
  clipOverrides: Record<string, string>;
  addedVariants: Record<string, string[]>;
  disabledVariants: Record<string, string[]>;
  agentDisabled: string[];
}

export type MotionSettingsStorage = PersistedStorage<MotionSettings>;

export function createMotionSettings(_opts?: { storage?: MotionSettingsStorage }) {
  const state: MotionSettings = {
    clipOverrides: {},
    addedVariants: {},
    disabledVariants: {},
    agentDisabled: ["stub"],
  };
  return {
    get: () => state,
    current: () => state,
    setOverride: (_entryId: string, _clipId: string | null): void => {},
    addVariant: (_groupKey: string, _clipId: string): void => {},
    removeVariant: (_groupKey: string, _clipId: string): void => {},
    setVariantOn: (_groupKey: string, _ref: string, _on: boolean): void => {},
    setAgentEnabled: (_ref: string, _on: boolean): void => {},
    reloadFromStorage: (): void => {},
    subscribe: (_cb: (s: MotionSettings) => void) => () => {},
    dispose: (): void => {},
  };
}
