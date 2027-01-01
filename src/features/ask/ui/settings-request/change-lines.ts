/** A Settings request's lines from i18n keys, each agent-written value as one line of plain text. */

import { oneLine } from "../../../../io/chat/one-line";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import { ROWS, type SettingRow } from "../../../../settings/agent-access/rows";
import { t } from "../../../../ui/i18n";
import { untilDay } from "../../../../ui/until-day";

// A why is one sentence; 200 code points keep the card readable at a glance, as the WebSocket placeholder cap does.
const WHY_MAX = 200;

/** One reason on the card: its label, what she does about it, and when it rests. */
function reasonLine(item: Record<string, unknown>): string {
  const parts = [oneLine(String(item.label))];
  if (typeof item.does === "string" && item.does.trim() !== "") {
    parts.push(`${t("speaking_reasons.does")}: ${oneLine(item.does)}`);
  }
  if (typeof item.rest_until === "string" && item.rest_until !== "") {
    parts.push(t("speaking_reasons.rest_until", { day: untilDay(item.rest_until, Date.now()) }));
  }
  return parts.join(" · ");
}

function formatAmount(row: SettingRow, v: number): string {
  if (row.ordinalKey) return t(row.ordinalKey, { n: v + 1 });
  if (!row.unit) return String(v);
  const n = Math.round(v / row.unit.per);
  const unit = t(row.unit.suffixKey);
  return t("settings_request.amount", { n, unit });
}

/** A value as the row's control in the settings window shows it. */
function value(row: SettingRow | undefined, v: unknown): string {
  if (typeof v === "boolean") return t(v ? "settings_request.on" : "settings_request.off");
  if (v === null) return t(row?.nullKey ?? "settings_request.none");
  if (Array.isArray(v)) {
    if (v.length === 0) return t("settings_request.none");
    const items = v.map((item) =>
      row?.path === "character.speaking_reasons" &&
      typeof item === "object" &&
      item !== null &&
      "label" in item
        ? reasonLine(item as Record<string, unknown>)
        : oneLine(String(item)),
    );
    return items.join(", ");
  }
  if (row?.valueLabels && Object.hasOwn(row.valueLabels, String(v))) {
    return t(row.valueLabels[String(v)]!);
  }
  if (typeof v !== "number" || !row) return oneLine(String(v));
  if (v === 0 && row.zeroIsDefault) {
    return row.defaultValue !== undefined
      ? t("settings_request.default_value", { value: formatAmount(row, row.defaultValue) })
      : t("settings_request.default");
  }
  return formatAmount(row, v);
}

/** The items of `list` that `other` does not hold as they are. */
function changedItems(list: unknown, other: unknown): unknown {
  if (!Array.isArray(list) || !Array.isArray(other)) return list;
  const same = new Set(other.map((item) => JSON.stringify(item)));
  return list.filter((item) => !same.has(JSON.stringify(item)));
}

/** One change as "label (from → to)"; a change of the reasons names only those that differ. */
export function changeLine(change: SettingsChange): string {
  const row = ROWS.find((r) => r.path === change.path);
  const reasons = change.path === "character.speaking_reasons";
  return t("settings_request.change", {
    label: t(change.labelKey),
    from: value(row, reasons ? changedItems(change.from, change.to) : change.from),
    to: value(row, reasons ? changedItems(change.to, change.from) : change.to),
  });
}

/** The agent's why, quoted on one line; null when it says nothing. */
export function whyLine(why: string | undefined): string | null {
  const line = oneLine(why ?? "");
  return line ? t("settings_request.why", { why: [...line].slice(0, WHY_MAX).join("") }) : null;
}
