/** One speaker radio: a div holding the row's buttons, since a button in a button is invalid. */

import { clsx } from "clsx";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import type { SpeakerOption } from "../../../../../io/voice/voices/speaker-selection";
import { Button } from "../../../../../ui/controls/button/button";
import { RenameInput } from "../../../../../ui/controls/rename-input/rename-input";
import { Tip } from "../../../../../ui/controls/tooltip";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { t } from "../../../../../ui/i18n";
import type { AssetList } from "../../asset-list/use-asset-list";
import {
  SPK_CHECK_GLYPH,
  SPK_PAUSE_GLYPH,
  SPK_PLAY_GLYPH,
  SPK_REFRESH_GLYPH,
} from "../../constants";
import { REMOVE_GLYPH, RENAME_GLYPH } from "../../glyphs";
import type { RefreshState } from "./use-reference-refresh";

export interface SpeakerRowProps {
  option: SpeakerOption;
  list: AssetList<SpeakerOption>;
  /** The provider takes voices: each row has a remove button, and a user row a rename button. */
  managed: boolean;
  /** The provider takes a clip again under the voice's own id. */
  canReupload: boolean;
  refreshState: RefreshState | undefined;
  playing: boolean;
  onRefresh(option: SpeakerOption): void;
  onToggleAudition(option: SpeakerOption): void;
}

// A control does not also select the row.
const stop = (e: MouseEvent, act: () => void): void => {
  e.stopPropagation();
  act();
};

export function SpeakerRow({
  option,
  list,
  managed,
  canReupload,
  refreshState,
  playing,
  onRefresh,
  onToggleAudition,
}: SpeakerRowProps) {
  const user = option.source === "user";
  const pasted = user && option.ref_url === "";
  const label = option.label ?? option.id;
  const selected = option.id === list.activeId;
  const renaming = user && option.id === list.renamingId;
  const swapping = option.id === list.swappingId;
  const armed = list.armedId === option.id;
  const swapError = option.id === list.errorId;
  const refreshError = !swapError && refreshState === "error";
  const hasClip = option.ref_url.length > 0;
  const refreshing = refreshState === "refreshing";
  const done = refreshState === "done";
  const error = swapError || refreshError;
  const className = clsx(
    "yui-spk",
    renaming && "yui-spk--renaming",
    armed && "is-remove-armed",
    error && "is-error",
  );
  const refreshButton = useRef<HTMLButtonElement>(null);
  // A button that turns disabled loses focus, so a refresh pressed from it hands focus back once it settles.
  const refreshHadFocus = useRef(false);
  useLayoutEffect(() => {
    if (refreshing || !refreshHadFocus.current) return;
    refreshHadFocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) refreshButton.current?.focus();
  }, [refreshing]);
  if (renaming) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: the row holds buttons, so it is a div
      <div
        role="radio"
        className={className}
        data-spk-id={option.id}
        aria-checked={selected}
        tabIndex={option.id === list.rovedId ? 0 : -1}
      >
        <RenameInput
          label={label}
          classPrefix="yui-spk"
          namespace="speaker"
          onCommit={(next) => list.commitRename(option.id, next)}
          onCancel={list.cancelRename}
        />
      </div>
    );
  }
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the row holds buttons, so it is a div */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the radiogroup's onKeyDown carries the keys */}
      <div
        role="radio"
        className={className}
        data-spk-id={option.id}
        aria-checked={selected}
        tabIndex={option.id === list.rovedId ? 0 : -1}
        aria-busy={swapping || option.id === list.removingId ? "true" : undefined}
        aria-invalid={error ? "true" : undefined}
        onClick={() => void list.swapTo(option)}
      >
        <span className="yui-spk__tick" aria-hidden="true" />
        <span className="yui-spk__body">
          <span className="yui-spk__name">{label}</span>
        </span>
        {refreshing ? (
          <span className="yui-spk__hint">{t("speaker.refreshing")}</span>
        ) : swapping ? (
          <span className="yui-spk__hint">{t("speaker.swapping")}</span>
        ) : null}
        {user && (
          <Tip text={t("speaker.rename")}>
            <Button
              variant="quiet"
              iconOnly
              className="yui-spk__rename"
              aria-label={t("speaker.rename")}
              onClick={(e) => stop(e, () => list.startRename(option.id))}
            >
              {RENAME_GLYPH}
            </Button>
          </Tip>
        )}
        {(managed || pasted) && (
          // Arming remounts the button, so a hint open on the old one closes; a disarm keeps the node.
          <Tip
            key={list.removeKey(option.id)}
            text={armed ? t("speaker.remove_confirm") : t("speaker.remove")}
          >
            {armed ? (
              <Button
                variant="danger"
                size="sm"
                className="yui-spk__remove is-armed"
                aria-label={t("speaker.remove_confirm_aria", { name: label })}
                disabled={list.removingId === option.id}
                onClick={(e) => stop(e, () => void list.remove(option.id))}
              >
                {REMOVE_GLYPH}
                <span className="yui-spk__remove-confirm">{t("speaker.remove_confirm")}</span>
              </Button>
            ) : (
              <Button
                variant="quiet"
                iconOnly
                className="yui-spk__remove"
                aria-label={t("speaker.remove")}
                disabled={list.removingId === option.id}
                onClick={(e) => stop(e, () => void list.remove(option.id))}
              >
                {REMOVE_GLYPH}
                <span className="yui-spk__remove-confirm">{t("speaker.remove_confirm")}</span>
              </Button>
            )}
          </Tip>
        )}
        {managed && canReupload && (
          <Tip text={t("speaker.refresh")}>
            <Button
              ref={refreshButton}
              variant="quiet"
              iconOnly
              className={
                refreshing
                  ? "yui-spk__refresh is-refreshing"
                  : done
                    ? "yui-spk__refresh is-done"
                    : "yui-spk__refresh"
              }
              aria-label={t(
                refreshing
                  ? "aria.refresh_speaker_refreshing"
                  : done
                    ? "aria.refresh_speaker_done"
                    : "aria.refresh_speaker",
                { name: label },
              )}
              disabled={!hasClip || refreshing}
              onClick={(e) => {
                refreshHadFocus.current = document.activeElement === e.currentTarget;
                stop(e, () => hasClip && onRefresh(option));
              }}
            >
              {done ? <Glyph {...SPK_CHECK_GLYPH} /> : <Glyph {...SPK_REFRESH_GLYPH} />}
            </Button>
          </Tip>
        )}
        {!swapping && (
          <Tip text={t("speaker.preview")}>
            <Button
              variant="quiet"
              iconOnly
              className={playing ? "yui-spk__preview is-playing" : "yui-spk__preview"}
              aria-label={t("aria.preview_speaker", { name: label })}
              disabled={!hasClip}
              onClick={(e) => stop(e, () => hasClip && onToggleAudition(option))}
            >
              {playing ? <Glyph {...SPK_PAUSE_GLYPH} /> : <Glyph {...SPK_PLAY_GLYPH} />}
            </Button>
          </Tip>
        )}
        {selected && <span className="yui-spk__badge">{t("speaker.in_use")}</span>}
      </div>
      {swapError ? (
        <p className="yui-spk__error" role="status">
          {t("speaker.swap_error")}
        </p>
      ) : refreshError ? (
        <p className="yui-spk__error" role="status">
          {t("speaker.refresh_error")}
        </p>
      ) : done ? (
        <p className="yui-spk__note" role="status">
          <Glyph {...SPK_CHECK_GLYPH} />
          {t("speaker.refresh_done")}
        </p>
      ) : null}
    </>
  );
}
