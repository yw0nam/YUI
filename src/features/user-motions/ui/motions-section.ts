/** Settings › Body › Motions facade: custom motions, per-character overrides, variant groups and agent switches. */

import { createElement, type ReactNode } from "react";
import type { MotionRegistry } from "../../../contract/types";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionPreview } from "../../../io/bridge/settings-bridge";
import type { MotionSettingsStore } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import type { PetWindows } from "../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../settings/preset/preset-registry";
import { MotionsSection } from "./motions-section-view";

export interface StepAsideReader {
  get(): { manual: boolean; presentation: boolean };
  subscribe(cb: () => void): () => void;
}

export interface MotionsSectionDeps {
  /** Reads the loaded built-in motion registry from configs/motions.json. */
  getBuiltInMotions(): MotionRegistry;
  /** Device-wide custom motions library store. */
  userMotions: UserMotionsStore;
  /** Per-character motion settings store (overrides, variant groups, agent switches). */
  motionSettings: MotionSettingsStore;
  /** Opens the native picker and copies picked .vrma files into app data. */
  importVrmaFiles(): Promise<VrmaImportResult[]>;
  /** Deletes a custom clip's file from app data. */
  removeUserVrma(clipId: string): Promise<void>;
  /** Emits a preset-scoped motion preview to the character's pet window. */
  onPreview(preview: MotionPreview): void;
  /** Step-aside hold reader; Play disables with an inline note while away. */
  stepAside: StepAsideReader;
  /** Preset list + active preset id; with petWindows decides if this character has an open pet window. */
  presetRegistry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: Pick<PetWindows, "get" | "subscribe">;
  /** The preset id this settings window is editing. */
  editedPresetId: string;
  /** Display name of the edited character. */
  characterName(): string;
}

export function createMotionsSection(deps: MotionsSectionDeps): () => ReactNode {
  return () => createElement(MotionsSection, deps);
}
