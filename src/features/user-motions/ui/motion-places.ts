/** Situation grouping, catalog labels, usage lookup and changed-count helpers for the places row. */

import type { MotionRegistry } from "../../../contract/types";
import {
  agentTriggerableMotionIds,
  type MotionCatalog,
  ownList,
} from "../../../settings/avatar/motions/motion-catalog";
import type { MotionSettings } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { t } from "../../../ui/i18n";

export type SituationGroupId =
  | "touch"
  | "idle"
  | "conversation"
  | "settings"
  | "moving"
  | "working"
  | "other";

export const SITUATION_GROUPS: readonly { id: SituationGroupId; labelKey: string }[] = [
  { id: "touch", labelKey: "motions.group.touch" },
  { id: "idle", labelKey: "motions.group.idle" },
  { id: "conversation", labelKey: "motions.group.conversation" },
  { id: "settings", labelKey: "motions.group.settings" },
  { id: "moving", labelKey: "motions.group.moving" },
  { id: "working", labelKey: "motions.group.working" },
  { id: "other", labelKey: "motions.group.other" },
];

export const IDLE_CLOSENESS_GROUPS: readonly { groupKey: string; labelKey: string }[] = [
  { groupKey: "idle.closer", labelKey: "motions.closeness.closer" },
  { groupKey: "idle", labelKey: "motions.closeness.neutral" },
  { groupKey: "idle.distant", labelKey: "motions.closeness.distant" },
];

/** Ordered map matching configs/motions.json; unlisted built-in ids fall into `other`. */
const CATALOG_ORDER: readonly { id: string; group: SituationGroupId }[] = [
  // Touch (7)
  { id: "head_pat_closer", group: "touch" },
  { id: "head_pat", group: "touch" },
  { id: "head_pat_distant", group: "touch" },
  { id: "body_tap_closer", group: "touch" },
  { id: "body_tap", group: "touch" },
  { id: "body_tap_distant", group: "touch" },
  { id: "drag", group: "touch" },
  // Idle (2)
  { id: "idle", group: "idle" },
  { id: "window_sit", group: "idle" },
  // In conversation (13)
  { id: "happy", group: "conversation" },
  { id: "laugh", group: "conversation" },
  { id: "embarrassed", group: "conversation" },
  { id: "sheepish", group: "conversation" },
  { id: "sulk", group: "conversation" },
  { id: "dance", group: "conversation" },
  { id: "thinking", group: "conversation" },
  { id: "thinking_free", group: "conversation" },
  { id: "guide", group: "conversation" },
  { id: "talk", group: "conversation" },
  { id: "startled", group: "conversation" },
  { id: "flustered", group: "conversation" },
  { id: "shy", group: "conversation" },
  // Settings visit (10)
  { id: "hi_01", group: "settings" },
  { id: "hi_02", group: "settings" },
  { id: "bow", group: "settings" },
  { id: "excited", group: "settings" },
  { id: "gaow", group: "settings" },
  { id: "peek_in", group: "settings" },
  { id: "peek", group: "settings" },
  { id: "stretch", group: "settings" },
  { id: "idle_10", group: "settings" },
  { id: "calm", group: "settings" },
  // Moving (10)
  { id: "walk", group: "moving" },
  { id: "jump", group: "moving" },
  { id: "falling", group: "moving" },
  { id: "landing", group: "moving" },
  { id: "climb_up", group: "moving" },
  { id: "climb_up_done", group: "moving" },
  { id: "climb_down", group: "moving" },
  { id: "climb_down_landing", group: "moving" },
  { id: "entrance_peek", group: "moving" },
  { id: "entrance_pop", group: "moving" },
  // Working (10)
  { id: "tool_pull", group: "working" },
  { id: "tool_tap", group: "working" },
  { id: "tool_push", group: "working" },
  { id: "tool_puzzled", group: "working" },
  { id: "tool_solved", group: "working" },
  { id: "tool_sit_pull", group: "working" },
  { id: "tool_sit_tap", group: "working" },
  { id: "tool_sit_push", group: "working" },
  { id: "tool_sit_puzzled", group: "working" },
  { id: "tool_sit_solved", group: "working" },
  // Other (19)
  { id: "banzai", group: "other" },
  { id: "peace", group: "other" },
  { id: "orz", group: "other" },
  { id: "sleep", group: "other" },
  { id: "quit_take", group: "other" },
  { id: "quit_return", group: "other" },
  { id: "note_raise", group: "other" },
  { id: "note_hold", group: "other" },
  { id: "note_lower", group: "other" },
  { id: "chair_sit_down", group: "other" },
  { id: "chair_watch_in", group: "other" },
  { id: "chair_watch", group: "other" },
  { id: "chair_doze_in_01", group: "other" },
  { id: "chair_doze_01", group: "other" },
  { id: "chair_wake_01", group: "other" },
  { id: "chair_doze_in_02", group: "other" },
  { id: "chair_doze_02", group: "other" },
  { id: "chair_wake_02", group: "other" },
  { id: "chair_stand_up", group: "other" },
];

