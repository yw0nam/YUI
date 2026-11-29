/** Asks a Responses endpoint whether it is on and takes the key, with a request that starts no turn. */

export type ResponsesProbeResult =
  | { kind: "http"; status: number; text: string }
  | { kind: "unreachable" }
  | { kind: "timeout" };

export async function probeResponses(_input: {
  baseUrl: string;
  key: string;
  fetch: typeof globalThis.fetch;
  signal: AbortSignal;
}): Promise<ResponsesProbeResult> {
  return undefined as never;
}
