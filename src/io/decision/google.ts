/** Google's Decisions API adapter: one choice question with the state as JSON text. */

import {
  type DecisionConnection,
  type DecisionFailure,
  DecisionProviderAdapter,
  type DecisionRequestInput,
} from "./decision-provider-adapter";

const DECISIONS_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
const MODEL = "gemini-decision-2";
const PACIFIC = "America/Los_Angeles";

// Google names a daily quota limit in the error message or its quota id.
const PER_DAY_QUOTA = /per[_ ]?day|\brpd\b/i;

function pacificParts(utcMs: number, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PACIFIC,
    hourCycle: "h23",
    ...options,
  }).formatToParts(new Date(utcMs));
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function pacificOffsetMs(utcMs: number): number {
  const p = pacificParts(utcMs, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const localAsUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return localAsUtc - utcMs;
}

function nextMidnightPacific(nowMs: number): string {
  const p = pacificParts(nowMs, { year: "numeric", month: "2-digit", day: "2-digit" });
  const midnight = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + 1);
  const offset = pacificOffsetMs(midnight);
  let utc = midnight - offset;
  if (pacificOffsetMs(utc) !== offset) utc = midnight - pacificOffsetMs(utc);
  return new Date(utc).toISOString();
}

export class GoogleDecisionAdapter extends DecisionProviderAdapter {
  readonly provider = "google" as const;
  readonly defaultModel = MODEL;

  accepts(): boolean {
    return true;
  }

  request(connection: DecisionConnection, input: DecisionRequestInput) {
    return {
      url: DECISIONS_URL,
      headers: { "x-goog-api-key": connection.key, "Content-Type": "application/json" },
      body: {
        model: this.defaultModel,
        input: JSON.stringify(input.state),
        questions: {
          [input.question.id]: {
            type: "choice",
            instructions: input.question.instructions,
            criteria: input.criteria,
          },
        },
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
