/** The row the decision model's answers pick: urgent rows first, then the highest above its bar. */

import type { SpeakingReason } from "../../../settings/noticing/speaking-reasons-settings";
import type { WindowNow } from "./moments";
import type { RepeatGuard } from "./no-repeat";
import {
  appliesQuestionId,
  type PickedReason,
  READINESS_BAR,
  SKIP_BAR,
  skipsQuestionId,
} from "./reason-questions";

export interface AskableInput {
  rows: readonly SpeakingReason[];
  today: string;
  window: WindowNow;
  now: number;
  repeat: RepeatGuard;
  /** Titles of the waiting Threads she has not spoken about in a missed turn. */
  waitingThreadTitles: readonly string[];
  /** Only urgent rows are asked while the proactive gap runs. */
  urgentOnly: boolean;
}

export interface Askable {
  rows: SpeakingReason[];
  /** Enabled rows left out because they rest until a later local day. */
  resting: SpeakingReason[];
}

/** Whether the row rests until a later local day. */
export const isResting = (row: SpeakingReason, today: string): boolean =>
  row.rest_until !== undefined && row.rest_until > today;

/** The rows the source may ask about now. */
export function askableRows(input: AskableInput): Askable {
  const rows: SpeakingReason[] = [];
  const resting: SpeakingReason[] = [];
  for (const row of input.rows) {
    if (!row.enabled) continue;
    if (isResting(row, input.today)) {
      resting.push(row);
      continue;
    }
    if (row.id === "missed" && input.waitingThreadTitles.length === 0) continue;
    if (input.repeat.seen(row, input.window, input.now)) continue;
    if (input.urgentOnly && row.timing !== "urgent") continue;
    rows.push(row);
  }
  return { rows, resting };
}

function pickFrom(
  rows: readonly SpeakingReason[],
  probabilities: Readonly<Record<string, number>>,
): PickedReason | null {
  let picked: PickedReason | null = null;
  for (const row of rows) {
    const probability = probabilities[appliesQuestionId(row.id)];
    if (probability === undefined || probability < READINESS_BAR[row.readiness]) continue;
    if (row.skips.trim() !== "") {
      const skips = probabilities[skipsQuestionId(row.id)];
      if (skips === undefined || skips >= SKIP_BAR) continue;
    }
    if (picked === null || probability > picked.probability) {
      picked = { row, probability };
    }
  }
  return picked;
}

/** The row whose applies answer is nearest to or furthest above its bar, as `decision` log fields; ties keep list order. */
export function closestAnswer(
  rows: readonly SpeakingReason[],
  probabilities: Readonly<Record<string, number>>,
): { closest_reason?: string; closest_probability?: number; closest_skips?: number } {
  let closest: (PickedReason & { overBar: number }) | null = null;
  for (const row of rows) {
    const probability = probabilities[appliesQuestionId(row.id)];
    if (probability === undefined) continue;
    const overBar = probability - READINESS_BAR[row.readiness];
    if (closest === null || overBar > closest.overBar) closest = { row, probability, overBar };
  }
  if (closest === null) return {};
  const { row, probability } = closest;
  const skips = row.skips.trim() === "" ? undefined : probabilities[skipsQuestionId(row.id)];
  return {
    closest_reason: row.id,
    closest_probability: probability,
    ...(skips === undefined ? {} : { closest_skips: skips }),
  };
}

/** An urgent row that counts goes first, then the highest above its bar; ties keep list order. */
export function pickAnswer(
  rows: readonly SpeakingReason[],
  probabilities: Readonly<Record<string, number>>,
): PickedReason | null {
  return (
    pickFrom(
      rows.filter((row) => row.timing === "urgent"),
      probabilities,
    ) ??
    pickFrom(
      rows.filter((row) => row.timing !== "urgent"),
      probabilities,
    )
  );
}
