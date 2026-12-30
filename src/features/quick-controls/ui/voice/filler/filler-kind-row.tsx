/** One filler kind row: expandable phrase editor, Try/Stop button, emotion picker, and polite status note. */

import { clsx } from "clsx";
import { type Ref, useRef } from "react";
import type { FillerTier } from "../../../../../config/validators/filler";
import type { FillerEmotionChoice } from "../../../../../settings/voice/filler-emotions";
import { Button } from "../../../../../ui/controls/button/button";
import { Chevron } from "../../../../../ui/controls/disclosure/chevron";
import { Select, type SelectItem } from "../../../../../ui/controls/select";
import { Tip } from "../../../../../ui/controls/tooltip";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { FILL_ICON_ATTRS, PLAY_PATHS, STOP_PATHS } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import type { FillerTryNote } from "./filler-try";
import "./filler-kind-row.css";

const PLAY_GLYPH = { attrs: FILL_ICON_ATTRS, paths: PLAY_PATHS } as const;
const STOP_GLYPH = { attrs: FILL_ICON_ATTRS, paths: STOP_PATHS } as const;

export interface FillerKindRowProps {
  kind: FillerTier;
  cls: string;
  previewText: string;
  isCustomPhrase: boolean;
  emotion: FillerEmotionChoice;
  emotionItems: readonly SelectItem<FillerEmotionChoice>[];
  open: boolean;
  playing: boolean;
  note: FillerTryNote | null;
  selectRef?: Ref<HTMLButtonElement>;
  textareaRef(el: HTMLTextAreaElement | null): void;
  onToggleOpen(): void;
  onEmotionChange(choice: FillerEmotionChoice): void;
  onTry(): void;
  onTurnOnVoice(): void;
  onReconnect(): void;
  onPhraseInput(): void;
}

function noteText(note: FillerTryNote): string {
  switch (note) {
    case "voice_off":
      return t("filler.note.voice_off");
    case "no_voice":
      return t("filler.note.no_voice");
    case "unreachable":
      return t("voice.unreachable_message");
    case "failed":
      return t("filler.note.failed");
    case "plain":
      return t("filler.note.plain");
    case "busy":
      return t("filler.note.busy");
    case "away":
      return t("filler.note.away");
    case "no_answer":
      return t("filler.note.no_answer");
  }
}

export function FillerKindRow({
  kind,
  cls,
  previewText,
  isCustomPhrase,
  emotion,
  emotionItems,
  open,
  playing,
  note,
  selectRef,
  textareaRef,
  onToggleOpen,
  onEmotionChange,
  onTry,
  onTurnOnVoice,
  onReconnect,
  onPhraseInput,
}: FillerKindRowProps) {
  const tryRef = useRef<HTMLButtonElement>(null);
  const label = t(`filler.${kind}_label`);
  const panelId = `yui-filler-panel-${cls}`;
  const actionAria = t(playing ? "filler.stop_aria" : "filler.try_aria", { kind: label });
  const tryLabel = t("filler.try");
  const stopLabel = t("filler.stop");

  function handleAction(run: () => void): void {
    run();
    tryRef.current?.focus();
  }

  return (
    <div className="yui-filler-kind" data-kind-row={kind}>
      <div className="yui-filler-kind__head">
        <button
          type="button"
          className="yui-filler-kind__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggleOpen}
        >
          <Chevron />
          <span className="yui-filler-kind__text">
            <span className="yui-row__label">{label}</span>
            <span className={clsx("yui-filler-kind__preview", isCustomPhrase && "is-custom")}>
              {previewText}
            </span>
          </span>
        </button>
        <div className="yui-filler-kind__controls">
          <Tip text={actionAria}>
            <Button
              ref={tryRef}
              variant="quiet"
              size="sm"
              className={clsx("yui-filler-kind__try", playing && "is-playing")}
              aria-label={actionAria}
              disabled={!playing && previewText === ""}
              onClick={onTry}
            >
              <Glyph {...(playing ? STOP_GLYPH : PLAY_GLYPH)} />
              <span
                className="yui-filler-kind__try-label"
                data-other={playing ? tryLabel : stopLabel}
              >
                <span>{playing ? stopLabel : tryLabel}</span>
              </span>
            </Button>
          </Tip>
          <Select
            ref={selectRef}
            className={clsx("yui-filler-kind__select", emotion === "none" && "is-empty")}
            value={emotion}
            items={emotionItems}
            aria-label={t("filler.emotion_aria", { kind: label })}
            onValueChange={onEmotionChange}
          />
        </div>
      </div>
      <div className="yui-filler-kind__live" role="status">
        {note !== null ? (
          <p
            className={clsx(
              "yui-filler-kind__status",
              (note === "unreachable" || note === "failed") && "is-error",
            )}
          >
            <span>{noteText(note)}</span>
            {note === "voice_off" ? (
              <Button variant="link" onClick={() => handleAction(onTurnOnVoice)}>
                {t("filler.note.turn_on_voice")}
              </Button>
            ) : note === "unreachable" ? (
              <Button variant="link" onClick={() => handleAction(onReconnect)}>
                {t("voice.unreachable_reconnect")}
              </Button>
            ) : null}
          </p>
        ) : null}
      </div>
      <div className="yui-filler-kind__panel" id={panelId} hidden={!open}>
        <textarea
          ref={textareaRef}
          className={`yui-textarea yui-textarea--short yui-filler-${cls}-textarea`}
          spellCheck={false}
          rows={3}
          aria-label={t(`filler.${kind}_aria`)}
          placeholder={t(kind === "tool" ? "filler.tool_sub" : "filler.hint")}
          onInput={onPhraseInput}
        />
      </div>
    </div>
  );
}
