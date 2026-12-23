/** Whether noticing stands in for the check-ins and the screen changes now: it is active and may ask. */

import type { DecisionHealth } from "../../../../../settings/noticing/decision-health-settings";
import { isNoticingActive } from "../../../../../settings/noticing/noticing-settings";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { NoticingDeps } from "./noticing-deps";

/** A used-up daily quota whose time has come is open again. */
export const quotaIsOpen = (health: Readonly<DecisionHealth>): boolean =>
  health.resetsAt !== undefined && Date.parse(health.resetsAt) <= Date.now();

export function useStandsIn(deps: NoticingDeps | undefined): boolean {
  useNotify(deps?.settings.subscribe);
  useNotify(deps?.health.subscribe);
  if (!deps || !isNoticingActive(deps.settings.get())) return false;
  const health = deps.health.current();
  return health.kind === "ok" || health.kind === "unreachable" || quotaIsOpen(health);
}
