/** Whether Fish Audio accepts a TTS key — the Voice page's voice step asks before it writes anything. */

import { joinUrl } from "../../../config/server-url";
import { createDeadlineSignal, untilAborted } from "../../http/deadline";
import type { ServerCheck } from "../../http/server-check";
import { httpFailure, thrownFailure, VOICES_REQUEST_TIMEOUT_MS } from "./tts-voices";

export async function checkFishKey(opts: {
  baseUrl: string;
  key: string;
  fetch?: typeof fetch;
}): Promise<ServerCheck> {
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const deadline = createDeadlineSignal(VOICES_REQUEST_TIMEOUT_MS, "Fish key check timed out");
  try {
    const res = await untilAborted(
      fetchImpl(joinUrl(opts.baseUrl, "/model?self=true&page_size=1&page_number=1"), {
        headers: { Authorization: `Bearer ${opts.key}` },
        signal: deadline.signal,
      }),
      deadline.signal,
    );
    // Measured: a bad key answers 401, a good one 200.
    return res.ok ? { kind: "ok" } : httpFailure(res.status);
  } catch {
    return thrownFailure(deadline.signal, false);
  } finally {
    deadline.clear();
  }
}
