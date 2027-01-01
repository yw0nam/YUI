/** One decision-model provider: its request, failure mapping and shared noul answer reading. */

import type { DecisionProvider } from "../../settings/noticing/decision-key-settings";

/** The connection a decision request runs on; Google ignores the address. */
export interface DecisionConnection {
  provider: DecisionProvider;
  /** The workspace address, for Alibaba Cloud only. */
  address?: string;
  key: string;
}

/** Why the decision model gave no usable answer. */
export type DecisionFailure = {
  kind: "refused" | "used_up" | "unreachable";
  /** When a used-up daily quota opens again, as an ISO time. */
  resetsAt?: string;
};

/** The model's noul answers and its usage. */
export type DecisionAnswer = {
  probabilities: Record<string, number>;
  inputTokens: number;
  /** Present when the request part that carried the image was answered. */
  imageRead?: true;
};

/** One yes-or-no question, alone or with what yes and no mean. */
export type DecisionQuestion =
  | string
  | { instructions: string; criteria: { true: string; false: string } };

/** The base64 payload of a data URL. */
export function imageBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

/** The request inputs shared by every provider. */
export interface DecisionRequestInput {
  state: unknown;
  questions: Record<string, DecisionQuestion>;
  /** A JPEG data URL the model reads with the state. */
  image?: string;
}

export abstract class DecisionProviderAdapter {
  /** Most questions this provider takes in one request. */
  abstract readonly maxQuestions: number;
  /** Whether the provider counts a picture once per question in the request. */
  abstract readonly imagePerQuestion: boolean;
  /** Whether the connection holds an address this provider may send a key to. */
  abstract accepts(connection: DecisionConnection): boolean;
  abstract request(
    connection: DecisionConnection,
    input: DecisionRequestInput,
  ): { url: string; headers: Record<string, string>; body: Record<string, unknown> };
  abstract failure(status: number, bodyText: string, now: number): DecisionFailure;
  protected abstract inputTokens(body: Record<string, unknown>): number;

  /** Each question as a noul question with its instructions. */
  protected requestQuestions(
    questions: Record<string, DecisionQuestion>,
  ): Record<string, { type: "noul"; instructions: string }> {
    return Object.fromEntries(
      Object.entries(questions).map(([id, question]) => [
        id,
        {
          type: "noul" as const,
          ...(typeof question === "string" ? { instructions: question } : question),
        },
      ]),
    );
  }

  /** Reads the noul answers; a missing answer or a value outside 0 to 1 is left out. */
  readAnswers(body: unknown, questions: Record<string, DecisionQuestion>): DecisionAnswer | null {
    if (typeof body !== "object" || body === null) return null;
    const answers = (body as { answers?: unknown }).answers;
    if (typeof answers !== "object" || answers === null) return null;
    const probabilities: Record<string, number> = {};
    for (const id of Object.keys(questions)) {
      const answer = (answers as Record<string, unknown>)[id];
      if (typeof answer !== "object" || answer === null) continue;
      const value = (answer as { noul?: unknown }).noul;
      if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) {
        probabilities[id] = value;
      }
    }
    return { probabilities, inputTokens: this.inputTokens(body as Record<string, unknown>) };
  }
}
