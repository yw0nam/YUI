/** A folder or command access request card in the Ask window; answers go directly to Rust. */

import "../settings-request/settings-request-card.css";
import "./local-access-request-card.css";
import {
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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

export interface AlsoRunCommand {
  request_id: string;
  command: string;
  folder_path: string;
}

export interface LocalAccessRequestCardHandle {
  /** Consumes Escape while the allow-all warning shows; returns true when handled. */
  onEscape(): boolean;
}

/** The request's title for the Ask window's head. */
export const localAccessRequestTitle = (frame: LocalAccessRequestFrame): string =>
  t(
    frame.kind === "exec"
      ? "local_access.ask.title_exec"
      : frame.kind === "folder_write"
        ? "local_access.ask.title_write"
        : "local_access.ask.title_read",
    { name: oneLine(frame.name) },
  );

export interface LocalAccessRequestCardProps {
  frame: LocalAccessRequestFrame;
  answer: LocalAccessAnswerPort;
  alsoRuns?: readonly AlsoRunCommand[];
  handle?: Ref<LocalAccessRequestCardHandle>;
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

export function LocalAccessRequestCard({
  frame,
  answer,
  alsoRuns,
  handle,
}: LocalAccessRequestCardProps) {
  const hintId = useId();
  const scopeNoteId = useId();
  const warnTitleId = useId();
  const [noteOpen, setNoteOpen] = useState(false);
  const [warning, setWarning] = useState(false);
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const allowAllOpen = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const isExec = frame.kind === "exec";
  const ariaLabel = t(isExec ? "local_access.ask.aria_exec" : "local_access.ask.aria_folder");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    if (warning) cancelBtn.current?.focus({ preventScroll: true });
    else allowAllOpen.current?.focus({ preventScroll: true });
  }, [warning]);

  function openWarning(): void {
    if (busy.current) return;
    pendingFocus.current = true;
    setWarning(true);
  }

  function closeWarning(): void {
    if (busy.current) return;
    pendingFocus.current = true;
    setWarning(false);
  }

  useImperativeHandle(handle, () => ({
    onEscape(): boolean {
      if (!isExec || !warning || frame.phase === "expired") return false;
      if (!busy.current) closeWarning();
      return true;
    },
  }));

  if (frame.phase === "expired") {
    return (
      <section
        className="yui-ask-card yui-settings-card"
        data-kind={frame.kind}
        aria-label={ariaLabel}
      >
        <p className="yui-local-card__result" role="status">
          {t(
            isExec
              ? warning
                ? "local_access.allow_all.expired"
                : "local_access.ask.expired_exec"
              : "local_access.ask.expired",
          )}
        </p>
      </section>
    );
  }

  const name = oneLine(frame.name);
  const why = whyLine(frame.why);
  const deny = t("settings_request.deny");
  const allow = t("settings_request.allow");
  const target = isExec ? null : targetDisplay(frame.folder_path, frame.target_path);

  function emit(decision: LocalAccessDecision): void {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    // On a command card, a typed note travels only with Deny.
    const note = !isExec || decision === "deny" ? (field.current?.value.trim() ?? "") : "";
    const sent = note
      ? answer(frame.request_id, decision, note)
      : answer(frame.request_id, decision);
    void Promise.resolve(sent).catch(() => {
      if (!mounted.current) return;
      busy.current = false;
      setPending(false);
    });
  }

  if (isExec && warning) {
    return (
      <section
        className="yui-ask-card yui-settings-card yui-allow-all-warn"
        role="alertdialog"
        aria-labelledby={warnTitleId}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey) return;
          e.preventDefault();
          e.nativeEvent.stopPropagation();
          closeWarning();
        }}
      >
        <h3 id={warnTitleId} className="yui-allow-all-warn__title">
          {t("local_access.allow_all.title", { name })}
        </h3>
        <p className="yui-allow-all-warn__risk">{t("local_access.allow_all.risk", { name })}</p>
        <p className="yui-allow-all-warn__scope">{t("local_access.allow_all.scope")}</p>
        {alsoRuns && alsoRuns.length > 0 && (
          <div className="yui-allow-all-warn__pending">
            <span className="yui-allow-all-warn__pending-lbl">
              {t("local_access.allow_all.also_runs")}
            </span>
            <ul className="yui-allow-all-warn__pending-list">
              {alsoRuns.map((item) => (
                <li key={item.request_id} className="yui-allow-all-warn__pending-item">
                  <code className="yui-local-card__command">{item.command}</code>
                  <span className="yui-local-card__cwd">
                    {t("local_access.ask.cwd", { folder: item.folder_path })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="yui-allow-all-warn__actions">
          <button
            ref={cancelBtn}
            type="button"
            className="yui-settings-card__button"
            disabled={pending}
            onClick={closeWarning}
          >
            {t("local_access.allow_all.cancel")}
          </button>
          <button
            type="button"
            className="yui-settings-card__button yui-local-card__danger"
            disabled={pending}
            onClick={() => emit("allow_all")}
          >
            {t("local_access.allow_all.confirm")}
          </button>
        </div>
      </section>
    );
  }

  function grow(el: HTMLTextAreaElement): void {
    el.style.height = "auto";
    // An empty field keeps its one-line minimum; the stylesheet caps the height at four lines.
    el.style.height = el.value ? `${el.scrollHeight + 2}px` : "";
  }

  return (
    <section
      className="yui-ask-card yui-settings-card"
      data-kind={frame.kind}
      aria-label={ariaLabel}
    >
      <div className="yui-settings-card__body">
        {isExec ? (
          <>
            <div className="yui-local-card__box">
              <code className="yui-local-card__command">{frame.command ?? ""}</code>
              <span className="yui-local-card__cwd">
                {t("local_access.ask.cwd", { folder: frame.folder_path })}
              </span>
            </div>
            <p className="yui-settings-card__change">{t("local_access.ask.risk_exec")}</p>
            {why && <p className="yui-settings-card__why">{why}</p>}
          </>
        ) : (
          <>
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
          </>
        )}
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
            emit("deny");
          }}
        />
        <small id={hintId} className="yui-settings-card__hint">
          {isExec
            ? t("local_access.ask.note_hint_exec")
            : t("settings_request.enter_hint", { action: deny })}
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
          onClick={() => emit("deny")}
        >
          {deny}
        </button>
        <button
          type="button"
          className="yui-settings-card__button yui-settings-card__allow"
          disabled={pending}
          onClick={() => emit(isExec ? "once" : "allow")}
        >
          {isExec ? t("local_access.ask.run_once") : allow}
        </button>
        {isExec && (
          <>
            <button
              type="button"
              className="yui-settings-card__button"
              data-role="allow-session"
              aria-describedby={scopeNoteId}
              disabled={pending}
              onClick={() => emit("allow")}
            >
              {t("local_access.ask.allow_session")}
            </button>
            <p id={scopeNoteId} className="yui-local-card__scope-note">
              {t("local_access.ask.allow_session_note")}
            </p>
            <div className="yui-local-card__allow-all-row">
              <button
                ref={allowAllOpen}
                type="button"
                className="yui-local-card__allow-all-link"
                disabled={pending}
                onClick={openWarning}
              >
                {t("local_access.ask.allow_all_open")}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
