/** A folder access request card in the Ask window; Allow and Deny answer Rust directly. */

import "../settings-request/settings-request-card.css";
import "./local-access-request-card.css";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { LocalAccessDecision, LocalAccessRequestFrame } from "../../../../contract";
import { oneLine } from "../../../../io/chat/one-line";
import { NOTE_MAX } from "../../../../io/chat/tools/run/settings-request-frame";
import { t } from "../../../../ui/i18n";
import { isImeComposing } from "../../../../ui/ime/is-ime-composing";
import { whyLine } from "../settings-request/change-lines";

export type LocalAccessAnswerPort = (
  requestId: string,
  decision: LocalAccessDecision,
  note?: string,
) => Promise<void> | void;

/** The request's title for the Ask window's head. */
export const localAccessRequestTitle = (frame: LocalAccessRequestFrame): string =>
  t(
    frame.kind === "folder_write" ? "local_access.ask.title_write" : "local_access.ask.title_read",
    { name: oneLine(frame.name) },
  );

export interface LocalAccessRequestCardProps {
  frame: LocalAccessRequestFrame;
  answer: LocalAccessAnswerPort;
}

function targetDisplay(folderPath: string, targetPath: string): string | null {
  if (!targetPath || targetPath === folderPath) return null;
  const prefix = `${folderPath}/`;
  if (targetPath.startsWith(prefix)) {
    const rest = targetPath.slice(prefix.length);
    return rest || null;
  }
  return targetPath;
}

export function LocalAccessRequestCard({ frame, answer }: LocalAccessRequestCardProps) {
  const hintId = useId();
  const [noteOpen, setNoteOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  if (frame.phase === "expired") {
    return (
      <section
        className="yui-ask-card yui-settings-card"
        aria-label={t("local_access.ask.aria_folder")}
      >
        <p className="yui-local-card__result" role="status">
          {t("local_access.ask.expired")}
        </p>
      </section>
    );
  }

  const name = oneLine(frame.name);
  const why = whyLine(frame.why);
  const deny = t("settings_request.deny");
  const allow = t("settings_request.allow");
  const target = targetDisplay(frame.folder_path, frame.target_path);

  function emit(allowed: boolean): void {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const note = field.current?.value.trim() ?? "";
    const decision = allowed ? "allow" : "deny";
    const sent = note
      ? answer(frame.request_id, decision, note)
      : answer(frame.request_id, decision);
    void Promise.resolve(sent).catch(() => {
      if (!mounted.current) return;
      busy.current = false;
      setPending(false);
    });
  }

  function grow(el: HTMLTextAreaElement): void {
    el.style.height = "auto";
    // An empty field keeps its one-line minimum; the stylesheet caps the height at four lines.
    el.style.height = el.value ? `${el.scrollHeight + 2}px` : "";
  }

  return (
    <section
      className="yui-ask-card yui-settings-card"
      aria-label={t("local_access.ask.aria_folder")}
    >
      <div className="yui-settings-card__body">
        <div className="yui-local-card__box">
          <span className="yui-local-card__path">{frame.folder_path}</span>
          {target && <span className="yui-local-card__target">{target}</span>}
        </div>
        <p className="yui-settings-card__change">
          {t(
            frame.kind === "folder_write"
              ? "local_access.ask.scope_write"
              : "local_access.ask.scope_read",
          )}
        </p>
        {why && <p className="yui-settings-card__why">{why}</p>}
        <p className="yui-settings-card__shared">{t("local_access.ask.foot_folder")}</p>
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
          disabled={pending}
          onClick={() => {
            flushSync(() => setNoteOpen(true));
            field.current?.focus();
          }}
        >
          {t("settings_request.add_note")}
        </button>
        <button
          type="button"
          className="yui-settings-card__button"
          disabled={pending}
          onClick={() => emit(false)}
        >
          {deny}
        </button>
        <button
          type="button"
          className="yui-settings-card__button yui-settings-card__allow"
          disabled={pending}
          onClick={() => emit(true)}
        >
          {allow}
        </button>
      </div>
    </section>
  );
}
