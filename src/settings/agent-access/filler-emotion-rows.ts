/** Filler emotion rows for the agent's settings document, one per kind of filler line. */

import type { FillerConfig, FillerTier } from "../../config/validators/filler";
import {
  effectiveFillerEmotion,
  FILLER_TIERS,
  type FillerEmotionChoice,
  isFillerEmotionChoice,
} from "../voice/filler-emotions";
import { createFillerSettings } from "../voice/filler-settings";
import type { SettingRow } from "./rows";

const DEFAULT_NOTE =
  'reads as the emotion in use; null goes back to the default; the value holds for every language; "none" is no emotion';

export function fillerEmotionRows(getEmotions: () => FillerConfig["emotions"]): SettingRow[] {
  return FILLER_TIERS.map((kind: FillerTier, index) => ({
    path: `voice.filler.emotions.${kind}`,
    store: "fillerSettings",
    field: ["customEmotions", kind],
    scope: "char",
    access: "direct",
    labelKey: `filler.${kind}_label`,
    type: "FillerEmotion | null",
    nullable: true,
    writeUnchanged: true,
    ...(index === 0 ? { note: DEFAULT_NOTE } : {}),
    read: (stores) =>
      effectiveFillerEmotion(
        stores.fillerSettings.get().customEmotions,
        { emotions: getEmotions() },
        kind,
      ) ?? "none",
    valid: (_stores, value) => isFillerEmotionChoice(value),
    write: (stores, value) =>
      stores.fillerSettings.setCustomEmotion(kind, value as FillerEmotionChoice | null),
    factory: (storage) => createFillerSettings({ storage }),
  }));
}
