/** The note field an Ask request card opens beside its answers: it grows to four lines, is capped at 200 code points, and Enter sends. */

import { type Ref, useImperativeHandle, useRef } from "react";
import { NOTE_MAX } from "../../../../io/chat/tools/run/settings-request-frame";
import { t } from "../../../../ui/i18n";
import { isImeComposing } from "../../../../ui/ime/is-ime-composing";

export interface NoteFieldHandle {
  /** Moves focus into the field when Add a note opens it. */
  focus(): void;
  /** What the user typed, trimmed. */
  text(): string;
}

interface NoteFieldProps {
  /** The sender's name, for the field's accessible name. */
  name: string;
  /** Whether Add a note has opened the field. */
  open: boolean;
  /** The hint's id, which describes the field while a hint shows. */
  hintId: string;
  /** The line under the field; omitted, nothing shows. */
  hint?: string;
  onEnter(): void;
  handle?: Ref<NoteFieldHandle>;
}

export function NoteField({ name, open, hintId, hint, onEnter, handle }: NoteFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(handle, () => ({
    focus: () => field.current?.focus(),
    text: () => field.current?.value.trim() ?? "",
  }));

  return (
    <div className="yui-settings-card__note" hidden={!open}>
      <textarea
        ref={field}
        className="yui-settings-card__field"
        rows={1}
        defaultValue=""
        placeholder={t("settings_request.note_placeholder")}
        aria-label={t("settings_request.note_aria", { name })}
        aria-describedby={hint ? hintId : undefined}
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
          onEnter();
        }}
      />
      {hint && (
        <small id={hintId} className="yui-settings-card__hint">
          {hint}
        </small>
      )}
    </div>
  );
}

function grow(el: HTMLTextAreaElement): void {
  el.style.height = "auto";
  // An empty field keeps its one-line minimum; the stylesheet caps the height at four lines.
  el.style.height = el.value ? `${el.scrollHeight + 2}px` : "";
}
