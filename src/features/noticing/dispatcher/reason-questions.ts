/** One noul question per enabled speaking reason, plus its when-not question, and the row they pick. */

import type { SpeakingReason } from "../../../settings/noticing/speaking-reasons-settings";

const READINESS_BAR: Record<SpeakingReason["readiness"], number> = {
  low: 0.9,
  normal: 0.75,
  high: 0.6,
};
const SKIP_BAR = 0.5;
const APPLIES = "Does the following describe the user's situation now?";
const IS_TRUE = "Is the following true?";

const appliesId = (id: string): string => `applies:${id}`;
const skipsId = (id: string): string => `skips:${id}`;

/** The noul questions for the rows: whether each applies and, when its when-not text is not blank, whether it is true. */
export function buildReasonQuestions(rows: readonly SpeakingReason[]): Record<string, string> {
  const questions: Record<string, string> = {};
  for (const row of rows) {
    questions[appliesId(row.id)] = `${APPLIES} ${row.applies}`;
    if (row.skips.trim() !== "") {
      questions[skipsId(row.id)] = `${IS_TRUE} ${row.skips}`;
    }
  }
  return questions;
}

export interface PickedReason {
  row: SpeakingReason;
  probability: number;
}

/** The row highest above its readiness bar whose when-not answer is under one half, or none. */
export function pickReason(
  rows: readonly SpeakingReason[],
  probabilities: Readonly<Record<string, number>>,
): PickedReason | null {
  let picked: PickedReason | null = null;
  for (const row of rows) {
    const probability = probabilities[appliesId(row.id)];
    if (probability === undefined || probability < READINESS_BAR[row.readiness]) continue;
    if (row.skips.trim() !== "") {
      const skips = probabilities[skipsId(row.id)];
      if (skips === undefined || skips >= SKIP_BAR) continue;
    }
    if (picked === null || probability > picked.probability) {
      picked = { row, probability };
    }
  }
  return picked;
}
