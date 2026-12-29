/** The thinking-filler row: its switch at rest, and the language segment and seventeen phrase pools when opened. */

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { FillerLang } from "../../../../../config/validators/filler";
import type { createFillerSettings } from "../../../../../settings/voice/filler-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";
import { parseToolLines, serializeToolLines } from "./filler-tool-lines";
import "./filler-row.css";

type FillerSettingsStore = ReturnType<typeof createFillerSettings>;
type PoolField = (typeof FIELDS)[number];

const LANG_OPTIONS = [
  { value: "ja", label: "日本語" },
  { value: "en", label: "English" },
  { value: "ko", label: "한국어" },
] as const satisfies readonly { value: FillerLang; label: string }[];

/** The seventeen textareas in the store's pool order, named after their moment. */
const FIELDS = [
  { key: "first", cls: "first" },
  { key: "sleep_talk", cls: "sleep-talk" },
  { key: "wake_light", cls: "wake-light" },
  { key: "wake_deep", cls: "wake-deep" },
  { key: "repeat", cls: "repeat" },
  { key: "long_wait", cls: "long-wait" },
  { key: "timeout", cls: "timeout" },
  { key: "unreachable", cls: "unreachable" },
  { key: "threads_open", cls: "threads-open" },
  { key: "threads_raise", cls: "threads-raise" },
  { key: "ask_allow", cls: "ask-allow" },
  { key: "ask_choose", cls: "ask-choose" },
  { key: "ask_allow_interject", cls: "ask-allow-interject" },
  { key: "ask_choose_interject", cls: "ask-choose-interject" },
  { key: "resume", cls: "resume" },
  { key: "quit_confirm", cls: "quit-confirm" },
  { key: "tool", cls: "tool" },
] as const;

// Parse textarea rows line-by-line (trim + remove empty lines).
const parseLines = (value: string): string[] =>
  value
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

function Field({
  field,
  setRef,
}: {
  field: PoolField;
  setRef: (key: PoolField["key"], el: HTMLTextAreaElement | null) => void;
}) {
  return (
    <div className="yui-stack">
      <span className="yui-row__label">{t(`filler.${field.key}_label`)}</span>
      <textarea
        ref={(el) => setRef(field.key, el)}
        className={`yui-textarea yui-textarea--short yui-filler-${field.cls}-textarea`}
        spellCheck={false}
        rows={3}
        aria-label={t(`filler.${field.key}_aria`)}
        placeholder={t(field.key === "tool" ? "filler.tool_sub" : "filler.hint")}
      />
    </div>
  );
}

export function FillerRow({
  settings,
  revision,
}: {
  settings: FillerSettingsStore;
  /** Moves on each open; the textareas are written from the store again. */
  revision: number;
}) {
  const state = useSyncExternalStore(settings.subscribe, settings.current);
  const refs = useRef<Partial<Record<PoolField["key"], HTMLTextAreaElement | null>>>({});
  const writtenLanguage = useRef<FillerLang | null>(null);
  const setRef = (key: PoolField["key"], el: HTMLTextAreaElement | null): void => {
    refs.current[key] = el;
  };

  // A language change writes every field, so a focused one cannot save the old language's text into the new pool.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an open writes them again
  useLayoutEffect(() => {
    const pool = state.customPools[state.language];
    const languageChanged = writtenLanguage.current !== state.language;
    writtenLanguage.current = state.language;
    for (const { key } of FIELDS) {
      const el = refs.current[key];
      if (!el) continue;
      const text =
        key === "tool" ? serializeToolLines(pool?.tool ?? {}) : (pool?.[key] ?? []).join("\n");
      if (languageChanged) el.value = text;
      else setValue(el, text);
    }
  }, [state, revision]);

  // When editing any one field, write every field's current value together so none clobbers another.
  function writePool(): void {
    const value = (key: PoolField["key"]): string => refs.current[key]?.value ?? "";
    settings.setCustomPool(settings.current().language, {
      first: parseLines(value("first")),
      sleep_talk: parseLines(value("sleep_talk")),
      wake_light: parseLines(value("wake_light")),
      wake_deep: parseLines(value("wake_deep")),
      repeat: parseLines(value("repeat")),
      long_wait: parseLines(value("long_wait")),
      timeout: parseLines(value("timeout")),
      unreachable: parseLines(value("unreachable")),
      threads_open: parseLines(value("threads_open")),
      threads_raise: parseLines(value("threads_raise")),
      ask_allow: parseLines(value("ask_allow")),
      ask_choose: parseLines(value("ask_choose")),
      ask_allow_interject: parseLines(value("ask_allow_interject")),
      ask_choose_interject: parseLines(value("ask_choose_interject")),
      resume: parseLines(value("resume")),
      quit_confirm: parseLines(value("quit_confirm")),
      tool: parseToolLines(value("tool")),
    });
  }

  return (
    <DisclosureRow
      className="yui-filler"
      label={t("filler.enable_label")}
      switch={{
        className: "yui-filler-switch",
        checked: state.enabled,
        onCheckedChange: (next) => settings.setEnabled(next),
      }}
    >
      <div
        className="yui-filler__body"
        onInput={(event) => {
          // The segment's hidden radio inputs bubble input; only the pool textareas edit the pool.
          if (event.target instanceof HTMLTextAreaElement) writePool();
        }}
      >
        <Row label={t("filler.lang_label")}>
          <Segment
            className="yui-filler-lang-seg"
            options={LANG_OPTIONS}
            value={state.language}
            label={t("filler.lang_aria")}
            onValueChange={(language) => settings.setLanguage(language)}
          />
        </Row>
        {FIELDS.map((field) => (
          <Field key={field.key} field={field} setRef={setRef} />
        ))}
      </div>
    </DisclosureRow>
  );
}
