/** The one noul question per enabled speaking reason and its when-not question. */

import type { SpeakingReason } from "../../../settings/noticing/speaking-reasons-settings";

export const READINESS_BAR: Record<SpeakingReason["readiness"], number> = {
  low: 0.9,
  normal: 0.75,
  high: 0.6,
};
export const SKIP_BAR = 0.5;
const APPLIES = "Does the following describe the user's situation now?";
const IS_TRUE = "Is the following true?";

export const appliesQuestionId = (id: string): string => `applies:${id}`;
export const skipsQuestionId = (id: string): string => `skips:${id}`;

export interface PickedReason {
  row: SpeakingReason;
  probability: number;
}

/** The noul questions for the rows: whether each applies and, when its when-not text is not blank, whether it is true. */
export function buildReasonQuestions(rows: readonly SpeakingReason[]): Record<string, string> {
  const questions: Record<string, string> = {};
  for (const row of rows) {
    questions[appliesQuestionId(row.id)] = `${APPLIES} ${row.applies}`;
    if (row.skips.trim() !== "") {
      questions[skipsQuestionId(row.id)] = `${IS_TRUE} ${row.skips}`;
    }
  }
  return questions;
}
