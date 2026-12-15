/** Settings › Body › Motions view: custom motions list and per-character places by situation. */

import { clsx } from "clsx";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { resolveUserFileSrc } from "../../../config/asset-url";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import {
  agentTriggerableMotionIds,
  projectMotionCatalog,
  type ResolvedClip,
} from "../../../settings/avatar/motions/motion-catalog";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { isPresetOpen } from "../../../settings/preset/pet-windows";
import { useArmedRemove } from "../../../ui/controls/armed-remove/use-armed-remove";
import { Glyph } from "../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CHEVRON_PATHS,
  CROSS_PATHS,
  PLUS_PATHS,
  SMALL_CHEVRON_ATTRS,
  WARN_PATHS,
} from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import { useNotify } from "../../../ui/use-snapshot/use-notify";
import { CustomMotionRow } from "./custom-motion-row";
import {
  countChangedInGroup,
  entriesForSituation,
  groupKeysForEntry,
  placeLabel,
  SITUATION_GROUPS,
  type SituationGroupId,
  usagePlacesForClip,
  variantGroupLabel,
} from "./motion-places";
import type { MotionsSectionDeps } from "./motions-section";
import { CustomConversationRow, OneClipPlaceRow, VariantGroupBlock } from "./place-rows";
import "./motions-section.css";

