/** Settings-window adapter for the motion rows: reads built-in motions, preview gate and character name from plain ports. */

import type { ReactNode } from "react";
import type { ConfigStore } from "../../../config/store";
import type { PersonaConfig } from "../../../config/validators/persona/types";
import type { MotionRegistry } from "../../../contract/types";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionPreview } from "../../../io/bridge/settings-bridge";
import type { MotionSettingsStore } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import type { createAgentSettings } from "../../../settings/backend/agent-settings";
import { isCharacterWindowOpen, type PetWindows } from "../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../settings/preset/preset-registry";
import { presetDisplayName } from "../../../ui/preset-display-name";
import { type ClipFetch, createMotionsSection } from "./motions-section";

export interface StepAsideAwayPort {
  isAway(): boolean;
  subscribe(cb: () => void): () => void;
}

export interface SettingsMotionsSectionDeps {
  config: Pick<ConfigStore, "get">;
  userMotions: UserMotionsStore;
  motionSettings: MotionSettingsStore;
  agentSettings?: Pick<ReturnType<typeof createAgentSettings>, "current">;
  presetRegistry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: Pick<PetWindows, "get" | "subscribe">;
  editedPresetId: string;
  importVrmaFiles(): Promise<VrmaImportResult[]>;
  removeUserVrma(clipId: string): Promise<void>;
  onPreview(preview: MotionPreview): void;
  stepAside: StepAsideAwayPort;
  fetchClip?: ClipFetch;
}

function readBuiltInMotions(config: Pick<ConfigStore, "get">): MotionRegistry {
  try {
    return config.get().motions;
  } catch {
    return {};
  }
}

function readPersona(config: Pick<ConfigStore, "get">): PersonaConfig | undefined {
  try {
    return config.get().persona;
  } catch {
    return undefined;
  }
}

export function createSettingsMotionsSection(deps: SettingsMotionsSectionDeps): () => ReactNode {
  return createMotionsSection({
    getBuiltInMotions: () => readBuiltInMotions(deps.config),
    userMotions: deps.userMotions,
    motionSettings: deps.motionSettings,
    importVrmaFiles: deps.importVrmaFiles,
    removeUserVrma: deps.removeUserVrma,
    onPreview: deps.onPreview,
    fetchClip: deps.fetchClip,
    previewGate: {
      isAway: deps.stepAside.isAway,
      isWindowOpen: () =>
        isCharacterWindowOpen(
          deps.editedPresetId,
          deps.presetRegistry.get().active,
          deps.petWindows.get(),
        ),
      subscribe(cb) {
        const offAway = deps.stepAside.subscribe(cb);
        const offPresets = deps.presetRegistry.subscribe(cb);
        const offWindows = deps.petWindows.subscribe(cb);
        return () => {
          offAway();
          offPresets();
          offWindows();
        };
      },
    },
    characterName: () => {
      const state = deps.presetRegistry.get();
      const entry = state.list.find((e) => e.id === deps.editedPresetId) ?? {
        id: deps.editedPresetId,
        name: deps.editedPresetId,
      };
      return presetDisplayName(entry, {
        card: deps.agentSettings?.current().card,
        persona: readPersona(deps.config),
      });
    },
  });
}
