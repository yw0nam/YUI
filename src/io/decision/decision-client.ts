/** The decision model client: noul questions to the provider's model and its typed failure. */

import { createLogger, type Logger } from "../../logger";
import { NOTICING_TIMING_DEFAULTS } from "../../settings/noticing/noticing-timing-settings";
import { createDeadlineSignal, untilAborted } from "../http/deadline";
import { noRedirectInit } from "../http/no-redirect";
import { isValidDecisionAddress } from "./alibaba";
import { DECISION_ADAPTERS } from "./decision-adapters";
import type {
  DecisionAnswer,
  DecisionConnection,
  DecisionFailure,
  DecisionProviderAdapter,
  DecisionQuestion,
} from "./decision-provider-adapter";

export type { DecisionAnswer, DecisionConnection, DecisionFailure, DecisionQuestion };
export { isValidDecisionAddress };

const PRINTABLE_ASCII_KEY = /^[\x20-\x7e]+$/;
const CHECK_QUESTION = "Is this state the connection check?";

export type DecisionDecideInput = {
  state: unknown;
  questions: Record<string, DecisionQuestion>;
  /** The JPEG data URL and the question ids that need the picture. */
  image?: { url: string; questions: readonly string[] };
};

export interface DecisionClient {
  decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure>;
  check(signal?: AbortSignal): Promise<DecisionAnswer | DecisionFailure>;
}

type Sent = { ok: true; answer: DecisionAnswer } | { ok: false; failure: DecisionFailure };

export function createDecisionClient(
  connection: DecisionConnection,
  deps: { fetch?: typeof globalThis.fetch; logger?: Logger; timeoutMs?: number } = {},
): DecisionClient {
  const log = deps.logger ?? createLogger("decision-client");
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const timeoutMs = deps.timeoutMs ?? NOTICING_TIMING_DEFAULTS.response_timeout_ms;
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

  async function send(
    state: unknown,
    questions: Record<string, DecisionQuestion>,
    started: number,
    deadline: AbortSignal,
    signal?: AbortSignal,
    image?: string,
  ): Promise<Sent> {
    const request = adapter.request(connection, {
      state,
      questions,
      ...(image === undefined ? {} : { image }),
    });
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const init = noRedirectInit({
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: requestSignal,
    });
    let status: number | undefined;
    try {
      const res = await untilAborted(fetchImpl(request.url, init), requestSignal);
      status = res.status;
      const bodyText = await untilAborted(res.text(), requestSignal);
      if (!res.ok) {
        const failure = adapter.failure(status, bodyText, Date.now());
        logCall("warn", failure.kind, started, 0, status);
        return { ok: false, failure };
      }
      const body: unknown = JSON.parse(bodyText);
      const answer = adapter.readAnswers(body, questions);
      if (answer === null) {
        logCall("warn", "unreachable", started, 0, status);
        return { ok: false, failure: { kind: "unreachable" } };
      }
      logCall("info", "ok", started, answer.inputTokens);
      return { ok: true, answer };
    } catch (err) {
      if (signal?.aborted) throw err;
      logCall("warn", "unreachable", started, 0, status);
      return { ok: false, failure: { kind: "unreachable" } };
    }
  }

  async function decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure> {
    const entries = Object.entries(input.questions);
    if (entries.length === 0) {
      return { probabilities: {}, inputTokens: 0 };
    }
    const started = Date.now();
    if (!PRINTABLE_ASCII_KEY.test(connection.key) || !adapter.accepts(connection)) {
      logCall("warn", "refused", started, 0);
      return { kind: "refused" };
    }
    const chunks: { questions: Record<string, DecisionQuestion>; image?: string }[] = [];
    if (input.image !== undefined && adapter.imagePerQuestion) {
      const pictureIds = input.image.questions
        .slice(0, adapter.maxQuestions)
        .filter((id) => id in input.questions);
      if (pictureIds.length > 0) {
        chunks.push({
          questions: Object.fromEntries(pictureIds.map((id) => [id, input.questions[id]!])),
          image: input.image.url,
        });
      }
      const rest = entries.filter(([id]) => !pictureIds.includes(id));
      for (let i = 0; i < rest.length; i += adapter.maxQuestions) {
        chunks.push({
          questions: Object.fromEntries(rest.slice(i, i + adapter.maxQuestions)),
        });
      }
    } else {
      for (let i = 0; i < entries.length; i += adapter.maxQuestions) {
        chunks.push({
          questions: Object.fromEntries(entries.slice(i, i + adapter.maxQuestions)),
          ...(i === 0 && input.image !== undefined ? { image: input.image.url } : {}),
        });
      }
    }
    const deadline = createDeadlineSignal(timeoutMs, "Decision model request timed out");
    try {
      const pictureIndex = chunks.findIndex((chunk) => chunk.image !== undefined);
      const initial = chunks.map((chunk) =>
        send(input.state, chunk.questions, started, deadline.signal, signal, chunk.image),
      );
      let pictureAnswered = false;
      let sent: Sent[];
      if (pictureIndex >= 0) {
        const picture = initial[pictureIndex]!.then(async (result): Promise<Sent> => {
          if (result.ok) {
            pictureAnswered = true;
            return result;
          }
          if (result.failure.kind !== "unreachable" || deadline.signal.aborted || signal?.aborted) {
            return result;
          }
          return send(
            input.state,
            chunks[pictureIndex]!.questions,
            started,
            deadline.signal,
            signal,
          );
        });
        sent = await Promise.all(
          initial.map((promise, index) => (index === pictureIndex ? picture : promise)),
        );
        if (!sent[pictureIndex]!.ok) {
          return sent[pictureIndex]!.failure;
        }
      } else {
        sent = await Promise.all(initial);
      }
      const answers: DecisionAnswer[] = [];
      let firstFailure: DecisionFailure | null = null;
      for (const result of sent) {
        if (result.ok) answers.push(result.answer);
        else firstFailure ??= result.failure;
      }
      if (answers.length === 0) {
        return firstFailure ?? { kind: "unreachable" };
      }
      const probabilities: Record<string, number> = {};
      let inputTokens = 0;
      for (const answer of answers) {
        Object.assign(probabilities, answer.probabilities);
        inputTokens += answer.inputTokens;
      }
      return {
        probabilities,
        inputTokens,
        ...(pictureAnswered ? { imageRead: true as const } : {}),
      };
    } finally {
      deadline.clear();
    }
  }

  return {
    decide,
    check: (signal) =>
      decide({ state: { check: true }, questions: { check: CHECK_QUESTION } }, signal).then(
        (result) => {
          if ("kind" in result) return result;
          return typeof result.probabilities.check === "number"
            ? result
            : ({ kind: "unreachable" } as const);
        },
      ),
  };
}
