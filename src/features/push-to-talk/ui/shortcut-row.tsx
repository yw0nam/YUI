/** Push-to-talk shortcut row in Settings › Listening and bubble. */

import clsx from "clsx";
import { type ReactNode, useId, useRef, useSyncExternalStore } from "react";
import type { EndpointsConfig } from "../../../contract";
import type { Logger } from "../../../logger";
import type { PushToTalkSettingsStore } from "../../../settings/voice/push-to-talk-settings";
import type { Os } from "../../../tauri-env";
import { Row } from "../../../ui/controls/row/row";
import { Tip } from "../../../ui/controls/tooltip";
import { Glyph } from "../../../ui/glyph/glyph";
import { CROSS_PATHS, ICON_ATTRS, WARN_PATHS } from "../../../ui/glyph/glyph-markup";
import { t } from "../../../ui/i18n";
import { formatAccel, speakAccel } from "../../../ui/input/format-accel";
import type { RefusedShortcut } from "../io/refused-shortcut";
import { type RefusalReason, useShortcutRecorder } from "./use-shortcut-recorder";
import "./shortcut-row.css";

const TRIGGER_WARN_ATTRS = { ...ICON_ATTRS, className: "yui-push-to-talk__trigger-warn" } as const;
const STATUS_WARN_ATTRS = { ...ICON_ATTRS, className: "yui-push-to-talk__status-icon" } as const;

interface PushToTalkRowDeps {
  store: Pick<PushToTalkSettingsStore, "get" | "set" | "subscribe">;
  getEffective(): string;
  refused: Pick<RefusedShortcut, "get" | "subscribe">;
  getEndpoints(): EndpointsConfig | null;
  subscribeSttServer(cb: () => void): () => void;
  os: Os;
  log: Logger;
}

function refusalMessage(reason: RefusalReason, os: Os): string {
  switch (reason) {
    case "keys":
      return os === "macos" ? t("push_to_talk.refuse_key_mac") : t("push_to_talk.refuse_key_win");
    case "reserved":
      return t("push_to_talk.refuse_reserved");
    case "win_key":
      return t("push_to_talk.refuse_win_key");
    case "f12":
      return t("push_to_talk.refuse_f12");
  }
}

function formatDisplay(accel: string, isMac: boolean): ReactNode {
  const text = formatAccel(accel, isMac);
  if (!isMac) return text;
  return text
    .split(/([⌃⌥⇧⌘])/)
    .filter(Boolean)
    .map((part) => {
      if (part === "⌃") {
        return (
          <span key={part} className="yui-push-to-talk__symbol yui-push-to-talk__symbol--control">
            {part}
          </span>
        );
      }
      if (part === "⌥" || part === "⇧" || part === "⌘") {
        return (
          <span key={part} className="yui-push-to-talk__symbol">
            {part}
          </span>
        );
      }
      return part;
    });
}

