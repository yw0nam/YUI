/** The pronunciation list of the Listening page: the textarea, its edits, and the line that names skipped lines. */

import { clsx } from "clsx";
import { type FormEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { parseReadings } from "../../../../../io/voice/tts/readings";
import type { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import { t } from "../../../../../ui/i18n";
import { registerSearchMatch } from "../../search/settings-search";
import { SectionHead } from "../../sections/section-head/section-head";
import { setValue } from "../../sections/set-value/set-value";
import "./readings-section.css";

type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

// The same example in every language: the Korean bundle carries no Japanese script.
const PLACEHOLDER = "小明=シャオミン\n東雲=しののめ";

export function ReadingsSection({ store }: { store: ReadingsSettingsStore }) {
  const text = useSyncExternalStore(store.subscribe, () => store.current().text);
  const [matched, setMatched] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const entryRef = useRef<HTMLDivElement>(null);
  const { skipped } = parseReadings(text);
  const invalid = skipped.length > 0;

  // The store's text lands in the textarea unless this window is typing in it.
  useLayoutEffect(() => {
    setValue(textareaRef.current, text);
  }, [text]);

  useLayoutEffect(() => {
    const el = entryRef.current;
    return el ? registerSearchMatch(el, setMatched) : undefined;
  }, []);

  function handleInput(event: FormEvent<HTMLTextAreaElement>): void {
    store.setText(event.currentTarget.value);
  }

  return (
    <div className="yui-sec yui-reading">
      <SectionHead title={t("reading.section")} note={t("reading.note")} />
      <div className="yui-group">
        <div
          className={clsx(
            "yui-stack yui-input-row yui-reading__entry",
            invalid && "is-invalid",
            matched && "is-match",
          )}
          ref={entryRef}
        >
          <span className="yui-row__sub">{t("reading.sub")}</span>
          <textarea
            className="yui-textarea yui-textarea--short"
            spellCheck={false}
            rows={4}
            aria-label={t("reading.aria")}
            placeholder={PLACEHOLDER}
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
      </div>
      <p className="yui-sec__foot">{t("reading.foot")}</p>
    </div>
  );
}
