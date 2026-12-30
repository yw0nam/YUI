/** The thinking-filler row: switch, language, shared-emotion note with Reset, and grouped kind rows. */

import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  FillerConfig,
  FillerLang,
  FillerPool,
  FillerTier,
} from "../../../../../config/validators/filler";
import { effectiveFillerPool } from "../../../../../io/voice/filler/filler-pool";
import {
  effectiveFillerEmotion,
  type FillerEmotionChoice,
} from "../../../../../settings/voice/filler-emotions";
import type { createFillerSettings } from "../../../../../settings/voice/filler-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment";
import type { SelectItem } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";
import { FillerKindRow } from "./filler-kind-row";
import { ALL_KINDS, EMOTION_ORDER, KIND_GROUPS, parseLines, previewPhrase } from "./filler-kinds";
import { parseToolLines, serializeToolLines } from "./filler-tool-lines";
import type { FillerTryController } from "./filler-try";
import "./filler-row.css";

type FillerSettingsStore = ReturnType<typeof createFillerSettings>;

const LANG_OPTIONS = [
  { value: "ja", label: "日本語" },
  { value: "en", label: "English" },
  { value: "ko", label: "한국어" },
] as const satisfies readonly { value: FillerLang; label: string }[];

function emotionItems(): SelectItem<FillerEmotionChoice>[] {
  return EMOTION_ORDER.map((value) => ({
    value,
    label: t(`filler.emotion.${value}`),
    ...(value === "none" || value === "neutral"
      ? { description: t(`filler.emotion_desc.${value}`) }
      : {}),
  }));
}

export interface FillerRowProps {
  settings: FillerSettingsStore;
  getFillerConfig?: () => FillerConfig | undefined;
  fillerTry: FillerTryController;
  /** Moves on each open; the textareas are written from the store again. */
  revision: number;
}

export function FillerRow({ settings, getFillerConfig, fillerTry, revision }: FillerRowProps) {
  const state = useSyncExternalStore(settings.subscribe, settings.current);
  const tryState = useSyncExternalStore(fillerTry.subscribe, fillerTry.get);
  const [openKinds, setOpenKinds] = useState<ReadonlySet<FillerTier>>(() => new Set());
  const refs = useRef<Partial<Record<FillerTier, HTMLTextAreaElement | null>>>({});
  const firstSelectRef = useRef<HTMLButtonElement>(null);
  const writtenLanguage = useRef<FillerLang | null>(null);
  const groupIdBase = useId();
  const setRef = (key: FillerTier, el: HTMLTextAreaElement | null): void => {
    refs.current[key] = el;
  };

  // A language change writes every field, so a focused one cannot save the old language's text into the new pool.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an open writes them again
  useLayoutEffect(() => {
    const pool = state.customPools[state.language];
    const languageChanged = writtenLanguage.current !== state.language;
    writtenLanguage.current = state.language;
    for (const { key } of ALL_KINDS) {
      const el = refs.current[key];
      if (!el) continue;
      const text =
        key === "tool" ? serializeToolLines(pool?.tool ?? {}) : (pool?.[key] ?? []).join("\n");
      if (languageChanged) el.value = text;
      else setValue(el, text);
    }
  }, [state, revision]);

  const fillerConfig = getFillerConfig?.();
  // Try and previews stay available while fillers are off, so resolve the pool as enabled.
  const effectivePool = fillerConfig
    ? effectiveFillerPool({ ...state, enabled: true }, fillerConfig)
    : null;
  const customPool = state.customPools[state.language];
  const shippedPool = fillerConfig?.pools[state.language];
  const items = emotionItems();
  const hasCustomEmotions = Object.keys(state.customEmotions).length > 0;

  function writePool(key: FillerTier): void {
    const text = refs.current[key]?.value ?? "";
    const kinds: Partial<FillerPool> = {};
    if (key === "tool") kinds.tool = parseToolLines(text);
    else kinds[key] = parseLines(text);
    settings.setCustomPool(settings.current().language, kinds);
  }

  function toggleKind(kind: FillerTier): void {
    setOpenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  function pickEmotion(kind: FillerTier, choice: FillerEmotionChoice): void {
    const shipped: FillerEmotionChoice =
      effectiveFillerEmotion({}, fillerConfig ?? {}, kind) ?? "none";
    settings.setCustomEmotion(kind, choice === shipped ? null : choice);
  }

  function resetEmotions(): void {
    settings.resetEmotions();
    firstSelectRef.current?.focus();
  }

  return (
    <DisclosureRow
      className="yui-filler"
      label={t("filler.enable_label")}
      onToggle={(open) => {
        if (!open) fillerTry.stop();
      }}
      switch={{
        className: "yui-filler-switch",
        checked: state.enabled,
        onCheckedChange: (next) => settings.setEnabled(next),
      }}
    >
      <div className="yui-filler__body">
        <Row label={t("filler.lang_label")}>
          <Segment
            className="yui-filler-lang-seg"
            options={LANG_OPTIONS}
            value={state.language}
            label={t("filler.lang_aria")}
            onValueChange={(language) => settings.setLanguage(language)}
          />
        </Row>
        <div className="yui-filler__lang-note">
          <span>{t("filler.emotions_all_langs")}</span>
          {hasCustomEmotions ? (
            <Button variant="link" onClick={resetEmotions}>
              {t("filler.reset_emotions")}
            </Button>
          ) : null}
        </div>
        {KIND_GROUPS.map((group) => {
          const headingId = `${groupIdBase}-${group.id}`;
          return (
            <section key={group.id} className="yui-filler__group" aria-labelledby={headingId}>
              <h3 id={headingId} className="yui-filler__group-head">
                {t(`filler.group.${group.id}`)}
              </h3>
              {group.kinds.map(({ key, cls }) => {
                const effective = effectiveFillerEmotion(
                  state.customEmotions,
                  fillerConfig ?? {},
                  key,
                );
                const emotion: FillerEmotionChoice = effective ?? "none";
                const phrase = previewPhrase(key, effectivePool, customPool, shippedPool);
                const requestEmotion = effective ?? null;
                return (
                  <FillerKindRow
                    key={key}
                    kind={key}
                    cls={cls}
                    previewText={phrase.text}
                    isCustomPhrase={phrase.isCustom}
                    emotion={emotion}
                    emotionItems={items}
                    open={openKinds.has(key)}
                    playing={tryState.speakingKind === key}
                    note={tryState.note?.kind === key ? tryState.note.kindNote : null}
                    selectRef={key === "first" ? firstSelectRef : undefined}
                    textareaRef={(el) => setRef(key, el)}
                    onToggleOpen={() => toggleKind(key)}
                    onEmotionChange={(choice) => pickEmotion(key, choice)}
                    onTry={() => fillerTry.tryKind(key, phrase.text, requestEmotion)}
                    onTurnOnVoice={() =>
                      fillerTry.turnOnVoiceAndTry(key, phrase.text, requestEmotion)
                    }
                    onReconnect={() => fillerTry.reconnectAndTry(key, phrase.text, requestEmotion)}
                    onPhraseInput={() => writePool(key)}
                  />
                );
              })}
            </section>
          );
        })}
      </div>
    </DisclosureRow>
  );
}
