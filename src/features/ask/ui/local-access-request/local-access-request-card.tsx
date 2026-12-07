/** A Local access request's card in the Ask window: folder path or command, session access copy, optional note, Deny and Allow; its owner decides when it closes. */

import "../settings-request/settings-request-card.css";
import "./local-access-request-card.css";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  LocalAccessRequestDecision,
  LocalAccessRequestFrame,
} from "../../../../contract/local-access";
import { oneLine } from "../../../../io/chat/one-line";
import { NOTE_MAX } from "../../../../io/chat/tools/run/settings-request-frame";
import { t } from "../../../../ui/i18n";
import { isImeComposing } from "../../../../ui/ime/is-ime-composing";
import { whyLine } from "../settings-request/change-lines";

const TITLE_KEYS = {
  folder_read: "local_access.ask.title_read",
  folder_write: "local_access.ask.title_write",
  exec: "local_access.ask.title_exec",
} as const;

/** The request's title for the Ask window's head. */
export const localAccessRequestTitle = (frame: LocalAccessRequestFrame): string =>
  t(TITLE_KEYS[frame.kind], { name: oneLine(frame.name) });

interface LocalAccessRequestCardProps {
  frame: LocalAccessRequestFrame;
  onDecision(decision: LocalAccessRequestDecision): void;
}

export function LocalAccessRequestCard({ frame, onDecision }: LocalAccessRequestCardProps) {
  const hintId = useId();
  const [noteOpen, setNoteOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const isExec = frame.kind === "exec";
  const name = oneLine(frame.name);
  const why = whyLine(frame.why);
  const deny = t("settings_request.deny");
  const allow = t("settings_request.allow");

  const scope =
    frame.kind === "folder_read"
      ? t("local_access.ask.scope_read")
      : frame.kind === "folder_write"
        ? t("local_access.ask.scope_write")
        : t("local_access.ask.scope_exec", { name });

  function emit(allowed: boolean): void {
    const note = field.current?.value.trim() ?? "";
    const decision: LocalAccessRequestDecision = {
      type: "local_access_request",
      request_id: frame.request_id,
      allow: allowed,
    };
    onDecision(note ? { ...decision, note } : decision);
  }

  function grow(el: HTMLTextAreaElement): void {
    el.style.height = "auto";
    // An empty field keeps its one-line minimum; the stylesheet caps the height at four lines.
    el.style.height = el.value ? `${el.scrollHeight + 2}px` : "";
  }

  return (
    <section
      className="yui-ask-card yui-settings-card"
      aria-label={t(isExec ? "local_access.ask.aria_exec" : "local_access.ask.aria_folder")}
    >
      <div className="yui-settings-card__body">
        <div className="yui-local-card__box">
          {isExec ? (
            <>
              <code className="yui-local-card__cmd">{frame.command ?? ""}</code>
              <span className="yui-local-card__cwd">
                <span className="yui-local-card__cwd-pre">{t("local_access.ask.cwd_prefix")}</span>{" "}
                {frame.folder_path}
              </span>
            </>
          ) : (
            <span className="yui-local-card__path">{frame.folder_path}</span>
          )}
        </div>
        <p className="yui-settings-card__change">{scope}</p>
        {why && <p className="yui-settings-card__why">{why}</p>}
        <p className="yui-settings-card__shared">
          {t(isExec ? "local_access.ask.foot_exec" : "local_access.ask.foot_folder")}
        </p>
      </div>
      <div className="yui-settings-card__note" hidden={!noteOpen}>
        <textarea
          ref={field}
          className="yui-settings-card__field"
          rows={1}
          defaultValue=""
          placeholder={t("settings_request.note_placeholder")}
          aria-label={t("settings_request.note_aria", { name })}
          aria-describedby={hintId}
          onInput={(e) => {
            const el = e.currentTarget;
            const cut = [...el.value].slice(0, NOTE_MAX).join("");
            if (cut !== el.value) el.value = cut;
            grow(el);
          }}
          onKeyDown={(e) => {
            const native = e.nativeEvent;
            if (e.key !== "Enter" || e.shiftKey || isImeComposing(native)) return;
            e.preventDefault();
            emit(false);
          }}
        />
        <small id={hintId} className="yui-settings-card__hint">
          {t("settings_request.enter_hint", { action: deny })}
        </small>
      </div>
      <div className="yui-settings-card__actions">
        <button
          type="button"
          className="yui-settings-card__link"
          hidden={noteOpen}
          onClick={() => {
            flushSync(() => setNoteOpen(true));
            field.current?.focus();
          }}
        >
          {t("settings_request.add_note")}
        </button>
        <button type="button" className="yui-settings-card__button" onClick={() => emit(false)}>
          {deny}
        </button>
        <button
          type="button"
          className="yui-settings-card__button yui-settings-card__allow"
          onClick={() => emit(true)}
        >
          {allow}
        </button>
      </div>
    </section>
  );
}
