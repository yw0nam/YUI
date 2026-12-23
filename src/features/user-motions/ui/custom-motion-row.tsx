/** One custom motion row: display with Play/Rename/two-step Delete, or inline RenameInput with hint and error. */

import { clsx } from "clsx";
import { type MouseEvent, useLayoutEffect, useRef, useState } from "react";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { Button } from "../../../ui/controls/button/button";
import { RenameInput } from "../../../ui/controls/rename-input/rename-input";
import { Tip } from "../../../ui/controls/tooltip";
import { Glyph } from "../../../ui/glyph/glyph";
import {
  FILL_ICON_ATTRS,
  ICON_ATTRS,
  PLAY_PATHS,
  REMOVE_PATHS,
  RENAME_PATHS,
} from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";

export interface CustomMotionRowProps {
  clip: UserMotionClip;
  clipUrl: string;
  renaming: boolean;
  armed: boolean;
  armKey: number;
  removing: boolean;
  missing: boolean;
  /** Places where this character uses this clip; shown while delete is armed. */
  usedPlaces: readonly string[];
  playDisabled: boolean;
  playTip: string;
  onPlay(motionId: string, url: string): void;
  onStartRename(): void;
  onCommitRename(nextName: string): "ok" | "invalid" | "taken";
  onCancelRename(): void;
  onDelete(): void;
}

function formatUsedSub(places: readonly string[]): string | null {
  if (places.length === 0) return null;
  if (places.length === 1) return t("motions.delete_used_one", { place: places[0]! });
  return t("motions.delete_used_many", { place: places[0]!, more: places.length - 1 });
}

export function CustomMotionRow({
  clip,
  clipUrl,
  renaming,
  armed,
  armKey,
  removing,
  missing,
  usedPlaces,
  playDisabled,
  playTip,
  onPlay,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDelete,
}: CustomMotionRowProps) {
  const [renameError, setRenameError] = useState<string | null>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const armFocus = useRef(false);
  // Arming remounts the delete button, so a focused button hands focus to the new text confirm.
  useLayoutEffect(() => {
    if (!armed || !armFocus.current) return;
    armFocus.current = false;
    removeRef.current?.focus();
  }, [armed]);

  if (renaming) {
    return (
      <li
        className={clsx(
          "yui-motions__row",
          "yui-motions__row--renaming",
          renameError !== null && "is-invalid",
        )}
      >
        <RenameInput
          label={clip.motionId}
          classPrefix="yui-motions"
          namespace="motions"
          showTick={false}
          hint={t("motions.rename_hint")}
          error={renameError}
          cancelUnchangedOnBlur
          onDraftChange={() => {
            if (renameError !== null) setRenameError(null);
          }}
          onCommit={(nextName) => {
            const outcome = onCommitRename(nextName);
            if (outcome === "ok") {
              setRenameError(null);
              return true;
            }
            setRenameError(
              outcome === "taken"
                ? t("motions.rename_taken", { name: nextName.trim() })
                : t("motions.rename_invalid"),
            );
            return false;
          }}
          onCancel={() => {
            setRenameError(null);
            onCancelRename();
          }}
        />
      </li>
    );
  }

  const usedSub = armed ? formatUsedSub(usedPlaces) : null;
  const subLine = usedSub ?? (missing ? t("motions.file_missing") : null);
  const rowPlayDisabled = playDisabled || missing;
  const rowPlayTip = missing ? t("motions.file_missing") : playTip;

  const handleRemove = (event: MouseEvent<HTMLButtonElement>): void => {
    armFocus.current = !armed && document.activeElement === event.currentTarget;
    onDelete();
  };

  return (
    <li
      className={clsx("yui-motions__row", armed && "is-remove-armed", missing && "is-missing")}
      data-clip-id={clip.clipId}
    >
      <div className="yui-motions__main">
        <span className="yui-motions__name">{clip.motionId}</span>
        {subLine !== null && (
          <span className="yui-motions__sub yui-motions__sub--danger">{subLine}</span>
        )}
      </div>
      <div className="yui-motions__acts">
        <Tip text={rowPlayTip}>
          <Button
            variant="quiet"
            iconOnly
            aria-label={t("motions.play_aria", { name: clip.motionId })}
            disabled={rowPlayDisabled}
            onClick={() => onPlay(clip.motionId, clipUrl)}
          >
            <Glyph attrs={FILL_ICON_ATTRS} paths={PLAY_PATHS} />
          </Button>
        </Tip>
        <Tip text={t("motions.rename")}>
          <Button
            variant="quiet"
            iconOnly
            className="yui-motions__rename"
            aria-label={t("motions.rename_aria_row", { name: clip.motionId })}
            onClick={() => {
              setRenameError(null);
              onStartRename();
            }}
          >
            <Glyph attrs={ICON_ATTRS} paths={RENAME_PATHS} />
          </Button>
        </Tip>
        <Tip key={armKey} text={armed ? t("motions.delete_confirm") : t("motions.delete")}>
          {armed ? (
            <Button
              ref={removeRef}
              variant="danger"
              size="sm"
              className="yui-motions__remove is-armed"
              aria-label={t("motions.delete_confirm_aria", { name: clip.motionId })}
              disabled={removing}
              onClick={handleRemove}
            >
              <Glyph attrs={ICON_ATTRS} paths={REMOVE_PATHS} />
              <span className="yui-motions__remove-confirm">{t("motions.delete_confirm")}</span>
            </Button>
          ) : (
            <Button
              ref={removeRef}
              variant="quiet"
              iconOnly
              className="yui-motions__remove"
              aria-label={t("motions.delete_aria", { name: clip.motionId })}
              disabled={removing}
              onClick={handleRemove}
            >
              <Glyph attrs={ICON_ATTRS} paths={REMOVE_PATHS} />
              <span className="yui-motions__remove-confirm">{t("motions.delete_confirm")}</span>
            </Button>
          )}
        </Tip>
      </div>
    </li>
  );
}
