/**
 * Asks a Responses endpoint whether it is on and takes the key, with an empty request that starts
 * no model turn. Every answer is a result; the caller's own abort is the one rejection.
 */

import { createDeadlineSignal, untilAborted } from "../../voice/deadline";

export type ResponsesProbeResult =
  /** `errorObject`: the whole body parses as JSON with an `error` object, as an endpoint's own answer does. */
  | { kind: "http"; status: number; text: string; errorObject: boolean }
  | { kind: "unreachable" }
  | { kind: "timeout" };

const TIMEOUT_MS = 10_000;
const TEXT_MAX = 300;

// selectFetch()'s native fetch takes maxRedirections; 0 builds a no-redirect policy.
type FetchInit = RequestInit & { maxRedirections?: number };

function holdsErrorObject(text: string): boolean {
  try {
    const body: unknown = JSON.parse(text);
    const error = (body as { error?: unknown } | null)?.error;
    return typeof error === "object" && error !== null;
  } catch {
    return false;
  }
}

export async function probeResponses(input: {
  baseUrl: string;
  key: string;
  fetch: typeof globalThis.fetch;
  signal: AbortSignal;
}): Promise<ResponsesProbeResult> {
  const deadline = createDeadlineSignal(TIMEOUT_MS, "Responses probe timed out");
  try {
    const signal = AbortSignal.any([input.signal, deadline.signal]);
    const init: FetchInit = {
      method: "POST",
      headers: { Authorization: `Bearer ${input.key}`, "Content-Type": "application/json" },
      body: "{}",
      signal,
      redirect: "error",
      maxRedirections: 0,
    };
    // Unbound: the browser's native fetch throws "Illegal invocation" with `input` as `this`.
    const fetchImpl = input.fetch;
    const res = await untilAborted(
      fetchImpl(`${input.baseUrl.replace(/\/+$/, "")}/responses`, init),
      signal,
    );
    const text = await untilAborted(res.text(), signal);
    return {
      kind: "http",
      status: res.status,
      text: text.slice(0, TEXT_MAX),
      errorObject: holdsErrorObject(text),
    };
  } catch (err) {
    if (input.signal.aborted) throw err;
    if (deadline.signal.aborted) return { kind: "timeout" };
    return { kind: "unreachable" };
  } finally {
    deadline.clear();
  }
}
