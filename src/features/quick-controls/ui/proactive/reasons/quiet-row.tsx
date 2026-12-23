/** The edited character's switch for looking when it has been quiet: a due check-in then asks whether she has a reason. */

import type { SpeakingReasonsSettingsStore } from "../../../../../settings/noticing/speaking-reasons-settings";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { SwitchRow } from "../../switches/switch-row";

export function QuietRow({ store }: { store: SpeakingReasonsSettingsStore }) {
  const { quiet } = useSnapshot(store.get, store.subscribe);
  return (
    <SwitchRow
      label={t("speaks_when_quiet.label")}
      ariaLabel={t("speaks_when_quiet.label")}
      checked={quiet}
      onCheckedChange={store.setQuiet}
    />
  );
}
