/** One situation accordion group in Settings › Body › Motions: places, variant groups, and custom conversation clips. */

import { clsx } from "clsx";
import type { MotionRegistry } from "../../../contract/types";
import type { MotionCatalog } from "../../../settings/avatar/motions/motion-catalog";
import type { MotionSettings } from "../../../settings/avatar/motions/motion-settings";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { Glyph } from "../../../ui/glyph/glyph";
import { CHEVRON_PATHS, SMALL_CHEVRON_ATTRS } from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import {
  groupKeysForEntry,
  placeLabel,
  type SituationGroupId,
  variantGroupLabel,
} from "./motion-places";
import { CustomConversationRow, OneClipPlaceRow, VariantGroupBlock } from "./place-rows";

export interface SituationGroupProps {
  group: { id: SituationGroupId; labelKey: string };
  entries: readonly string[];
  customConversationClips: readonly UserMotionClip[];
  open: boolean;
  onToggle(): void;
  openVariants: ReadonlySet<string>;
  onToggleVariant(groupKey: string): void;
  changed: number;
  builtIn: MotionRegistry;
  agentBuiltIns: ReadonlySet<string>;
  catalog: MotionCatalog;
  settings: MotionSettings;
  clips: readonly UserMotionClip[];
  clipById: ReadonlyMap<string, UserMotionClip>;
  urlByClipId: ReadonlyMap<string, string>;
  missingClipIds: ReadonlySet<string>;
  playDisabled: boolean;
  playTip: string;
  onPlay(id: string, clip: string): void;
  onSetOverride(entryId: string, clipId: string | null): void;
  onImportForPlace(entryId: string): void;
  onSetVariantOn(groupKey: string, ref: string, on: boolean): void;
  onAddVariant(groupKey: string, clipId: string): void;
  onRemoveVariant(groupKey: string, clipId: string): void;
  onSetAgentEnabled(entryId: string, on: boolean): void;
}

export function SituationGroup({
  group,
  entries,
  customConversationClips,
  open,
  onToggle,
  openVariants,
  onToggleVariant,
  changed,
  builtIn,
  agentBuiltIns,
  catalog,
  settings,
  clips,
  clipById,
  urlByClipId,
  missingClipIds,
  playDisabled,
  playTip,
  onPlay,
  onSetOverride,
  onImportForPlace,
  onSetVariantOn,
  onAddVariant,
  onRemoveVariant,
  onSetAgentEnabled,
}: SituationGroupProps) {
  const rowsId = `yui-motions-group-${group.id}`;
  const groupTitle = t(group.labelKey);

  return (
    <div className={clsx("yui-motions__group", open && "is-open")} data-motion-group={group.id}>
      <div className="yui-motions__group-head">
        <button
          type="button"
          className="yui-motions__group-toggle"
          aria-expanded={open}
          aria-controls={rowsId}
          onClick={onToggle}
        >
          <span className={clsx("yui-motions__chev", open && "is-open")}>
            <Glyph attrs={SMALL_CHEVRON_ATTRS} paths={CHEVRON_PATHS} />
          </span>
          <span className="yui-motions__group-name">{groupTitle}</span>
          {changed > 0 && (
            <span className="yui-motions__group-count">
              {t("motions.changed_count", { n: changed })}
            </span>
          )}
        </button>
      </div>
      {open && (
        // biome-ignore lint/a11y/useSemanticElements: the row group the panel's shared row CSS styles
        <div className="yui-motions__group-rows" id={rowsId} role="group" aria-label={groupTitle}>
          {group.id === "conversation" && (
            <p className="yui-motions__group-note">{t("motions.agent_sub")}</p>
          )}
          {entries.map((entryId) => {
            const builtInEntry = builtIn[entryId]!;
            const groupKeys = groupKeysForEntry(catalog, entryId);
            if (groupKeys.length > 0) {
              return groupKeys.map((groupKey) => {
                const view = catalog.groups[groupKey]!;
                const isAgent = groupKey === entryId && agentBuiltIns.has(entryId);
                return (
                  <VariantGroupBlock
                    key={groupKey}
                    groupKey={groupKey}
                    title={variantGroupLabel(groupKey)}
                    group={view}
                    defaultVrmaPath={builtInEntry.vrma_path}
                    open={openVariants.has(groupKey)}
                    onToggle={() => onToggleVariant(groupKey)}
                    clips={clips}
                    clipById={clipById}
                    missingClipIds={missingClipIds}
                    agentSelectable={isAgent}
                    agentEnabled={!settings.agentDisabled.includes(entryId)}
                    playDisabled={playDisabled}
                    playTip={playTip}
                    onPlay={onPlay}
                    onSetVariantOn={onSetVariantOn}
                    onAddVariant={onAddVariant}
                    onRemoveVariant={onRemoveVariant}
                    onSetAgentEnabled={onSetAgentEnabled}
                  />
                );
              });
            }

            const overrideId = Object.hasOwn(settings.clipOverrides, entryId)
              ? settings.clipOverrides[entryId]
              : undefined;
            const overrideClip = overrideId ? clipById.get(overrideId) : undefined;
            const overrideMissing = overrideClip ? missingClipIds.has(overrideClip.clipId) : false;
            const playUrl = overrideMissing
              ? builtInEntry.vrma_path
              : (catalog.registry[entryId]?.vrma_path ?? builtInEntry.vrma_path);

            return (
              <OneClipPlaceRow
                key={entryId}
                entryId={entryId}
                label={placeLabel(entryId)}
                overrideClip={overrideClip}
                overrideMissing={overrideMissing}
                playUrl={playUrl}
                clips={clips}
                agentSelectable={agentBuiltIns.has(entryId)}
                agentEnabled={!settings.agentDisabled.includes(entryId)}
                playDisabled={playDisabled}
                playTip={playTip}
                onPlay={onPlay}
                onSetOverride={onSetOverride}
                onImportForPlace={onImportForPlace}
                onSetAgentEnabled={onSetAgentEnabled}
              />
            );
          })}
          {customConversationClips.map((clip) => (
            <CustomConversationRow
              key={clip.clipId}
              clip={clip}
              clipUrl={urlByClipId.get(clip.clipId) ?? clip.file}
              missing={missingClipIds.has(clip.clipId)}
              agentEnabled={!settings.agentDisabled.includes(clip.clipId)}
              playDisabled={playDisabled}
              playTip={playTip}
              onPlay={onPlay}
              onSetAgentEnabled={onSetAgentEnabled}
            />
          ))}
        </div>
      )}
    </div>
  );
}
