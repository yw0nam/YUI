/** The pronunciation list row: its entry count at rest, and the textarea with skipped-line errors when opened. */

import { clsx } from "clsx";
import { type FormEvent, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { parseReadings } from "../../../../../io/voice/tts/readings";
import type { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";
import "./readings-section.css";

type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

export function ReadingsRow({ store }: { store: ReadingsSettingsStore }) {
  const text = useSyncExternalStore(store.subscribe, () => store.current().text);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { pairs, skipped } = parseReadings(text);
  const invalid = skipped.length > 0;
  const value = pairs.length === 0 ? t("reading.none") : t("reading.count", { n: pairs.length });

  // The store's text lands in the textarea unless this window is typing in it.
  useLayoutEffect(() => {
    setValue(textareaRef.current, text);
  }, [text]);

  function handleInput(event: FormEvent<HTMLTextAreaElement>): void {
    store.setText(event.currentTarget.value);
  }

  return (
    <DisclosureRow className="yui-reading" label={t("reading.section")} value={value}>
      <div className={clsx("yui-stack yui-input-row yui-reading__entry", invalid && "is-invalid")}>
        <textarea
          className="yui-textarea yui-textarea--short"
          spellCheck={false}
          rows={4}
          aria-label={t("reading.aria")}
          placeholder={t("reading.placeholder")}
          ref={textareaRef}
          onInput={handleInput}
        />
        <p className="yui-input-row__error yui-reading__skipped" role="status">
          {skipped.length === 0
            ? ""
            : t(skipped.length === 1 ? "reading.skipped" : "reading.skipped_many", {
                lines: skipped.join(", "),
              })}
        </p>
      </div>
    </DisclosureRow>
  );
}
