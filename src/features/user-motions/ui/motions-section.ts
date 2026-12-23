/** The Character tab's motion rows, as a facade: custom motions, per-character overrides, variant groups and agent switches. */

import { createElement, type ReactNode } from "react";
import type { MotionRegistry } from "../../../contract/types";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionPreview } from "../../../io/bridge/settings-bridge";
import type { MotionSettingsStore } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionsStore } from "../../../settings/avatar/motions/user-motions";
import { MotionsSection } from "./motions-section-view";

export interface MotionPreviewGate {
  /** True while Step aside or presentation hold keeps characters away. */
  isAway(): boolean;
  /** True while the edited character currently has an open pet window. */
  isWindowOpen(): boolean;
  /** Subscribes to away or open-window changes; returns an unsubscribe. */
  subscribe(cb: () => void): () => void;
}

/** Fetch seam used to check whether a custom clip file is still present on disk (HEAD). */
export type ClipFetch = (url: string, init?: RequestInit) => Promise<Pick<Response, "ok">>;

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
  /** Away and open-window gate that disables Play with an inline note. */
  previewGate: MotionPreviewGate;
  /** Display name of the edited character. */
  characterName(): string;
  /** Asset fetch used for HEAD availability checks; defaults to native globalThis.fetch. */
  fetchClip?: ClipFetch;
}

export function createMotionsSection(deps: MotionsSectionDeps): () => ReactNode {
  return () => createElement(MotionsSection, deps);
}
