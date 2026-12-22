/** The Voice page's thinking-filler section: the enable switch, the language segment and the fourteen phrase-pool textareas. */

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { FillerLang } from "../../../../../config/validators/filler";
import type { createFillerSettings } from "../../../../../settings/voice/filler-settings";
import { Disclosure } from "../../../../../ui/controls/disclosure";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment";
import { Switch } from "../../../../../ui/controls/switch";
import { t } from "../../../../../ui/i18n";
import { SectionHead } from "../../sections/section-head/section-head";
import { setValue } from "../../sections/set-value/set-value";
import { parseToolLines, serializeToolLines } from "./filler-tool-lines";

type FillerSettingsStore = ReturnType<typeof createFillerSettings>;
type PoolField = (typeof FIELDS)[number];

const LANG_OPTIONS = [
  { value: "ja", label: "日本語" },
  { value: "en", label: "English" },
  { value: "ko", label: "한국어" },
] as const satisfies readonly { value: FillerLang; label: string }[];

/** The fourteen textareas in the store's pool order: the first two sit in the group, the rest fold. */
const FIELDS = [
  { key: "first", cls: "first" },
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
      <span className="yui-row__sub">{t(`filler.${field.key}_sub`)}</span>
      <textarea
        ref={(el) => setRef(field.key, el)}
        className={`yui-textarea yui-textarea--short yui-filler-${field.cls}-textarea`}
        spellCheck={false}
        rows={3}
        aria-label={t(`filler.${field.key}_aria`)}
      />
    </div>
  );
}

export function FillerSection({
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

  const fields = (list: readonly PoolField[]) =>
    list.map((field) => <Field key={field.key} field={field} setRef={setRef} />);
  return (
    <div
      className="yui-sec yui-filler"
      onInput={(event) => {
        // The segment's hidden radio inputs bubble input; only the pool textareas edit the pool.
        if (event.target instanceof HTMLTextAreaElement) writePool();
      }}
    >
      <SectionHead title={t("filler.section")} note={t("filler.enable_sub")}>
        <Switch
          className="yui-filler-switch"
          checked={state.enabled}
          label={t("filler.enable_label")}
          onCheckedChange={(next) => settings.setEnabled(next)}
        />
      </SectionHead>
      <div className="yui-group">
        <Row label={t("filler.lang_label")} sub={t("filler.lang_sub")}>
          <Segment
            className="yui-filler-lang-seg"
            options={LANG_OPTIONS}
            value={state.language}
            label={t("filler.lang_aria")}
            onValueChange={(language) => settings.setLanguage(language)}
          />
        </Row>
        {fields(FIELDS.slice(0, 2))}
      </div>
      <p className="yui-sec__foot">{t("filler.hint")}</p>
      <Disclosure label={t("filler.more")}>
        <div className="yui-group">{fields(FIELDS.slice(2))}</div>
      </Disclosure>
    </div>
  );
}
