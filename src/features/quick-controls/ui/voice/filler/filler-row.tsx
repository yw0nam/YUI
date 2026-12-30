/** The thinking-filler row: switch, language, shared-emotion note with Reset, and grouped kind rows. */

import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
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
import type { FillerPreviewController } from "./filler-preview";
import { parseToolLines, serializeToolLines } from "./filler-tool-lines";
import "./filler-row.css";

type FillerSettingsStore = ReturnType<typeof createFillerSettings>;

const LANG_OPTIONS = [
  { value: "ja", label: "日本語" },
  { value: "en", label: "English" },
  { value: "ko", label: "한국어" },
] as const satisfies readonly { value: FillerLang; label: string }[];

const KIND_GROUPS: readonly {
  id: string;
  kinds: readonly { key: FillerTier; cls: string }[];
}[] = [
  {
    id: "wait",
    kinds: [
      { key: "first", cls: "first" },
      { key: "repeat", cls: "repeat" },
      { key: "long_wait", cls: "long-wait" },
      { key: "tool", cls: "tool" },
      { key: "timeout", cls: "timeout" },
      { key: "unreachable", cls: "unreachable" },
    ],
  },
  {
    id: "armchair",
    kinds: [
      { key: "sleep_talk", cls: "sleep-talk" },
      { key: "wake_light", cls: "wake-light" },
      { key: "wake_deep", cls: "wake-deep" },
    ],
  },
  {
    id: "asking",
    kinds: [
      { key: "ask_allow", cls: "ask-allow" },
      { key: "ask_choose", cls: "ask-choose" },
      { key: "ask_allow_interject", cls: "ask-allow-interject" },
      { key: "ask_choose_interject", cls: "ask-choose-interject" },
      { key: "resume", cls: "resume" },
    ],
  },
  {
    id: "threads_quit",
    kinds: [
      { key: "threads_open", cls: "threads-open" },
      { key: "threads_raise", cls: "threads-raise" },
      { key: "quit_confirm", cls: "quit-confirm" },
    ],
  },
];

const ALL_KINDS = KIND_GROUPS.flatMap((group) => group.kinds);

const EMOTION_ORDER: readonly FillerEmotionChoice[] = [
  "none",
  "neutral",
  "happy",
  "sad",
  "relaxed",
  "surprised",
  "curious",
  "thinking",
  "embarrassed",
  "sleepy",
  "angry",
];

// Parse textarea rows line-by-line (trim + remove empty lines).
const parseLines = (value: string): string[] =>
  value
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

function emotionItems(): SelectItem<FillerEmotionChoice>[] {
  return EMOTION_ORDER.map((value) => ({
    value,
    label: t(`filler.emotion.${value}`),
    ...(value === "none" || value === "neutral"
      ? { description: t(`filler.emotion_desc.${value}`) }
      : {}),
  }));
}

function previewPhrase(
  kind: FillerTier,
  pool: FillerPool | null,
  customPool: Partial<FillerPool> | undefined,
  shippedPool: FillerPool | undefined,
): { text: string; isCustom: boolean } {
  if (kind === "tool") {
    const customDefault = customPool?.tool?._default;
    const isCustom = (customDefault?.length ?? 0) > 0;
    const text =
      pool?.tool._default?.[0] ??
      shippedPool?.tool._default?.[0] ??
      customDefault?.[0] ??
      Object.values(pool?.tool ?? {})[0]?.[0] ??
      "";
    return { text, isCustom };
  }
  const customList = customPool?.[kind];
  const isCustom = (customList?.length ?? 0) > 0;
  const text = pool?.[kind][0] ?? customList?.[0] ?? "";
  return { text, isCustom };
}

export interface FillerRowProps {
  settings: FillerSettingsStore;
  getFillerConfig?: () => FillerConfig | undefined;
  preview: FillerPreviewController;
  /** Moves on each open; the textareas are written from the store again. */
  revision: number;
}

export function FillerRow({ settings, getFillerConfig, preview, revision }: FillerRowProps) {
  const state = useSyncExternalStore(settings.subscribe, settings.current);
  const previewState = useSyncExternalStore(preview.subscribe, preview.get);
  const [openKinds, setOpenKinds] = useState<ReadonlySet<FillerTier>>(() => new Set());
  const refs = useRef<Partial<Record<FillerTier, HTMLTextAreaElement | null>>>({});
  const firstSelectRef = useRef<HTMLButtonElement>(null);
  const writtenLanguage = useRef<FillerLang | null>(null);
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
    const shipped: FillerEmotionChoice = fillerConfig?.emotions?.[kind] ?? "none";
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
        if (!open) preview.stop();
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
        {KIND_GROUPS.map((group) => (
          <Fragment key={group.id}>
            <p className="yui-filler__group-head">{t(`filler.group.${group.id}`)}</p>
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
                  playing={previewState.speakingKind === key}
                  note={previewState.note?.kind === key ? previewState.note.kindNote : null}
                  selectRef={key === "first" ? firstSelectRef : undefined}
                  textareaRef={(el) => setRef(key, el)}
                  onToggleOpen={() => toggleKind(key)}
                  onEmotionChange={(choice) => pickEmotion(key, choice)}
                  onTry={() => preview.tryKind(key, phrase.text, requestEmotion)}
                  onTurnOnVoice={() => preview.turnOnVoiceAndTry(key, phrase.text, requestEmotion)}
                  onReconnect={() => preview.reconnectAndTry(key, phrase.text, requestEmotion)}
                  onPhraseInput={() => writePool(key)}
                />
              );
            })}
          </Fragment>
        ))}
      </div>
    </DisclosureRow>
  );
}
