/** Settings › Body › Motions view: composes custom motions list and per-character situation groups. */

import { useState, useSyncExternalStore } from "react";
import { resolveUserFileSrcSync } from "../../../config/asset-url";
import {
  agentTriggerableMotionIds,
  projectMotionCatalog,
  type ResolvedClip,
} from "../../../settings/avatar/motions/motion-catalog";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { isPresetOpen } from "../../../settings/preset/pet-windows";
import { Glyph } from "../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CROSS_PATHS,
  PLUS_PATHS,
  WARN_PATHS,
} from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import { useNotify } from "../../../ui/use-snapshot/use-notify";
import { CustomMotionRow } from "./custom-motion-row";
import {
  countChangedInGroup,
  entriesForSituation,
  SITUATION_GROUPS,
  type SituationGroupId,
  usagePlacesForClip,
} from "./motion-places";
import type { MotionsSectionDeps } from "./motions-section";
import { SituationGroup } from "./situation-group";
import { useCustomMotionDelete } from "./use-custom-motion-delete";
import { useCustomMotionImport } from "./use-custom-motion-import";
import "./motions-section.css";

export function MotionsSection({
  getBuiltInMotions,
  userMotions,
  motionSettings,
  importVrmaFiles,
  removeUserVrma,
  onPreview,
  stepAside,
  presetRegistry,
  petWindows,
  editedPresetId,
  characterName,
}: MotionsSectionDeps) {
  const library = useSyncExternalStore(userMotions.subscribe, userMotions.current);
  const settings = useSyncExternalStore(motionSettings.subscribe, motionSettings.current);
  useNotify(stepAside.subscribe);
  useNotify(presetRegistry.subscribe);
  useNotify(petWindows.subscribe);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<SituationGroupId>>(() => new Set());
  const [openVariants, setOpenVariants] = useState<ReadonlySet<string>>(() => new Set());

  const builtIn = getBuiltInMotions();
  const builtInIds = Object.keys(builtIn);
  const agentBuiltIns = new Set(agentTriggerableMotionIds(builtIn));
  const resolvedClips: ResolvedClip[] = library.clips.map((clip) => ({
    ...clip,
    url: resolveUserFileSrcSync(clip.file) || clip.file,
  }));
  const clipById = new Map<string, UserMotionClip>();
  const urlByClipId = new Map<string, string>();
  for (const clip of resolvedClips) {
    clipById.set(clip.clipId, clip);
    urlByClipId.set(clip.clipId, clip.url);
  }
  const catalog = projectMotionCatalog(builtIn, resolvedClips, settings);

  const deletion = useCustomMotionDelete({
    validIds: library.clips.map((c) => c.clipId),
    removeUserVrma,
    userMotions,
  });
  const importFlow = useCustomMotionImport({
    importVrmaFiles,
    userMotions,
    motionSettings,
    builtInIds,
    onBeforeImport: () => {
      deletion.disarm();
      deletion.clearError();
    },
  });

  const awayState = stepAside.get();
  const isAway = awayState.manual || awayState.presentation;
  const presets = presetRegistry.get();
  const windowOpen =
    editedPresetId === presets.active || isPresetOpen(petWindows.get(), editedPresetId);
  const playDisabled = isAway || !windowOpen;
  const name = characterName();
  const disabledNotice = isAway
    ? t("motions.away_notice", { name })
    : !windowOpen
      ? t("motions.closed_notice", { name })
      : null;
  const playTip = disabledNotice ?? t("motions.play");

  const playClip = (id: string, clip: string): void => {
    if (playDisabled || !clip) return;
    onPreview({ id, clip });
  };

  const toggleGroup = (id: SituationGroupId): void => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const toggleVariant = (groupKey: string): void => {
    setOpenVariants((prev) => {
      const next = new Set(prev);
      if (!next.delete(groupKey)) next.add(groupKey);
      return next;
    });
  };

  const footerErrors = [...importFlow.errors, ...(deletion.error !== null ? [deletion.error] : [])];

  return (
    <div className="yui-sec yui-motions">
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{t("motions.section")}</h2>
      </div>
      <p className="yui-sec__note">{t("motions.note", { name })}</p>
      {disabledNotice !== null && (
        <p className="yui-motions__notice" role="status">
          {disabledNotice}
        </p>
      )}

      <p className="yui-motions__subhead">
        <span>{t("motions.custom_title")}</span>
        <span className="yui-motions__subhead-note">{t("motions.shared_note")}</span>
      </p>
      <div className="yui-group">
        {library.clips.length === 0 && !importFlow.importing ? (
          <p className="yui-motions__empty">{t("motions.empty")}</p>
        ) : (
          <ul className="yui-motions__list" aria-label={t("motions.custom_title")}>
            {library.clips.map((clip) => (
              <CustomMotionRow
                key={clip.clipId}
                clip={clip}
                clipUrl={urlByClipId.get(clip.clipId) ?? clip.file}
                renaming={renamingId === clip.clipId}
                armed={deletion.armedId === clip.clipId}
                armKey={deletion.armKey(clip.clipId)}
                removing={deletion.removingId === clip.clipId}
                usedPlaces={usagePlacesForClip(clip.clipId, builtIn, settings, catalog)}
                playDisabled={playDisabled}
                playTip={playTip}
                onPlay={playClip}
                onStartRename={() => {
                  deletion.disarm();
                  setRenamingId(clip.clipId);
                }}
                onCommitRename={(nextName) => {
                  const res = userMotions.rename(clip.clipId, nextName, builtInIds);
                  if (res === "ok") setRenamingId(null);
                  return res;
                }}
                onCancelRename={() => setRenamingId(null)}
                onDelete={() => void deletion.handleDelete(clip.clipId)}
              />
            ))}
            {importFlow.importing && (
              <li className="yui-motions__loading" role="status">
                <span className="yui-motions__spin" aria-hidden="true" />
                <span>{t("motions.adding")}</span>
              </li>
            )}
          </ul>
        )}
        <div className="yui-motions__foot">
          <button
            type="button"
            className="yui-motions__add"
            disabled={importFlow.importing}
            onClick={() => void importFlow.runImport()}
          >
            <Glyph attrs={BOLD_ICON_ATTRS} paths={PLUS_PATHS} />
            <span>{t("motions.add")}</span>
          </button>
          {footerErrors.length > 0 && (
            <div className="yui-motions__import-error" role="alert">
              <span className="yui-motions__import-error-icon">
                <Glyph attrs={BOLD_ICON_ATTRS} paths={WARN_PATHS} />
              </span>
              <span className="yui-motions__import-error-text">{footerErrors.join("; ")}</span>
              <button
                type="button"
                className="yui-motions__err-dismiss"
                aria-label={t("motions.dismiss_error")}
                onClick={() => {
                  importFlow.clearErrors();
                  deletion.clearError();
                }}
              >
                <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="yui-motions__subhead">
        <span>{t("motions.places_title")}</span>
        <span className="yui-motions__subhead-note">{t("motions.this_char_note", { name })}</span>
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: the row group the panel's shared row CSS styles */}
      <div
        className="yui-group yui-motions__groups"
        role="group"
        aria-label={t("motions.places_title")}
      >
        {SITUATION_GROUPS.map((group) => {
          const entries = entriesForSituation(builtIn, group.id);
          const customConversationClips =
            group.id === "conversation"
              ? library.clips.filter((c) => !Object.hasOwn(builtIn, c.motionId))
              : [];
          if (entries.length === 0 && customConversationClips.length === 0) return null;

          return (
            <SituationGroup
              key={group.id}
              group={group}
              entries={entries}
              customConversationClips={customConversationClips}
              open={openGroups.has(group.id)}
              onToggle={() => toggleGroup(group.id)}
              openVariants={openVariants}
              onToggleVariant={toggleVariant}
              changed={countChangedInGroup(group.id, builtIn, library.clips, settings, catalog)}
              builtIn={builtIn}
              agentBuiltIns={agentBuiltIns}
              catalog={catalog}
              settings={settings}
              clips={library.clips}
              clipById={clipById}
              urlByClipId={urlByClipId}
              playDisabled={playDisabled}
              playTip={playTip}
              onPlay={playClip}
              onSetOverride={motionSettings.setOverride}
              onImportForPlace={(targetId) => void importFlow.runImport(targetId)}
              onSetVariantOn={motionSettings.setVariantOn}
              onAddVariant={motionSettings.addVariant}
              onRemoveVariant={motionSettings.removeVariant}
              onSetAgentEnabled={motionSettings.setAgentEnabled}
            />
          );
        })}
      </div>
    </div>
  );
}
