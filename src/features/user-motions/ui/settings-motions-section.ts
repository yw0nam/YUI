/** Settings-window adapter for Body › Motions: reads built-in motions and character display name from plain ports. */

import type { ReactNode } from "react";
import type { ConfigStore } from "../../../config/store";
import type { PersonaConfig } from "../../../config/validators/persona/types";
import type { MotionRegistry } from "../../../contract/types";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionPreview } from "../../../io/bridge/settings-bridge";
import type { MotionSettingsStore } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import type { AgentSettings } from "../../../settings/backend/agent-settings";
import type { PetWindows } from "../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../settings/preset/preset-registry";
import { presetDisplayName } from "../../../ui/preset-display-name";
import { createMotionsSection, type StepAsideReader } from "./motions-section";

export interface SettingsMotionsSectionDeps {
  config: Pick<ConfigStore, "get">;
  userMotions: UserMotionsStore;
  motionSettings: MotionSettingsStore;
  agentSettings?: Pick<AgentSettings, "current">;
  presetRegistry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: Pick<PetWindows, "get" | "subscribe">;
  editedPresetId: string;
  importVrmaFiles(): Promise<VrmaImportResult[]>;
  removeUserVrma(clipId: string): Promise<void>;
  onPreview(preview: MotionPreview): void;
  stepAside: StepAsideReader;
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
    stepAside: deps.stepAside,
    presetRegistry: deps.presetRegistry,
    petWindows: deps.petWindows,
    editedPresetId: deps.editedPresetId,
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
