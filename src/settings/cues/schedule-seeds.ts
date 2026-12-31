/** Default schedule cues seeded per locale on a first run, before the user edits the list. */

import type { CueLocale } from "./cue-list-settings";
import type { ScheduledCue } from "./schedule-settings";

export const SCHEDULE_CUE_SEEDS: Record<CueLocale, ScheduledCue[]> = {
  ko: [
    {
      id: "morning",
      label: "아침",
      context: "",
      time: "09:00",
      enabled: true,
    },
    {
      id: "lunch",
      label: "점심",
      context: "",
      time: "12:00",
      enabled: true,
    },
    {
      id: "evening",
      label: "저녁",
      context: "",
      time: "18:00",
      enabled: true,
    },
    {
      id: "late_night",
      label: "심야",
      context: "",
      time: "23:00",
      enabled: true,
    },
  ],
  en: [
    {
      id: "morning",
      label: "Morning",
      context: "",
      time: "09:00",
      enabled: true,
    },
    {
      id: "lunch",
      label: "Lunch",
      context: "",
      time: "12:00",
      enabled: true,
    },
    {
      id: "evening",
      label: "Evening",
      context: "",
      time: "18:00",
      enabled: true,
    },
    {
      id: "late_night",
      label: "Late night",
      context: "",
      time: "23:00",
      enabled: true,
    },
  ],
  ja: [
    {
      id: "morning",
      label: "朝",
      context: "",
      time: "09:00",
      enabled: true,
    },
    {
      id: "lunch",
      label: "昼",
      context: "",
      time: "12:00",
      enabled: true,
    },
    {
      id: "evening",
      label: "夕方",
      context: "",
      time: "18:00",
      enabled: true,
    },
    {
      id: "late_night",
      label: "深夜",
      context: "",
      time: "23:00",
      enabled: true,
    },
  ],
};
