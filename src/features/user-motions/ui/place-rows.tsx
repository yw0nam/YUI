/** Rows inside each situation group: one-clip places, variant groups, and custom motions in conversation. */

import { clsx } from "clsx";
import type { VariantGroupView } from "../../../settings/avatar/motions/motion-catalog";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { Button } from "../../../ui/controls/button/button";
import { Select } from "../../../ui/controls/select";
import { Switch } from "../../../ui/controls/switch";
import { Tip } from "../../../ui/controls/tooltip";
import { Glyph } from "../../../ui/glyph/glyph";
import {
  CHEVRON_PATHS,
  FILL_ICON_ATTRS,
  PLAY_PATHS,
  SMALL_CHEVRON_ATTRS,
} from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import { fileStem } from "./motion-places";

const DEFAULT_VALUE = "__default__";
const ADD_FILE_VALUE = "__add__";
const EMPTY_PICK = "";

export interface OneClipPlaceRowProps {
  entryId: string;
  label: string;
  overrideClip: UserMotionClip | undefined;
  overrideMissing: boolean;
  playUrl: string;
  clips: readonly UserMotionClip[];
  agentSelectable: boolean;
  agentEnabled: boolean;
  playDisabled: boolean;
  playTip: string;
  onPlay(id: string, clip: string): void;
  onSetOverride(entryId: string, clipId: string | null): void;
  onImportForPlace(entryId: string): void;
  onSetAgentEnabled(entryId: string, on: boolean): void;
}

export function OneClipPlaceRow({
  entryId,
  label,
  overrideClip,
  overrideMissing,
  playUrl,
  clips,
  agentSelectable,
  agentEnabled,
  playDisabled,
  playTip,
  onPlay,
  onSetOverride,
  onImportForPlace,
  onSetAgentEnabled,
}: OneClipPlaceRowProps) {
  const value = overrideClip ? overrideClip.clipId : DEFAULT_VALUE;
  const items = [
    { value: DEFAULT_VALUE, label: t("motions.default") },
    ...clips.map((clip) => ({ value: clip.clipId, label: clip.motionId })),
    { value: ADD_FILE_VALUE, label: t("motions.add") },
  ];

  return (
    <div className="yui-motions__place-row" data-motion-place={entryId}>
      <div className="yui-motions__place-main">
        <span className="yui-motions__place-title">{label}</span>
        <span
          className={clsx(
            "yui-motions__clip",
            overrideClip !== undefined && !overrideMissing && "is-custom",
            overrideMissing && "is-missing",
          )}
        >
          {overrideMissing
            ? t("motions.missing_plays_default")
            : overrideClip
              ? overrideClip.motionId
              : t("motions.default")}
        </span>
      </div>
      <div className="yui-motions__place-acts">
        <Tip text={playTip}>
          <Button
            variant="quiet"
            size="sm"
            iconOnly
            aria-label={t("motions.play_aria", { name: label })}
            disabled={playDisabled}
            onClick={() => onPlay(entryId, playUrl)}
          >
            <Glyph attrs={FILL_ICON_ATTRS} paths={PLAY_PATHS} />
          </Button>
        </Tip>
        <Select
          className="yui-motions__select"
          value={value}
          items={items}
          aria-label={t("motions.change_aria", { place: label })}
          valueLabel={() => t("motions.change")}
          onValueChange={(next) => {
            if (next === DEFAULT_VALUE) onSetOverride(entryId, null);
            else if (next === ADD_FILE_VALUE) onImportForPlace(entryId);
            else onSetOverride(entryId, next);
          }}
        />
        {agentSelectable && (
          <Switch
            checked={agentEnabled}
            label={t("motions.agent_switch_aria", { place: label })}
            onCheckedChange={(on) => onSetAgentEnabled(entryId, on)}
          />
        )}
      </div>
    </div>
  );
}

export interface VariantGroupBlockProps {
  groupKey: string;
  title: string;
  group: VariantGroupView;
  defaultVrmaPath: string;
  open: boolean;
  onToggle(): void;
  clips: readonly UserMotionClip[];
  clipById: ReadonlyMap<string, UserMotionClip>;
  missingClipIds: ReadonlySet<string>;
  agentSelectable: boolean;
  agentEnabled: boolean;
  playDisabled: boolean;
  playTip: string;
  onPlay(id: string, clip: string): void;
  onSetVariantOn(groupKey: string, ref: string, on: boolean): void;
  onAddVariant(groupKey: string, clipId: string): void;
  onRemoveVariant(groupKey: string, clipId: string): void;
  onSetAgentEnabled(entryId: string, on: boolean): void;
}

