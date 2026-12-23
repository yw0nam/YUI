/** A server's failure beside the switch that needs it, while that switch is on; nothing otherwise. */

import { useSyncExternalStore } from "react";
import type { SwitchRowStore } from "../../switches/store-switch-row";
import { StatusLine } from "../status-line/status-line";
import type { ServerAnswer } from "./server-line";

export function ServerTrouble({ answer, store }: { answer: ServerAnswer; store: SwitchRowStore }) {
  const on = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  const failed = on && answer.view?.dot.includes("is-failed");
  return failed ? <StatusLine view={answer.view} onAction={answer.act} /> : null;
}
