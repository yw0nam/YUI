/** A server's failure beside the switch that needs it, while that switch is on; nothing otherwise. */

import { useState, useSyncExternalStore } from "react";
import type { SwitchRowStore } from "../../switches/store-switch-row";
import { StatusLine } from "../status-line/status-line";
import type { StatusView } from "../status-line/status-view";
import type { ServerAnswer } from "./server-line";

export function ServerTrouble({ answer, store }: { answer: ServerAnswer; store: SwitchRowStore }) {
  const on = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  // A check after a failure keeps the failed line and its button until it answers.
  const [failed, setFailed] = useState<StatusView | null>(null);
  if (answer.state === "failed" && answer.view !== failed) setFailed(answer.view);
  else if (answer.state !== "checking" && answer.state !== "failed" && failed !== null) {
    setFailed(null);
  }
  const shown = on
    ? answer.state === "failed"
      ? answer.view
      : answer.state === "checking"
        ? failed
        : null
    : null;
  return <StatusLine view={shown} onAction={answer.act} />;
}
