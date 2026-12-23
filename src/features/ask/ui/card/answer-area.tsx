/** One question's answer area: toggling numbered choices, a growing field with its Enter hint under it, and an optional send button. */

import "../../../../ui/controls/answer-area/answer-area.css";
import clsx from "clsx";
import {
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AskQuestion, QuestionAnswer } from "../../../../contract";
import { Button } from "../../../../ui/controls/button/button";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHECK_PATHS, GLYPH_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";
import { isImeComposing } from "../../../../ui/ime/is-ime-composing";

/** The field grows with its text up to this height, then scrolls. */
const FIELD_MAX_PX = 200;

export interface AnswerAreaHandle {
  /** Toggles the choice at `index`, as its number key does. */
  pick(index: number): void;
  /** Sends what is picked and typed, as Send does; nothing while there is nothing to send. */
  send(): void;
  /** Returns the current answer when this question has input, else null. */
  readAnswer(): QuestionAnswer | null;
  /** Whether any picked choice carries danger tone. */
  isDanger(): boolean;
}

interface AnswerAreaProps {
  question: AskQuestion;
  /** The id of the prompt heading the area, which may sit outside it. */
  promptId: string;
  /** The last send's error, shown until the next send. */
  error: string | null;
  /** A send is in flight; send stays disabled until it settles. */
  sending: boolean;
  /** Omits the per-question send button when a parent card owns batch Send. */
  hideSend?: boolean;
  /** Fires synchronously before paint when input presence changes. */
  onReadyChange?(ready: boolean): void;
  /** Fires synchronously before paint when danger pick state changes. */
  onDangerChange?(danger: boolean): void;
  onSend(answer: QuestionAnswer): void;
  handle?: Ref<AnswerAreaHandle>;
}

export function AnswerArea({
  question,
  promptId,
  error,
  sending,
  hideSend = false,
  onReadyChange,
  onDangerChange,
  onSend,
  handle,
}: AnswerAreaProps) {
  const id = useId();
  const [picks, setPicks] = useState<string[]>([]);
  // The field owns its text; the area keeps only whether it holds any.
  const [typed, setTyped] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const latestReady = useRef(onReadyChange);
  const latestDanger = useRef(onDangerChange);

  const picked = question.choices.filter((choice) => picks.includes(choice.id));
  const hasInput = picked.length > 0 || (question.text && typed);
  const ready = !sending && hasInput;
  const danger = picked.some((choice) => choice.tone === "danger");

  function grow(): void {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    // An empty field's scrollHeight counts the lines its placeholder wraps to; it keeps its one-line minimum.
    if (!el.value) {
      el.style.height = "";
      return;
    }
    el.style.height = `${Math.min(el.scrollHeight + 2, FIELD_MAX_PX)}px`;
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: the field sizes once laid out, on mount.
  useEffect(() => {
    const frame = requestAnimationFrame(grow);
    return () => cancelAnimationFrame(frame);
  }, []);

  function pick(index: number): void {
    const choice = question.choices[index];
    if (!choice) return;
    setPicks((now) =>
      now.includes(choice.id)
        ? now.filter((p) => p !== choice.id)
        : question.multiple
          ? [...now, choice.id]
          : [choice.id],
    );
  }

  function readAnswer(): QuestionAnswer | null {
    if (!hasInput) return null;
    const text = question.text ? (field.current?.value.trim() ?? "") : "";
    return {
      ...(picked.length
        ? question.multiple
          ? { choices: picked.map((choice) => choice.id) }
          : { choice: picked[0]!.id }
        : {}),
      ...(text ? { text } : {}),
    };
  }

  function submit(): void {
    if (sending) return;
    const answer = readAnswer();
    if (!answer) return;
    onSend(answer);
  }

  useImperativeHandle(handle, () => ({
    pick,
    send: submit,
    readAnswer,
    isDanger: () => danger,
  }));

  useLayoutEffect(() => {
    latestReady.current = onReadyChange;
    latestDanger.current = onDangerChange;
  });
  useLayoutEffect(() => {
    latestReady.current?.(hasInput);
  }, [hasInput]);
  useLayoutEffect(() => {
    latestDanger.current?.(danger);
  }, [danger]);

  const label =
    picked.length > 1
      ? t("ask.send_count", { n: picked.length })
      : (picked[0]?.label ?? t("ask.send"));

  return (
    <section className="yui-answer" aria-labelledby={promptId}>
      {question.multiple && (
        <small id={`${id}-multiple`} className="yui-answer__multiple">
          {t("ask.choose_multiple")}
        </small>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a flex column of choice rows; a fieldset brings its own border and padding */}
      <div
        className="yui-answer__choices"
        role="group"
        aria-labelledby={promptId}
        aria-describedby={question.multiple ? `${id}-multiple` : undefined}
        hidden={question.choices.length === 0}
      >
        {question.choices.map((choice, i) => (
          <button
            key={choice.id}
            type="button"
            className={clsx(choice.tone === "danger" && "is-danger") || undefined}
            aria-pressed={picks.includes(choice.id)}
            onClick={() => pick(i)}
          >
            <kbd>{i + 1}</kbd>
            {choice.label}
            {question.multiple && (
              <Glyph
                attrs={{ ...GLYPH_ATTRS, className: "yui-threads-glyph yui-answer__check" }}
                paths={CHECK_PATHS}
              />
            )}
          </button>
        ))}
      </div>
      {(question.text || !hideSend) && (
        <div className="yui-answer__composer">
          {question.text && (
            <textarea
              ref={field}
              rows={1}
              placeholder={question.placeholder ?? ""}
              aria-label={t("ask.reply_aria")}
              aria-describedby={`${id}-hint`}
              onInput={(e) => {
                setTyped(e.currentTarget.value.trim() !== "");
                grow();
              }}
              onKeyDown={(e) => {
                const native = e.nativeEvent;
                if (e.key !== "Enter" || e.shiftKey || isImeComposing(native)) return;
                e.preventDefault();
                submit();
              }}
            />
          )}
          {!hideSend && (
            <Button
              variant={danger ? "danger" : "primary"}
              className="yui-answer__send"
              disabled={!ready}
              onClick={submit}
            >
              {label}
            </Button>
          )}
        </div>
      )}
      {question.text && (
        <small id={`${id}-hint`} className="yui-answer__hint">
          {t("ask.send_hint")}
        </small>
      )}
      {error && (
        <p className="yui-answer__error" role="alert">
          {t("ask.send_failed", { error })}
        </p>
      )}
    </section>
  );
}
