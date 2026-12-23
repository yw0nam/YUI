/** One decision-model provider: its request, failure mapping and shared answer reading. */

/** A decision model the client can ask. */
export type DecisionProvider = "google" | "alibaba";

/** The connection a decision request runs on; Google ignores the address. */
export interface DecisionConnection {
  provider: DecisionProvider;
  /** The workspace address, for Alibaba Cloud only. */
  address?: string;
  key: string;
}

/** The one choice question a request asks. */
export interface DecisionQuestion {
  id: string;
  instructions: string;
}

/** Why the decision model gave no usable answer. */
export type DecisionFailure = {
  kind: "refused" | "used_up" | "unreachable";
  /** When a used-up daily quota opens again, as an ISO time. */
  resetsAt?: string;
};

/** The model's pick among the criteria and its usage. */
export type DecisionAnswer = {
  choice: string;
  probabilities: Record<string, number>;
  inputTokens: number;
};

/** The request inputs shared by every provider. */
export interface DecisionRequestInput {
  state: unknown;
  question: DecisionQuestion;
  criteria: Record<string, string>;
}

export const DECISION_NONE = "z_none";

export abstract class DecisionProviderAdapter {
  abstract readonly provider: DecisionProvider;
  abstract readonly defaultModel: string;
  /** Whether the connection holds an address this provider may send a key to. */
  abstract accepts(connection: DecisionConnection): boolean;
  abstract request(
    connection: DecisionConnection,
    input: DecisionRequestInput,
  ): { url: string; headers: Record<string, string>; body: Record<string, unknown> };
  abstract failure(status: number, bodyText: string, now: number): DecisionFailure;
  protected abstract inputTokens(body: Record<string, unknown>): number;

  /** Reads the answered choice question; a choice outside the criteria counts as none. */
  readAnswer(
    body: unknown,
    questionId: string,
    criteria: Record<string, string>,
  ): DecisionAnswer | null {
    if (typeof body !== "object" || body === null) return null;
    const answers = (body as { answers?: unknown }).answers;
    if (typeof answers !== "object" || answers === null) return null;
    const answer = (answers as Record<string, unknown>)[questionId];
    if (typeof answer !== "object" || answer === null) return null;
    const { choice, probabilities } = answer as { choice?: unknown; probabilities?: unknown };
    if (typeof choice !== "string") return null;
    const values: Record<string, number> = {};
    if (typeof probabilities === "object" && probabilities !== null) {
      for (const [option, value] of Object.entries(probabilities as Record<string, unknown>)) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) {
          values[option] = value;
        }
      }
    }
    const offered = Object.hasOwn(criteria, choice);
    if (offered && !Object.hasOwn(values, choice)) return null;
    return {
      choice: offered ? choice : DECISION_NONE,
      probabilities: values,
      inputTokens: this.inputTokens(body as Record<string, unknown>),
    };
  }
}
