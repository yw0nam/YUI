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

  function logCall(outcome: string, tokens: number, started: number): void {
    log.info("decision_call", {
      provider: connection.provider,
      outcome,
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
    if (!connection.key || !adapter.accepts(connection)) {
      logCall("refused", 0, started);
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
    try {
      const res = await untilAborted(fetchImpl(request.url, init), requestSignal);
      const bodyText = await untilAborted(res.text(), requestSignal);
      if (!res.ok) {
        const failure = adapter.failure(res.status, bodyText, Date.now());
        logCall(failure.kind, 0, started);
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
        logCall("unreachable", 0, started);
        return { kind: "unreachable" };
      }
      logCall("ok", answer.inputTokens, started);
      return answer;
    } catch (err) {
      if (signal?.aborted) throw err;
      logCall("unreachable", 0, started);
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
