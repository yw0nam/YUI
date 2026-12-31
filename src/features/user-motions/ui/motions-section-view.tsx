/** The motion rows of the Character tab: her places by situation, then the motion files every character shares. */

import { useState, useSyncExternalStore } from "react";
import { resolveUserFileSrcSync } from "../../../config/asset-url";
import {
  agentTriggerableMotionIds,
  projectMotionCatalog,
  type ResolvedClip,
} from "../../../settings/avatar/motions/motion-catalog";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { Button } from "../../../ui/controls/button/button";
import { DisclosureRow } from "../../../ui/controls/disclosure-row/disclosure-row";
import { Glyph } from "../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS, PLUS_PATHS } from "../../../ui/glyph/glyph-markup";
import { Icon } from "../../../ui/glyph/icon/icon";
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
import { useMissingClips } from "./use-missing-clips";
import "./motions-section.css";

export function MotionsSection({
  getBuiltInMotions,
  userMotions,
  motionSettings,
  importVrmaFiles,
  removeUserVrma,
  onPreview,
  previewGate,
  characterName,
  fetchClip,
}: MotionsSectionDeps) {
  const library = useSyncExternalStore(userMotions.subscribe, userMotions.current);
  const settings = useSyncExternalStore(motionSettings.subscribe, motionSettings.current);
  useNotify(previewGate.subscribe);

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
  const missingClipIds = useMissingClips(resolvedClips, fetchClip);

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

  const isAway = previewGate.isAway();
  const windowOpen = previewGate.isWindowOpen();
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

  const changedIn = (id: SituationGroupId): number =>
    countChangedInGroup(id, builtIn, library.clips, settings, catalog);

  const footerErrors = [...importFlow.errors, ...(deletion.error !== null ? [deletion.error] : [])];

  const notice =
    disabledNotice !== null ? (
      <p className="yui-motions__notice" role="status">
        {disabledNotice}
      </p>
    ) : null;
  const changedTotal = SITUATION_GROUPS.reduce((sum, { id }) => sum + changedIn(id), 0);

  return (
    <div className="yui-motions">
      <div className="yui-group">
        <DisclosureRow
          label={t("motions.places_title")}
          value={
            changedTotal > 0
              ? t("motions.changed_count", { n: changedTotal })
              : t("motions.all_default")
          }
        >
          {notice}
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
                changed={changedIn(group.id)}
                builtIn={builtIn}
                agentBuiltIns={agentBuiltIns}
                catalog={catalog}
                settings={settings}
                clips={library.clips}
                clipById={clipById}
                urlByClipId={urlByClipId}
                missingClipIds={missingClipIds}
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
        </DisclosureRow>
      </div>

      <p className="yui-motions__scope">{t("scope.every")}</p>
      <div className="yui-group">
        <DisclosureRow
          label={t("motions.custom_title")}
          value={
            library.clips.length > 0
              ? t("motions.files_count", { n: library.clips.length })
              : t("motions.files_none")
          }
        >
          {notice}
          {library.clips.length > 0 || importFlow.importing ? (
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
                  missing={missingClipIds.has(clip.clipId)}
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
          ) : null}
          <div className="yui-motions__foot">
            <Button
              variant="soft"
              size="sm"
              className="yui-motions__add"
              disabled={importFlow.importing}
              onClick={() => void importFlow.runImport()}
            >
              <Glyph attrs={BOLD_ICON_ATTRS} paths={PLUS_PATHS} />
              <span>{t("motions.add")}</span>
            </Button>
          </div>
        </DisclosureRow>
      </div>
      {footerErrors.length > 0 && (
        <div className="yui-motions__import-error" role="alert">
          <span className="yui-motions__import-error-icon">
            <Icon name="warn" size={18} />
          </span>
          <span className="yui-motions__import-error-text">{footerErrors.join("; ")}</span>
          <Button
            variant="quiet"
            iconOnly
            aria-label={t("motions.dismiss_error")}
            onClick={() => {
              importFlow.clearErrors();
              deletion.clearError();
            }}
          >
            <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
          </Button>
        </div>
      )}
    </div>
  );
}
