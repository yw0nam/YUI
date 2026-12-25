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

/** The catalog pool at `closeness`: the baseline alone while she speaks; else its own list, else the plain variants, else the baseline alone. */
export function idleCatalog(
  pool: IdleVariantPool,
  closeness: Closeness,
  speaking: boolean,
): readonly string[] {
  if (speaking) return [pool.vrma_path];
  const closenessPool = closeness === "neutral" ? undefined : pool.closeness_variants?.[closeness];
  return closenessPool ?? (pool.variants?.length ? pool.variants : [pool.vrma_path]);
}

/** The clips an entry may preview: its own clip, its default clip, and its groups' members. */
export function previewClips(catalog: MotionCatalog, id: string): string[] {
  if (!Object.hasOwn(catalog.registry, id)) return [];
  const entry = catalog.registry[id];
  if (!entry) return [];
  const clips = new Set<string>([entry.vrma_path]);
  if (entry.default_vrma_path !== undefined) clips.add(entry.default_vrma_path);
  for (const group of Object.values(catalog.groups)) {
    if (group.entryId !== id) continue;
    for (const member of group.members) clips.add(member.url);
  }
  return [...clips];
}

/** Own-key list lookup, so ids such as `constructor` never read Object.prototype. */
export function ownList(record: Record<string, string[]>, key: string): string[] {
  return Object.hasOwn(record, key) ? [...(record[key] ?? [])] : [];
}

function projectRegistry(
  builtIn: MotionRegistry,
  clips: readonly ResolvedClip[],
  settings: MotionSettings,
  clipById: ReadonlyMap<string, ResolvedClip>,
): {
  registryById: Map<string, MotionRegistryEntry>;
  customClipIdByMotionId: Map<string, string>;
} {
  const registryById = new Map<string, MotionRegistryEntry>();
  for (const [id, entry] of Object.entries(builtIn)) {
    registryById.set(id, { ...entry });
  }

  const customClipIdByMotionId = new Map<string, string>();
  for (const clip of clips) {
    if (registryById.has(clip.motionId)) continue;
    registryById.set(clip.motionId, {
      vrma_path: clip.url,
      kind: "oneshot",
      loop: false,
      priority: 70,
      interrupt_policy: "replace",
    });
    customClipIdByMotionId.set(clip.motionId, clip.clipId);
  }

  for (const [entryId, clipId] of Object.entries(settings.clipOverrides)) {
    if (!Object.hasOwn(builtIn, entryId)) continue;
    const clip = clipById.get(clipId);
    if (!clip) continue;
    const builtInEntry = builtIn[entryId];
    if (!builtInEntry) continue;
    if (builtInEntry.variants !== undefined || builtInEntry.closeness_variants !== undefined) {
      continue;
    }
    const entry = registryById.get(entryId);
    if (!entry) continue;
    entry.vrma_path = clip.url;
    entry.default_vrma_path = builtInEntry.vrma_path;
  }

  return { registryById, customClipIdByMotionId };
}

function projectGroups(
  builtIn: MotionRegistry,
  registryById: Map<string, MotionRegistryEntry>,
  settings: MotionSettings,
  clipById: ReadonlyMap<string, ResolvedClip>,
): Record<string, VariantGroupView> {
  const groupEntries: Array<[string, VariantGroupView]> = [];
  const projectGroup = (
    groupKey: string,
    entryId: string,
    builtInPaths: readonly string[],
  ): string[] => {
    const addedIds = ownList(settings.addedVariants, groupKey);
    const disabled = ownList(settings.disabledVariants, groupKey);
    const members: VariantGroupMember[] = builtInPaths.map((path) => ({
      ref: path,
      url: path,
      source: "builtin",
      on: !disabled.includes(path),
    }));
    for (const clipId of addedIds) {
      const clip = clipById.get(clipId);
      if (!clip) continue;
      members.push({
        ref: clip.clipId,
        url: clip.url,
        source: "custom",
        on: !disabled.includes(clip.clipId),
      });
    }
    groupEntries.push([groupKey, { entryId, members }]);
    return members.filter((member) => member.on).map((member) => member.url);
  };

  for (const [entryId, builtInEntry] of Object.entries(builtIn)) {
    const entry = registryById.get(entryId);
    if (!entry || builtInEntry.variants === undefined) continue;
    entry.variants = projectGroup(entryId, entryId, builtInEntry.variants);
    if (entryId !== "idle") continue;
    for (const [closenessKey, pool] of Object.entries(builtInEntry.closeness_variants ?? {})) {
      const urls = projectGroup(`idle.${closenessKey}`, entryId, pool);
      entry.closeness_variants = {
        ...(entry.closeness_variants ?? {}),
        [closenessKey]: urls,
      };
    }
  }

  return Object.fromEntries(groupEntries);
}

function projectAgentMotionIds(
  builtIn: MotionRegistry,
  registry: MotionRegistry,
  customClipIdByMotionId: ReadonlyMap<string, string>,
  settings: MotionSettings,
): string[] {
  return agentTriggerableMotionIds(registry).filter((motionId) => {
    if (Object.hasOwn(builtIn, motionId)) return !settings.agentDisabled.includes(motionId);
    const clipId = customClipIdByMotionId.get(motionId);
    return clipId === undefined || !settings.agentDisabled.includes(clipId);
  });
}

export function projectMotionCatalog(
  builtIn: MotionRegistry,
  clips: readonly ResolvedClip[],
  settings: MotionSettings,
): MotionCatalog {
  const clipById = new Map<string, ResolvedClip>();
  for (const clip of clips) clipById.set(clip.clipId, clip);

  const { registryById, customClipIdByMotionId } = projectRegistry(
    builtIn,
    clips,
    settings,
    clipById,
  );
  const groups = projectGroups(builtIn, registryById, settings, clipById);
  const registry = Object.fromEntries(registryById) as MotionRegistry;
  const agentMotionIds = projectAgentMotionIds(builtIn, registry, customClipIdByMotionId, settings);
  return { registry, agentMotionIds, groups };
}
