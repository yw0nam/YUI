/** Default proactive cues seeded per locale on a first run, before the user edits the list. */

import type { CueLocale } from "./cue-list-settings";
import type { ProactiveCue } from "./proactive-settings";

export const PROACTIVE_CUE_SEEDS: Record<CueLocale, ProactiveCue[]> = {
  ko: [
    {
      id: "short_break",
      label: "잠깐 환기",
      context: "",
      idle_min: 5,
      enabled: true,
    },
    {
      id: "mid_check",
      label: "슬슬 체크",
      context: "",
      idle_min: 10,
      enabled: true,
    },
    {
      id: "long_focus",
      label: "오래 집중",
      context: "",
      idle_min: 30,
      enabled: true,
    },
  ],
  en: [
    {
      id: "short_break",
      label: "Quick break",
      context: "",
      idle_min: 5,
      enabled: true,
    },
    {
      id: "mid_check",
      label: "Check-in",
      context: "",
      idle_min: 10,
      enabled: true,
    },
    {
      id: "long_focus",
      label: "Long focus",
      context: "",
      idle_min: 30,
      enabled: true,
    },
  ],
  ja: [
    {
      id: "short_break",
      label: "ひと息",
      context: "",
      idle_min: 5,
      enabled: true,
    },
    {
      id: "mid_check",
      label: "そろそろチェック",
      context: "",
      idle_min: 10,
      enabled: true,
    },
    {
      id: "long_focus",
      label: "長時間集中",
      context: "",
      idle_min: 30,
      enabled: true,
    },
  ],
};
