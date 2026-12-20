/** Push-to-talk shortcut row in Settings › Listening and bubble. */

import clsx from "clsx";
import { type KeyboardEvent, type ReactNode, useRef, useState, useSyncExternalStore } from "react";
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
import { acceleratorFromEvent } from "./accelerator-from-event";
import "./shortcut-row.css";

type RowStatus = "idle" | "recording";
type RefusalReason = "keys" | "reserved" | "win_key" | "f12";

const NOOP_SUBSCRIBE = () => () => {};
const TRIGGER_WARN_ATTRS = { ...ICON_ATTRS, className: "yui-push-to-talk__trigger-warn" } as const;
const STATUS_WARN_ATTRS = { ...ICON_ATTRS, className: "yui-push-to-talk__status-icon" } as const;

export interface PushToTalkRowDeps {
  store: Pick<PushToTalkSettingsStore, "get" | "set" | "subscribe">;
  getEffective(): string;
  refused: Pick<RefusedShortcut, "get" | "subscribe">;
  getEndpoints?: () => EndpointsConfig | null;
  subscribeSttServer?: (cb: () => void) => () => void;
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
}: PushToTalkRowDeps): ReactNode {
  const effective = useSyncExternalStore(store.subscribe, getEffective);
  const refusedAccel = useSyncExternalStore(refused.subscribe, refused.get);
  const hasSttUrl = useSyncExternalStore(
    subscribeSttServer ?? NOOP_SUBSCRIBE,
    () => (getEndpoints?.()?.stt_base_url ?? "").trim() !== "",
  );

  const [status, setStatus] = useState<RowStatus>("idle");
  const [refusal, setRefusal] = useState<RefusalReason | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const suppressSpaceUpRef = useRef(false);

  const isMac = os === "macos";
  const isRecording = status === "recording";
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

  function startRecording(): void {
    // WebKit does not focus a clicked button.
    triggerRef.current?.focus({ preventScroll: true });
    if (status === "recording") return;
    suppressSpaceUpRef.current = false;
    setStatus("recording");
    setRefusal(null);
    setAnnouncement("");
  }

  function cancelRecording(): void {
    if (status !== "recording") return;
    setStatus("idle");
    setRefusal(null);
    setAnnouncement(t("push_to_talk.status_cancelled"));
  }

  function clearShortcut(focusTrigger: boolean): void {
    store.set("");
    setStatus("idle");
    setRefusal(null);
    setAnnouncement(t("push_to_talk.status_cleared"));
    log.info("push_to_talk_clear");
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
    const isTab = e.code === "Tab" || e.key === "Tab";
    if (e.repeat) {
      if (!isTab) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    // macOS sends no keyup for a key released while Command is held.
    suppressSpaceUpRef.current = false;
    if (status !== "recording") return;
    if (isTab) {
      cancelRecording();
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const noMod = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (noMod && (e.code === "Escape" || e.key === "Escape")) {
      cancelRecording();
      return;
    }
    if (
      noMod &&
      (e.code === "Backspace" || e.code === "Delete" || e.key === "Backspace" || e.key === "Delete")
    ) {
      clearShortcut(false);
      return;
    }

    const parsed = acceleratorFromEvent(e.nativeEvent, os);
    if (parsed.kind === "pending") return;
    if (parsed.kind === "refused") {
      setRefusal(parsed.reason);
      return;
    }

    if (e.code === "Space") suppressSpaceUpRef.current = true;
    store.set(parsed.accelerator);
    setStatus("idle");
    setRefusal(null);
    setAnnouncement(
      t("push_to_talk.status_set", { shortcut: speakAccel(parsed.accelerator, isMac) }),
    );
    log.info("push_to_talk_set", { accelerator: parsed.accelerator });
  }

  function handleKeyUp(e: KeyboardEvent<HTMLButtonElement>): void {
    if ((e.code === "Space" || e.key === " ") && suppressSpaceUpRef.current) {
      suppressSpaceUpRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function handleBlur(): void {
    suppressSpaceUpRef.current = false;
    cancelRecording();
  }

  function handleGoToStt(): void {
    const input = document.querySelector<HTMLElement>("#yui-ep-stt_base_url");
    if (!input) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    input.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
    input.focus({ preventScroll: true });
  }

  const formattedShortcut = hasShortcut ? formatDisplay(effective, isMac) : null;

  return (
    <Row
      className="yui-push-to-talk"
      label={t("push_to_talk.label")}
      sub={<span id="yui-ptt-sub">{t("push_to_talk.sub")}</span>}
    >
      <div className="yui-push-to-talk__control">
        <div
          className={clsx("yui-push-to-talk__field", isRecording && "is-listening", isError && "is-error")}
        >
          <button
            ref={triggerRef}
            type="button"
            className={clsx(
              "yui-push-to-talk__trigger",
              !isRecording && !hasShortcut && "yui-push-to-talk__trigger--empty",
            )}
            aria-label={accessibleName}
            aria-describedby="yui-ptt-sub yui-ptt-status"
            aria-pressed={isRecording}
            onClick={startRecording}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            onBlur={handleBlur}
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
                onClick={() => clearShortcut(true)}
              >
                <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
              </button>
            </Tip>
          ) : null}
        </div>
      </div>
      <div
        className={clsx("yui-push-to-talk__footer", isRecording && "is-listening", isMetaEmpty && "is-empty")}
      >
        <span
          className={clsx("yui-push-to-talk__status", isError && "is-error", isMetaEmpty && "is-sr")}
        >
          {isError ? <Glyph attrs={STATUS_WARN_ATTRS} paths={WARN_PATHS} /> : null}
          <span id="yui-ptt-status" role="status" aria-live="polite" aria-atomic="true">
            {statusText}
          </span>
        </span>
        {showHint ? <span className="yui-push-to-talk__hint">{cancelHint}</span> : null}
        {showGoStt ? (
          <button
            type="button"
            className="yui-link-btn yui-page-link yui-push-to-talk__stt-link"
            onClick={handleGoToStt}
          >
            {t("push_to_talk.go_to_stt")}
          </button>
        ) : null}
      </div>
    </Row>
  );
}

export function createPushToTalkRow(deps: PushToTalkRowDeps): () => ReactNode {
  return () => <ShortcutRow {...deps} />;
}
