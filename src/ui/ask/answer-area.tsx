/** An Ask card's answer area: toggling numbered choices, a growing field with its Enter hint under it, and a send button named after what it sends. */

import "./answer-area.css";
import clsx from "clsx";
import { type Ref, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import type { Ask, AskAnswer } from "../../contract";
import { Glyph } from "../glyph/glyph";
import { CHECK_PATHS, GLYPH_ATTRS } from "../glyph/glyph-markup";
import { t } from "../i18n";
import { isImeComposing } from "../ime/is-ime-composing";

/** The field grows with its text up to this height, then scrolls. */
const FIELD_MAX_PX = 200;
export interface AnswerAreaHandle {
  /** Toggles the choice at `index`, as its number key does. */
  pick(index: number): void;
  /** Sends what is picked and typed, as Send does; nothing while there is nothing to send. */
  send(): void;
}

interface AnswerAreaProps {
  ask: Ask;
  /** The id of the prompt heading the area, which may sit outside it. */
  promptId: string;
  /** The last send's error, shown until the next send. */
  error: string | null;
  /** A send is in flight; send stays disabled until it settles. */
  sending: boolean;
  onSend(answer: AskAnswer): void;
  handle?: Ref<AnswerAreaHandle>;
}

export function AnswerArea({ ask, promptId, error, sending, onSend, handle }: AnswerAreaProps) {
  const id = useId();
  const [picks, setPicks] = useState<string[]>([]);
  // The field owns its text; the area keeps only whether it holds any.
  const [typed, setTyped] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const picked = ask.choices.filter((choice) => picks.includes(choice.id));
  const ready = !sending && (picked.length > 0 || (ask.text && typed));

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
    const choice = ask.choices[index];
    if (!choice) return;
    setPicks((now) =>
      now.includes(choice.id)
        ? now.filter((p) => p !== choice.id)
        : ask.multiple
          ? [...now, choice.id]
          : [choice.id],
    );
  }

  function submit(): void {
    if (!ready) return;
    const text = ask.text ? (field.current?.value.trim() ?? "") : "";
    onSend({
      ...(picked.length
        ? ask.multiple
          ? { choices: picked.map((choice) => choice.id) }
          : { choice: picked[0]!.id }
        : {}),
      ...(text ? { text } : {}),
    });
  }

  useImperativeHandle(handle, () => ({ pick, send: submit }));

  const label =
    picked.length > 1
      ? t("ask.send_count", { n: picked.length })
      : (picked[0]?.label ?? t("ask.send"));
  const danger = picked.some((choice) => choice.tone === "danger");

  return (
    <section className="yui-answer" aria-labelledby={promptId}>
      {ask.multiple && (
        <small id={`${id}-multiple`} className="yui-answer__multiple">
          {t("ask.choose_multiple")}
        </small>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a flex column of choice rows; a fieldset brings its own border and padding */}
      <div
        className="yui-answer__choices"
        role="group"
        aria-labelledby={promptId}
        aria-describedby={ask.multiple ? `${id}-multiple` : undefined}
        hidden={ask.choices.length === 0}
      >
        {ask.choices.map((choice, i) => (
          <button
            key={choice.id}
            type="button"
            className={clsx(choice.tone === "danger" && "is-danger") || undefined}
            aria-pressed={picks.includes(choice.id)}
            onClick={() => pick(i)}
          >
            <kbd>{i + 1}</kbd>
            {choice.label}
            {ask.multiple && (
              <Glyph
                attrs={{ ...GLYPH_ATTRS, className: "yui-threads-glyph yui-answer__check" }}
                paths={CHECK_PATHS}
              />
            )}
          </button>
        ))}
      </div>
      <div className="yui-answer__composer">
        {ask.text && (
          <textarea
            ref={field}
            rows={1}
            placeholder={ask.placeholder ?? ""}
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
        <button
          type="button"
          className={clsx("yui-answer__send", danger && "is-danger")}
          disabled={!ready}
          onClick={submit}
        >
          {label}
        </button>
      </div>
      {ask.text && (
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
