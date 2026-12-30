/** The filler phrase lists a character's agent reads and writes, one row per tier of her current filler language. */

import { type FillerPool, LIST_TIERS } from "../../config/validators/filler";
import { createFillerSettings } from "../voice/filler-settings";
import type { SettingRow } from "./rows";

// Shipped pools hold at most 3 items (configs/filler.json); 10 leaves room for her own lines.
const MAX_PHRASES = 10;
// The longest shipped phrase is 62 characters (configs/filler.json).
const MAX_PHRASE_LENGTH = 80;

function isPhraseList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PHRASES &&
    value.every(
      (item) =>
        typeof item === "string" &&
        item === item.trim() &&
        item !== "" &&
        !/[\r\n]/.test(item) &&
        item.length <= MAX_PHRASE_LENGTH,
    )
  );
}

export const FILLER_PHRASE_ROWS: readonly SettingRow[] = LIST_TIERS.map((tier) => ({
  path: `voice.filler.phrases.${tier}`,
  store: "fillerSettings",
  field: ["customPools"],
  scope: "char",
  access: "direct",
  labelKey: `filler.${tier}_label`,
  type: "string[]",
  read: (stores) => {
    const s = stores.fillerSettings.get();
    return s.customPools[s.language]?.[tier] ?? [];
  },
  valid: (_stores, value) => isPhraseList(value),
  write: (stores, value) => {
    const s = stores.fillerSettings.current();
    const kinds: Partial<FillerPool> = { [tier]: value as string[] };
    stores.fillerSettings.setCustomPool(s.language, kinds);
  },
  factory: (storage) => createFillerSettings({ storage }),
}));
