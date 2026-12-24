/** A Settings request's card in the Ask window: Deny or Allow on one click, a checkbox per change when there are several, and an optional note; its owner decides when it closes. */

import "./settings-request-card.css";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { oneLine } from "../../../../io/chat/one-line";
import type {
  SettingsRequestDecision,
  SettingsRequestFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";
import { NoteField, type NoteFieldHandle } from "../card/note-field";
import { changeLine, whyLine } from "./change-lines";

/** The request's title for the Ask window's head. */
export const settingsRequestTitle = (frame: SettingsRequestFrame): string =>
  t("settings_request.title", { name: oneLine(frame.name) });

interface SettingsRequestCardProps {
  frame: SettingsRequestFrame;
  onDecision(decision: SettingsRequestDecision): void;
}

export function SettingsRequestCard({ frame, onDecision }: SettingsRequestCardProps) {
  const hintId = useId();
  const [checks, setChecks] = useState(() => frame.changes.map(() => false));
  const [noteOpen, setNoteOpen] = useState(false);
  const noteField = useRef<NoteFieldHandle>(null);
  const several = frame.changes.length > 1;
  const name = oneLine(frame.name);
  const why = whyLine(frame.why);

  // What Allow sends now, and whether a change is checked; one change has no checkbox, so Enter sends Deny for it.
  const paths = several
    ? frame.changes.filter((_, i) => checks[i]).map((change) => change.path)
    : [frame.changes[0]!.path];
  const checked = several && paths.length > 0;
  const deny = t("settings_request.deny");
  const allow = checked
    ? t("settings_request.allow_count", { n: paths.length })
    : t("settings_request.allow");

  function emit(allowed: string[]): void {
    const note = noteField.current?.text() ?? "";
    const decision = {
      type: "settings_request" as const,
      request_id: frame.request_id,
      allow: allowed,
    };
    onDecision(note ? { ...decision, note } : decision);
  }

  return (
    <section className="yui-ask-card yui-settings-card" aria-label={t("settings_request.label")}>
      <div className="yui-settings-card__body">
        {several ? (
          // biome-ignore lint/a11y/useSemanticElements: a flex column of change rows; a fieldset brings its own border and padding
          <div
            className="yui-settings-card__list"
            role="group"
            aria-label={t("settings_request.changes_aria")}
          >
            {frame.changes.map((change, i) => (
              <label key={change.path} className="yui-settings-card__item">
                <input
                  type="checkbox"
                  className="yui-settings-card__check"
                  checked={checks[i] ?? false}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setChecks((now) => now.map((c, j) => (j === i ? on : c)));
                  }}
                />
                <span>{changeLine(change)}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="yui-ask-card__fact yui-settings-card__change">
            {changeLine(frame.changes[0]!)}
          </p>
        )}
        {why && <p className="yui-settings-card__why">{why}</p>}
        <p className="yui-settings-card__shared">{t("settings_request.shared")}</p>
      </div>
      <NoteField
        name={name}
        open={noteOpen}
        hintId={hintId}
        hint={checked ? t("settings_request.enter_allows") : undefined}
        onEnter={() => emit(checked ? paths : [])}
        handle={noteField}
      />
      <div className="yui-ask-card__actions">
        <Button onClick={() => emit([])}>{deny}</Button>
        <Button variant="outline" disabled={paths.length === 0} onClick={() => emit(paths)}>
          {allow}
        </Button>
        <Button
          variant="link"
          hidden={noteOpen}
          onClick={() => {
            flushSync(() => setNoteOpen(true));
            noteField.current?.focus();
          }}
        >
          {t("settings_request.add_note")}
        </Button>
      </div>
    </section>
  );
}
