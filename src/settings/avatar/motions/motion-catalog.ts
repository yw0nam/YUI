/** Projects the per-character motion catalog: the played registry, its variant groups and the agent motion ids. */
import type { Closeness, MotionRegistry, MotionRegistryEntry } from "../../../contract/types";
import type { MotionSettings } from "./motion-settings";
import type { UserMotionClip } from "./user-motions";

/** A library clip with the URL its file resolves to. */
export type ResolvedClip = UserMotionClip & { url: string };

/** One switchable clip of a variant group. */
export interface VariantGroupMember {
  ref: string;
  url: string;
  source: "builtin" | "custom";
  on: boolean;
}

/** One rotating group of one built-in entry, at one closeness for idle. */
export interface VariantGroupView {
  entryId: string;
  members: VariantGroupMember[];
}

/** What the pet window plays and the settings rows show. */
export interface MotionCatalog {
  registry: MotionRegistry;
  agentMotionIds: string[];
  groups: Record<string, VariantGroupView>;
}

/** The catalog side of the idle overlay — the `idle` entry of configs/motions.json. */
export type IdleVariantPool = Pick<
  MotionRegistryEntry,
  "vrma_path" | "variants" | "closeness_variants"
>;

/** Motion keys the agent may trigger via generate_express/motion cues. */
export function agentTriggerableMotionIds(motions: MotionRegistry): string[] {
  return Object.entries(motions)
    .filter(
      ([, entry]) =>
        entry.kind !== "reactive" && entry.kind !== "ambient" && entry.broker_publish !== false,
    )
    .map(([id]) => id);
}

/** The catalog pool at `closeness`: its own list, else the plain variants, else the baseline alone. */
export function idleCatalog(_pool: IdleVariantPool, _closeness: Closeness): readonly string[] {
  return [];
}

export function projectMotionCatalog(
  _builtIn: MotionRegistry,
  _clips: readonly ResolvedClip[],
  _settings: MotionSettings,
): MotionCatalog {
  return { registry: {}, agentMotionIds: [], groups: {} };
}