export function VariantGroupBlock({
  groupKey,
  title,
  group,
  defaultVrmaPath,
  open,
  onToggle,
  clips,
  clipById,
  missingClipIds,
  agentSelectable,
  agentEnabled,
  playDisabled,
  playTip,
  onPlay,
  onSetVariantOn,
  onAddVariant,
  onRemoveVariant,
  onSetAgentEnabled,
}: VariantGroupBlockProps) {
  const onCount = group.members.filter((m) => m.on).length;
  const totalCount = group.members.length;
  const allOff = totalCount > 0 && onCount === 0;
  const memberCustomIds = new Set(
    group.members.filter((m) => m.source === "custom").map((m) => m.ref),
  );
  const availableClips = clips.filter((clip) => !memberCustomIds.has(clip.clipId));
  const listId = `yui-motions-variants-${groupKey.replaceAll(".", "-")}`;

  return (
    <div className={clsx("yui-motions__vgroup", open && "is-open")} data-variant-group={groupKey}>
      <div className="yui-motions__vgroup-head">
        <button
          type="button"
          className="yui-motions__vgroup-toggle"
          aria-expanded={open}
          aria-controls={listId}
          onClick={onToggle}
        >
          <span className={clsx("yui-motions__chev", open && "is-open")}>
            <Glyph attrs={SMALL_CHEVRON_ATTRS} paths={CHEVRON_PATHS} />
          </span>
          <span className="yui-motions__vgroup-main">
            <span className="yui-motions__vgroup-name">{title}</span>
          </span>
          <span className="yui-motions__vgroup-count">
            {t("motions.group_on_count", { on: onCount, total: totalCount })}
          </span>
        </button>
        {agentSelectable && (
          <Switch
            checked={agentEnabled}
            label={t("motions.agent_switch_aria", { place: title })}
            onCheckedChange={(on) => onSetAgentEnabled(group.entryId, on)}
          />
        )}
      </div>
      {open && (
        // biome-ignore lint/a11y/useSemanticElements: the row group the panel's shared row CSS styles
        <div className="yui-motions__vgroup-rows" id={listId} role="group" aria-label={title}>
          {group.members.map((member) => {
            const label =
              member.source === "custom"
                ? (clipById.get(member.ref)?.motionId ?? member.ref)
                : fileStem(member.ref);
            const memberMissing = member.source === "custom" && missingClipIds.has(member.ref);
            return (
              <div
                key={`${member.source}:${member.ref}`}
                className="yui-motions__member"
                data-member-ref={member.ref}
              >
                <div className="yui-motions__member-main">
                  <span className="yui-motions__member-name">{label}</span>
                  {memberMissing && (
                    <span className="yui-motions__sub yui-motions__sub--danger">
                      {t("motions.file_missing")}
                    </span>
                  )}
                </div>
                <div className="yui-motions__member-acts">
                  <Tip text={memberMissing ? t("motions.file_missing") : playTip}>
                    <Button
                      variant="quiet"
                      size="sm"
                      iconOnly
                      aria-label={t("motions.play_aria", { name: label })}
                      disabled={playDisabled || memberMissing}
                      onClick={() => onPlay(group.entryId, member.url)}
                    >
                      <Glyph attrs={FILL_ICON_ATTRS} paths={PLAY_PATHS} />
                    </Button>
                  </Tip>
                  {member.source === "custom" && (
                    <Button
                      variant="quiet"
                      size="sm"
                      aria-label={t("motions.remove_from_group_aria", {
                        clip: label,
                        group: title,
                      })}
                      onClick={() => onRemoveVariant(groupKey, member.ref)}
                    >
                      {t("motions.remove_from_group")}
                    </Button>
                  )}
                  <Switch
                    checked={member.on}
                    label={t("motions.variant_switch_aria", { clip: label })}
                    onCheckedChange={(on) => onSetVariantOn(groupKey, member.ref, on)}
                  />
                </div>
              </div>
            );
          })}
          {allOff && (
            <p className="yui-motions__all-off">
              {t("motions.all_off_note", { clip: fileStem(defaultVrmaPath) })}
            </p>
          )}
          {availableClips.length > 0 && (
            <div className="yui-motions__vgroup-add">
              <Select
                className="yui-motions__add-select"
                value={EMPTY_PICK}
                items={availableClips.map((clip) => ({
                  value: clip.clipId,
                  label: clip.motionId,
                }))}
                aria-label={t("motions.add_custom_aria", { group: title })}
                valueLabel={() => t("motions.add_custom")}
                onValueChange={(clipId) => {
                  if (clipId) onAddVariant(groupKey, clipId);
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface CustomConversationRowProps {
  clip: UserMotionClip;
  clipUrl: string;
  missing: boolean;
  agentEnabled: boolean;
  playDisabled: boolean;
  playTip: string;
  onPlay(id: string, clip: string): void;
  onSetAgentEnabled(clipId: string, on: boolean): void;
}

export function CustomConversationRow({
  clip,
  clipUrl,
  missing,
  agentEnabled,
  playDisabled,
  playTip,
  onPlay,
  onSetAgentEnabled,
}: CustomConversationRowProps) {
  return (
    <div className="yui-motions__place-row" data-custom-agent={clip.clipId}>
      <div className="yui-motions__place-main">
        <span className="yui-motions__place-title">{clip.motionId}</span>
        <span className={clsx("yui-motions__sub", missing && "yui-motions__sub--danger")}>
          {missing ? t("motions.file_missing") : t("motions.custom_agent_sub")}
        </span>
      </div>
      <div className="yui-motions__place-acts">
        <Tip text={missing ? t("motions.file_missing") : playTip}>
          <Button
            variant="quiet"
            size="sm"
            iconOnly
            aria-label={t("motions.play_aria", { name: clip.motionId })}
            disabled={playDisabled || missing}
            onClick={() => onPlay(clip.motionId, clipUrl)}
          >
            <Glyph attrs={FILL_ICON_ATTRS} paths={PLAY_PATHS} />
          </Button>
        </Tip>
        <Switch
          checked={agentEnabled}
          label={t("motions.agent_switch_aria", { place: clip.motionId })}
          onCheckedChange={(on) => onSetAgentEnabled(clip.clipId, on)}
        />
      </div>
    </div>
  );
}
