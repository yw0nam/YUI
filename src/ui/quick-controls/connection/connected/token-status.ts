/** A connected token agent's status line: one probe per run, its answer as the line's view; a newer run supersedes an older one. */

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { hostOf } from "../../sections/server-line/host";
import type { StatusView } from "../../sections/status-line/status-view";
import { createProbeRun } from "../agent/token/probe-run";
import { tokenStatusView } from "../agent/token/token-verdict";

export function useTokenStatus(getFetch: () => Promise<typeof globalThis.fetch | undefined>) {
  const [view, setView] = useState<StatusView | null>(null);
  const [status] = useState(() => {
    let host = "";
    const probe = createProbeRun({
      getFetch,
      onResult: (result) => flushSync(() => setView(tokenStatusView(result, host))),
    });
    return {
      run(url: string, key: string): void {
        host = hostOf(url);
        probe.start(url, key);
      },
      abort: probe.abort,
    };
  });
  useEffect(() => () => status.abort(), [status]);
  return { view, ...status };
}
