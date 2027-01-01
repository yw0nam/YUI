/** Google's Decisions API adapter: noul questions with the state as JSON text. */

import {
  type DecisionConnection,
  type DecisionFailure,
  DecisionProviderAdapter,
  type DecisionRequestInput,
} from "./decision-provider-adapter";

const DECISIONS_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
const MODEL = "gemini-decision-2";
const PACIFIC = "America/Los_Angeles";
const MAX_QUESTIONS = 1000;

// Google names a daily quota limit in the error message or its quota id.
const PER_DAY_QUOTA = /per[_ ]?day|\brpd\b/i;

/** The base64 payload of a data URL. */
function imageBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: PACIFIC });
const pacificHour = new Intl.DateTimeFormat("en-US", {
  timeZone: PACIFIC,
  hour: "numeric",
  hourCycle: "h23",
});

/** When Google's daily free quota opens again, as an ISO time. */
export function nextMidnightPacific(nowMs: number): string {
  const [year, month, day] = pacificDay.format(nowMs).split("-").map(Number);
  const at07 = Date.UTC(year, month - 1, day + 1, 7);
  const hour = Number(pacificHour.format(at07));
  return new Date(hour === 0 ? at07 : at07 + 3_600_000).toISOString();
}

export class GoogleDecisionAdapter extends DecisionProviderAdapter {
  readonly maxQuestions = MAX_QUESTIONS;
  readonly imagePerQuestion = false;

  accepts(): boolean {
    return true;
  }

  request(connection: DecisionConnection, input: DecisionRequestInput) {
    const text = JSON.stringify(input.state);
    return {
      url: DECISIONS_URL,
      headers: { "x-goog-api-key": connection.key, "Content-Type": "application/json" },
      body: {
        model: MODEL,
        input:
          input.image === undefined
            ? text
            : [
                { type: "text", text },
                { type: "image", data: imageBase64(input.image), mime_type: "image/jpeg" },
              ],
        questions: this.requestQuestions(input.questions),
      },
    };
  }

  failure(status: number, bodyText: string, now: number): DecisionFailure {
    if (status === 401 || status === 403) return { kind: "refused" };
    if (status === 400 && bodyText.includes("API_KEY_INVALID")) return { kind: "refused" };
    if (status === 429 && PER_DAY_QUOTA.test(bodyText)) {
      return { kind: "used_up", resetsAt: nextMidnightPacific(now) };
    }
    return { kind: "unreachable" };
  }

  protected inputTokens(body: Record<string, unknown>): number {
    const usage = body.usage as { total_input_tokens?: unknown } | undefined;
    return typeof usage?.total_input_tokens === "number" ? usage.total_input_tokens : 0;
  }
}