function formatRefusedReason(result: VrmaImportResult): string {
  const key =
    result.error === "too_large"
      ? "motions.import_too_large"
      : result.error === "import_failed"
        ? "motions.import_failed"
        : "motions.import_not_vrma";
  return t(key, { file: result.fileName });
}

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

  const [resolvedUrls, setResolvedUrls] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<SituationGroupId>>(() => new Set());
  const [openVariants, setOpenVariants] = useState<ReadonlySet<string>>(() => new Set());
  const armed = useArmedRemove({
    buttonSelector: ".yui-motions__remove",
    validIds: library.clips.map((c) => c.clipId),
  });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Resolve app-data paths to asset:// URLs in Tauri; browser/unit tests pass paths straight through.
  useEffect(() => {
    let active = true;
    const files = library.clips.map((c) => c.file);
    if (files.length === 0) return;
    void Promise.all(files.map(async (file) => [file, await resolveUserFileSrc(file)] as const))
      .then((pairs) => {
        if (!active) return;
        setResolvedUrls((prev) => {
          let changed = false;
          const next = new Map(prev);
          for (const [file, url] of pairs) {
            if (next.get(file) !== url) {
              next.set(file, url);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [library.clips]);

  const builtIn = getBuiltInMotions();
  const builtInIds = Object.keys(builtIn);
  const agentBuiltIns = new Set(agentTriggerableMotionIds(builtIn));
  const resolvedClips: ResolvedClip[] = library.clips.map((clip) => ({
    ...clip,
    url: resolvedUrls.get(clip.file) ?? clip.file,
  }));
  const clipById = new Map<string, UserMotionClip>();
  const urlByClipId = new Map<string, string>();
  for (const clip of resolvedClips) {
    clipById.set(clip.clipId, clip);
    urlByClipId.set(clip.clipId, clip.url);
  }
  const catalog = projectMotionCatalog(builtIn, resolvedClips, settings);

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

  const runImport = async (assignToEntryId?: string): Promise<void> => {
    if (importing) return;
    armed.disarm();
    setImporting(true);
    try {
      const results = await importVrmaFiles();
      if (!mountedRef.current) return;
      const accepted: Array<{ clipId: string; file: string; fileName: string }> = [];
      const refused: string[] = [];
      for (const result of results) {
        if (result.clipId && result.destPath && !result.error) {
          accepted.push({
            clipId: result.clipId,
            file: result.destPath,
            fileName: result.fileName,
          });
        } else {
          refused.push(formatRefusedReason(result));
        }
      }
      if (accepted.length > 0) {
        userMotions.add(accepted, builtInIds);
        if (assignToEntryId) {
          motionSettings.setOverride(assignToEntryId, accepted[0]!.clipId);
        }
      }
      setImportErrors(refused);
    } catch {
      if (mountedRef.current) setImportErrors([t("motions.import_error")]);
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  const handleDelete = async (clipId: string): Promise<void> => {
    if (removingId !== null) return;
    if (armed.armedId !== clipId) {
      armed.arm(clipId);
      return;
    }
    armed.disarm();
    setRemovingId(clipId);
    try {
      await removeUserVrma(clipId);
      if (!mountedRef.current) return;
      userMotions.remove(clipId);
    } catch {
      if (mountedRef.current) setImportErrors([t("motions.delete_error")]);
    } finally {
      if (mountedRef.current) setRemovingId(null);
    }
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
        {library.clips.length === 0 && !importing ? (
          <p className="yui-motions__empty">{t("motions.empty")}</p>
        ) : (
          <ul className="yui-motions__list" aria-label={t("motions.custom_title")}>
            {library.clips.map((clip) => (
              <CustomMotionRow
                key={clip.clipId}
                clip={clip}
                clipUrl={urlByClipId.get(clip.clipId) ?? clip.file}
                renaming={renamingId === clip.clipId}
                armed={armed.armedId === clip.clipId}
                armKey={armed.armKey(clip.clipId)}
                removing={removingId === clip.clipId}
                usedPlaces={usagePlacesForClip(clip.clipId, builtIn, settings, catalog)}
                playDisabled={playDisabled}
                playTip={playTip}
                onPlay={playClip}
                onStartRename={() => {
                  armed.disarm();
                  setRenamingId(clip.clipId);
                }}
                onCommitRename={(nextName) => {
                  const res = userMotions.rename(clip.clipId, nextName, builtInIds);
                  if (res === "ok") setRenamingId(null);
                  return res;
                }}
                onCancelRename={() => setRenamingId(null)}
                onDelete={() => void handleDelete(clip.clipId)}
              />
            ))}
            {importing && (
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
            disabled={importing}
            onClick={() => void runImport()}
          >
            <Glyph attrs={BOLD_ICON_ATTRS} paths={PLUS_PATHS} />
            <span>{t("motions.add")}</span>
          </button>
          {importErrors.length > 0 && (
            <div className="yui-motions__import-error" role="alert">
              <span className="yui-motions__import-error-icon">
                <Glyph attrs={BOLD_ICON_ATTRS} paths={WARN_PATHS} />
              </span>
              <span className="yui-motions__import-error-text">{importErrors.join("; ")}</span>
              <button
                type="button"
                className="yui-motions__err-dismiss"
                aria-label={t("motions.dismiss_error")}
                onClick={() => setImportErrors([])}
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

          const open = openGroups.has(group.id);
          const changed = countChangedInGroup(group.id, builtIn, library.clips, settings, catalog);
          const rowsId = `yui-motions-group-${group.id}`;
          const groupTitle = t(group.labelKey);

          return (
            <div
              key={group.id}
              className={clsx("yui-motions__group", open && "is-open")}
              data-motion-group={group.id}
            >
              <div className="yui-motions__group-head">
                <button
                  type="button"
                  className="yui-motions__group-toggle"
                  aria-expanded={open}
                  aria-controls={rowsId}
                  onClick={() => toggleGroup(group.id)}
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
                <div
                  className="yui-motions__group-rows"
                  id={rowsId}
                  role="group"
                  aria-label={groupTitle}
                >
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
                            onToggle={() => toggleVariant(groupKey)}
                            clips={library.clips}
                            clipById={clipById}
                            agentSelectable={isAgent}
                            agentEnabled={!settings.agentDisabled.includes(entryId)}
                            playDisabled={playDisabled}
                            playTip={playTip}
                            onPlay={playClip}
                            onSetVariantOn={motionSettings.setVariantOn}
                            onAddVariant={motionSettings.addVariant}
                            onRemoveVariant={motionSettings.removeVariant}
                            onSetAgentEnabled={motionSettings.setAgentEnabled}
                          />
                        );
                      });
                    }

                    const overrideId = Object.hasOwn(settings.clipOverrides, entryId)
                      ? settings.clipOverrides[entryId]
                      : undefined;
                    const overrideClip = overrideId ? clipById.get(overrideId) : undefined;
                    const playUrl = catalog.registry[entryId]?.vrma_path ?? builtInEntry.vrma_path;

                    return (
                      <OneClipPlaceRow
                        key={entryId}
                        entryId={entryId}
                        label={placeLabel(entryId)}
                        overrideClip={overrideClip}
                        playUrl={playUrl}
                        clips={library.clips}
                        agentSelectable={agentBuiltIns.has(entryId)}
                        agentEnabled={!settings.agentDisabled.includes(entryId)}
                        playDisabled={playDisabled}
                        playTip={playTip}
                        onPlay={playClip}
                        onSetOverride={motionSettings.setOverride}
                        onImportForPlace={(targetId) => void runImport(targetId)}
                        onSetAgentEnabled={motionSettings.setAgentEnabled}
                      />
                    );
                  })}
                  {customConversationClips.map((clip) => (
                    <CustomConversationRow
                      key={clip.clipId}
                      clip={clip}
                      clipUrl={urlByClipId.get(clip.clipId) ?? clip.file}
                      agentEnabled={!settings.agentDisabled.includes(clip.clipId)}
                      playDisabled={playDisabled}
                      playTip={playTip}
                      onPlay={playClip}
                      onSetAgentEnabled={motionSettings.setAgentEnabled}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