const KNOWN_IDS = new Set(CATALOG_ORDER.map((item) => item.id));

/** Extracts a readable clip stem from a VRMA path such as `/motions/calm.vrma` → `calm`. */
export function fileStem(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/\.vrma$/i, "");
}

/** Localized display label for a built-in motion id, falling back to the raw id. */
export function placeLabel(entryId: string): string {
  const key = `motions.place.${entryId}`;
  const label = t(key);
  return label === key ? entryId : label;
}

/** Localized display label for a variant group key (`idle.closer` → `Idle · Close`). */
export function variantGroupLabel(groupKey: string): string {
  const idleSub = IDLE_CLOSENESS_GROUPS.find((g) => g.groupKey === groupKey);
  if (idleSub) return `${placeLabel("idle")} · ${t(idleSub.labelKey)}`;
  return placeLabel(groupKey);
}

/** Built-in entry ids belonging to `groupId`, in catalog table order plus any unlisted ids in `other`. */
export function entriesForSituation(builtIn: MotionRegistry, groupId: SituationGroupId): string[] {
  const ordered = CATALOG_ORDER.filter(
    (item) => item.group === groupId && Object.hasOwn(builtIn, item.id),
  ).map((item) => item.id);
  if (groupId !== "other") return ordered;
  const extras = Object.keys(builtIn).filter((id) => !KNOWN_IDS.has(id));
  return [...ordered, ...extras];
}

/** Variant group keys owned by `entryId` in `catalog`. */
export function groupKeysForEntry(catalog: MotionCatalog, entryId: string): string[] {
  if (entryId === "idle") {
    return IDLE_CLOSENESS_GROUPS.map((g) => g.groupKey).filter((key) =>
      Object.hasOwn(catalog.groups, key),
    );
  }
  return Object.hasOwn(catalog.groups, entryId) ? [entryId] : [];
}

/** Localized place names where this character currently uses `clipId` (overrides or variant groups). */
export function usagePlacesForClip(
  clipId: string,
  builtIn: MotionRegistry,
  settings: MotionSettings,
  catalog: MotionCatalog,
): string[] {
  const places: string[] = [];
  for (const [entryId, overrideId] of Object.entries(settings.clipOverrides)) {
    if (overrideId === clipId && Object.hasOwn(builtIn, entryId)) {
      places.push(placeLabel(entryId));
    }
  }
  for (const [groupKey, ids] of Object.entries(settings.addedVariants)) {
    if (ids.includes(clipId) && Object.hasOwn(catalog.groups, groupKey)) {
      places.push(variantGroupLabel(groupKey));
    }
  }
  return places;
}

/** Counts how many places inside `groupId` differ from defaults for this character. */
export function countChangedInGroup(
  groupId: SituationGroupId,
  builtIn: MotionRegistry,
  clips: readonly UserMotionClip[],
  settings: MotionSettings,
  catalog: MotionCatalog,
): number {
  const clipIds = new Set(clips.map((c) => c.clipId));
  const agentBuiltIns = new Set(agentTriggerableMotionIds(builtIn));
  let count = 0;

  for (const entryId of entriesForSituation(builtIn, groupId)) {
    const groupKeys = groupKeysForEntry(catalog, entryId);
    if (groupKeys.length > 0) {
      for (const groupKey of groupKeys) {
        const hasAdded = ownList(settings.addedVariants, groupKey).some((id) => clipIds.has(id));
        const hasDisabled = ownList(settings.disabledVariants, groupKey).length > 0;
        const agentOff =
          groupKey === entryId &&
          agentBuiltIns.has(entryId) &&
          settings.agentDisabled.includes(entryId);
        if (hasAdded || hasDisabled || agentOff) count++;
      }
    } else {
      const override = Object.hasOwn(settings.clipOverrides, entryId)
        ? settings.clipOverrides[entryId]
        : undefined;
      const hasOverride = override !== undefined && clipIds.has(override);
      const agentOff = agentBuiltIns.has(entryId) && settings.agentDisabled.includes(entryId);
      if (hasOverride || agentOff) count++;
    }
  }

  if (groupId === "conversation") {
    for (const clip of clips) {
      if (Object.hasOwn(builtIn, clip.motionId)) continue;
      if (settings.agentDisabled.includes(clip.clipId)) count++;
    }
  }

  return count;
}
