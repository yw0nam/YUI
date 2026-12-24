/** Whether noticing stands in for the screen changes now: it is active and may ask. */

import { useSyncExternalStore } from "react";
import { noticingTakesOver } from "../../../../../settings/noticing/noticing-takes-over";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { AgentConnected } from "./agent-connected";
import type { NoticingDeps } from "./noticing-deps";

const noSubscribe = () => () => {};
const disconnected = () => false;

export function useStandsIn(
  noticing: { deps: NoticingDeps; agent: AgentConnected } | undefined,
): boolean {
  const deps = noticing?.deps;
  useNotify(deps?.settings.subscribe);
  useNotify(deps?.health.subscribe);
  useNotify(deps?.reasons.subscribe);
  const agentConnected = useSyncExternalStore(
    noticing?.agent.subscribe ?? noSubscribe,
    noticing?.agent.get ?? disconnected,
  );
  if (!deps) return false;
  return noticingTakesOver({
    settings: deps.settings.get(),
    health: deps.health.current(),
    agentConnected,
    reasons: deps.reasons.get().entries,
    now: Date.now(),
  });
}
