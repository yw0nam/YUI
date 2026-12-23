/** The decision model client: one choice question to the provider's model and its typed failure. */

import { createLogger, type Logger } from "../../logger";
import { createDeadlineSignal, untilAborted } from "../http/deadline";
import { isValidDecisionAddress } from "./alibaba";
import { DECISION_ADAPTERS } from "./decision-adapters";
import {
  DECISION_NONE,
  type DecisionAnswer,
  type DecisionConnection,
  type DecisionFailure,
  type DecisionProviderAdapter,
  type DecisionQuestion,
} from "./decision-provider-adapter";

export type { DecisionConnection, DecisionFailure, DecisionQuestion };
export { DECISION_NONE, isValidDecisionAddress };

// 8 s: one question with no retry; a moment that waits this long has passed.
const TIMEOUT_MS = 8_000;
const PRINTABLE_ASCII_KEY = /^[\x20-\x7e]+$/;
const NONE_CRITERION =
  "None of the other options applies; there is nothing worth speaking up about.";

// selectFetch()'s native fetch (tauri-plugin-cors-fetch) takes maxRedirections; 0 builds a no-redirect
// policy the standard RequestInit type doesn't declare.
type FetchInit = RequestInit & { maxRedirections?: number };

export type DecisionDecideInput = {
  state: unknown;
  question: DecisionQuestion;
  options: Record<string, string>;
};

export interface DecisionClient {
  decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure>;
  check(signal?: AbortSignal): Promise<DecisionAnswer | DecisionFailure>;
}

export function createDecisionClient(
  connection: DecisionConnection,
  deps: { fetch?: typeof globalThis.fetch; logger?: Logger } = {},
): DecisionClient {
  const log = deps.logger ?? createLogger("decision-client");
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const adapter: DecisionProviderAdapter = DECISION_ADAPTERS[connection.provider];

  function logCall(
    level: "info" | "warn",
    outcome: string,
    started: number,
    tokens: number,
    status?: number,
  ): void {
    log[level]("decision_call", {
      provider: connection.provider,
      outcome,
      ...(status === undefined ? {} : { status }),
      tokens,
      ms: Date.now() - started,
    });
  }

  async function decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure> {
    const offered = Object.keys(input.options).filter((option) => option !== DECISION_NONE);
    if (offered.length === 0) {
      return { choice: DECISION_NONE, probabilities: {}, inputTokens: 0 };
    }
    const started = Date.now();
    if (!PRINTABLE_ASCII_KEY.test(connection.key) || !adapter.accepts(connection)) {
      logCall("warn", "refused", started, 0);
      return { kind: "refused" };
    }
    const criteria = {
      ...input.options,
      [DECISION_NONE]: input.options[DECISION_NONE] ?? NONE_CRITERION,
    };
    const request = adapter.request(connection, {
      state: input.state,
      question: input.question,
      criteria,
    });
    const deadline = createDeadlineSignal(TIMEOUT_MS, "Decision model request timed out");
    const requestSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    const init: FetchInit = {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: requestSignal,
      redirect: "error",
      maxRedirections: 0,
    };
    let status: number | undefined;
    try {
      const res = await untilAborted(fetchImpl(request.url, init), requestSignal);
      status = res.status;
      const bodyText = await untilAborted(res.text(), requestSignal);
      if (!res.ok) {
        const failure = adapter.failure(status, bodyText, Date.now());
        logCall("warn", failure.kind, started, 0, status);
        return failure;
      }
      let body: unknown = null;
      try {
        body = JSON.parse(bodyText);
      } catch {
        body = null;
      }
      const answer = adapter.readAnswer(body, input.question.id, criteria);
      if (answer === null) {
        logCall("warn", "unreachable", started, 0, status);
        return { kind: "unreachable" };
      }
      logCall("info", "ok", started, answer.inputTokens);
      return answer;
    } catch (err) {
      if (signal?.aborted) throw err;
      logCall("warn", "unreachable", started, 0, status);
      return { kind: "unreachable" };
    } finally {
      deadline.clear();
    }
  }

  return {
    decide,
    check: (signal) =>
      decide(
        {
          state: { check: true },
          question: {
            id: "check",
            instructions: "Choose the option that describes this state.",
          },
          options: {
            yes: "The state is the connection check.",
            no: "The state is anything else.",
          },
        },
        signal,
      ),
  };
}
