/** Whether noticing stands in for the screen changes now: it is active and may ask. */

import { mayAsk } from "../../../../../settings/noticing/decision-health-settings";
import { isNoticingActive } from "../../../../../settings/noticing/noticing-settings";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { NoticingDeps } from "./noticing-deps";

export function useStandsIn(deps: NoticingDeps | undefined): boolean {
  useNotify(deps?.settings.subscribe);
  useNotify(deps?.health.subscribe);
  if (!deps || !isNoticingActive(deps.settings.get())) return false;
  return mayAsk(deps.health.current(), Date.now());
}
