/** One Responses probe at a time: a newer start or an abort drops the older one, and only the current answer is reported. */

import {
  probeResponses,
  type ResponsesProbeResult,
} from "../../../../../io/chat/models/responses-probe";

export interface ProbeRun {
  start(baseUrl: string, key: string): void;
  /** Drops the probe in flight; nothing is reported. */
  abort(): void;
}

export function createProbeRun(deps: {
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  onResult: (result: ResponsesProbeResult) => void;
}): ProbeRun {
  let current: AbortController | null = null;

  async function start(baseUrl: string, key: string): Promise<void> {
    current?.abort();
    const mine = new AbortController();
    current = mine;
    try {
      const fetchImpl = (await deps.getFetch()) ?? globalThis.fetch;
      if (current !== mine) return;
      const result = await probeResponses({ baseUrl, key, fetch: fetchImpl, signal: mine.signal });
      if (current !== mine) return;
      current = null;
      deps.onResult(result);
    } catch {
      // probeResponses rejects only on abort: a newer probe or the owner dropped this one.
    }
  }

  return {
    start: (baseUrl, key) => void start(baseUrl, key),
    abort(): void {
      current?.abort();
      current = null;
    },
  };
}
