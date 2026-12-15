/** One custom motion row: display with Play/Rename/two-step Delete, or inline rename with hint and error. */

import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState } from "react";
import type { UserMotionClip } from "../../../settings/avatar/motions/user-motions";
import { Tip } from "../../../ui/controls/tooltip";
import { t } from "../../../ui/i18n";
import { PLAY_GLYPH, REMOVE_GLYPH, RENAME_GLYPH } from "./glyphs";

export interface CustomMotionRowProps {
  clip: UserMotionClip;
  clipUrl: string;
  renaming: boolean;
  armed: boolean;
  armKey: number;
  removing: boolean;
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

interface RenameRowProps {
  initialName: string;
  onCommit(nextName: string): "ok" | "invalid" | "taken";
  onCancel(): void;
}

function RenameRow({ initialName, onCommit, onCancel }: RenameRowProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const doneRef = useRef(false);

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  function commit(value: string): void {
    if (doneRef.current) return;
    const outcome = onCommit(value);
    if (outcome === "ok") {
      doneRef.current = true;
      setError(null);
      return;
    }
    setError(
      outcome === "taken"
        ? t("motions.rename_taken", { name: value.trim() })
        : t("motions.rename_invalid"),
    );
  }

  function cancel(): void {
    if (doneRef.current) return;
    doneRef.current = true;
    onCancel();
  }

  return (
    <li
      className={clsx(
        "yui-motions__row",
        "yui-motions__row--renaming",
        error !== null && "is-invalid",
      )}
    >
      <div className="yui-motions__rename-line">
        <span className="yui-input-wrap">
          <input
            ref={inputRef}
            className="yui-ep-input"
            type="text"
            aria-label={t("motions.rename_aria")}
            aria-invalid={error !== null ? "true" : undefined}
            value={draft}
            onChange={(e) => {
              setDraft(e.currentTarget.value);
              if (error !== null) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit(e.currentTarget.value);
              } else if (e.key === "Escape") {
                // Escape cancels only the inline field without closing the settings window.
                e.preventDefault();
                e.stopPropagation();
                cancel();
              }
            }}
            onBlur={(e) => {
              if (e.currentTarget.value.trim() === initialName) cancel();
              else commit(e.currentTarget.value);
            }}
          />
        </span>
        <span className="yui-motions__rename-keys">
          <kbd>Enter</kbd> {t("motions.rename_save")} · <kbd>Esc</kbd> {t("motions.rename_cancel")}
        </span>
      </div>
      <p className="yui-motions__rename-hint">{t("motions.rename_hint")}</p>
      {error !== null && (
        <p className="yui-motions__rename-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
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
  usedPlaces,
  playDisabled,
  playTip,
  onPlay,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDelete,
}: CustomMotionRowProps) {
  if (renaming) {
    return (
      <RenameRow initialName={clip.motionId} onCommit={onCommitRename} onCancel={onCancelRename} />
    );
  }

  const usedSub = armed ? formatUsedSub(usedPlaces) : null;

  return (
    <li className={clsx("yui-motions__row", armed && "is-remove-armed")} data-clip-id={clip.clipId}>
      <div className="yui-motions__main">
        <span className="yui-motions__name">{clip.motionId}</span>
        {usedSub !== null && (
          <span className="yui-motions__sub yui-motions__sub--danger">{usedSub}</span>
        )}
      </div>
      <div className="yui-motions__acts">
        <Tip text={playTip}>
          <button
            type="button"
            className="yui-motions__play"
            aria-label={t("motions.play_aria", { name: clip.motionId })}
            disabled={playDisabled}
            onClick={() => onPlay(clip.motionId, clipUrl)}
          >
            {PLAY_GLYPH}
          </button>
        </Tip>
        <Tip text={t("motions.rename")}>
          <button
            type="button"
            className="yui-motions__icon-btn yui-motions__rename"
            aria-label={t("motions.rename_aria_row", { name: clip.motionId })}
            onClick={onStartRename}
          >
            {RENAME_GLYPH}
          </button>
        </Tip>
        <Tip key={armKey} text={armed ? t("motions.delete_confirm") : t("motions.delete")}>
          <button
            type="button"
            className={clsx("yui-motions__icon-btn", "yui-motions__remove", armed && "is-armed")}
            aria-label={
              armed
                ? t("motions.delete_confirm_aria", { name: clip.motionId })
                : t("motions.delete_aria", { name: clip.motionId })
            }
            disabled={removing}
            onClick={onDelete}
          >
            {REMOVE_GLYPH}
            <span className="yui-motions__remove-confirm">{t("motions.delete_confirm")}</span>
          </button>
        </Tip>
      </div>
    </li>
  );
}