function ShortcutRow({
  store,
  getEffective,
  refused,
  getEndpoints,
  subscribeSttServer,
  os,
  log,
  goToSttUrl,
}: PushToTalkRowDeps & { goToSttUrl(): void }): ReactNode {
  const effective = useSyncExternalStore(store.subscribe, getEffective);
  const refusedAccel = useSyncExternalStore(refused.subscribe, refused.get);
  const hasSttUrl = useSyncExternalStore(
    subscribeSttServer,
    () => (getEndpoints()?.stt_base_url ?? "").trim() !== "",
  );

  const triggerRef = useRef<HTMLButtonElement>(null);
  const {
    recording: isRecording,
    refusal,
    announcement,
    clear,
    buttonProps,
  } = useShortcutRecorder({ button: triggerRef, store, os, log });
  const subId = useId();
  const statusId = useId();

  const isMac = os === "macos";
  const hasShortcut = effective.length > 0;
  const isOsRefused = !isRecording && hasShortcut && refusedAccel === effective;
  const errorText =
    isRecording && refusal
      ? refusalMessage(refusal, os)
      : isOsRefused
        ? t("push_to_talk.register_failed")
        : "";
  const isError = errorText.length > 0;
  const noStt = hasShortcut && !isRecording && !hasSttUrl;
  const cancelHint = !hasShortcut
    ? t("push_to_talk.cancel_hint")
    : isMac
      ? t("push_to_talk.cancel_clear_mac")
      : t("push_to_talk.cancel_clear_win");

  const valuePhrase = hasShortcut
    ? t("push_to_talk.aria_set", { shortcut: speakAccel(effective, isMac) })
    : t("push_to_talk.aria_empty");
  const accessibleName = isRecording
    ? `${t("push_to_talk.listening")}, ${valuePhrase}`
    : !hasShortcut
      ? `${t("push_to_talk.set")}, ${valuePhrase}`
      : valuePhrase;

  const isMetaEmpty = !isError && !isRecording && !noStt;
  const statusText = isError
    ? errorText
    : isRecording
      ? cancelHint
      : noStt
        ? t("push_to_talk.no_stt")
        : announcement;
  const showHint = isError && isRecording;
  const showGoStt = !isError && !isRecording && noStt;

  const formattedShortcut = hasShortcut ? formatDisplay(effective, isMac) : null;

  return (
    <Row
      className="yui-push-to-talk"
      label={t("push_to_talk.label")}
      sub={<span id={subId}>{t("push_to_talk.sub")}</span>}
    >
      <div className="yui-push-to-talk__control">
        <div
          className={clsx(
            "yui-push-to-talk__field",
            isRecording && "is-listening",
            isError && "is-error",
          )}
        >
          <button
            ref={triggerRef}
            type="button"
            className={clsx(
              "yui-push-to-talk__trigger",
              !isRecording && !hasShortcut && "yui-push-to-talk__trigger--empty",
            )}
            aria-label={accessibleName}
            aria-describedby={`${subId} ${statusId}`}
            aria-pressed={isRecording}
            {...buttonProps}
          >
            {isRecording && !isError ? (
              <span className="yui-push-to-talk__dot" aria-hidden="true" />
            ) : null}
            {isError ? <Glyph attrs={TRIGGER_WARN_ATTRS} paths={WARN_PATHS} /> : null}
            <span
              className={clsx("yui-push-to-talk__text", !isRecording && hasShortcut && "is-value")}
            >
              {isRecording
                ? t("push_to_talk.listening")
                : hasShortcut
                  ? formattedShortcut
                  : t("push_to_talk.set")}
            </span>
            {isRecording && hasShortcut ? (
              <span className="yui-push-to-talk__previous">
                <span>{t("push_to_talk.now")}</span>
                <span>{formattedShortcut}</span>
              </span>
            ) : null}
          </button>
          {hasShortcut && !isRecording ? (
            <Tip text={t("push_to_talk.clear")}>
              <button
                type="button"
                className="yui-iconbtn yui-push-to-talk__clear"
                aria-label={t("push_to_talk.clear")}
                onClick={clear}
              >
                <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
              </button>
            </Tip>
          ) : null}
        </div>
      </div>
      <div
        className={clsx(
          "yui-push-to-talk__footer",
          isRecording && "is-listening",
          isMetaEmpty && "is-empty",
        )}
      >
        <span
          className={clsx(
            "yui-push-to-talk__status",
            isError && "is-error",
            isMetaEmpty && "is-sr",
          )}
        >
          {isError ? <Glyph attrs={STATUS_WARN_ATTRS} paths={WARN_PATHS} /> : null}
          <span id={statusId} role="status" aria-live="polite" aria-atomic="true">
            {statusText}
          </span>
        </span>
        {showHint ? <span className="yui-push-to-talk__hint">{cancelHint}</span> : null}
        {showGoStt ? (
          <button
            type="button"
            className="yui-link-btn yui-page-link yui-push-to-talk__stt-link"
            onClick={goToSttUrl}
          >
            {t("push_to_talk.go_to_stt")}
          </button>
        ) : null}
      </div>
    </Row>
  );
}

/** The row as the Listening page draws it; the page owns the STT server URL field the row links to. */
export function createPushToTalkRow(
  deps: PushToTalkRowDeps,
): (goToSttUrl: () => void) => ReactNode {
  return (goToSttUrl) => <ShortcutRow {...deps} goToSttUrl={goToSttUrl} />;
}
