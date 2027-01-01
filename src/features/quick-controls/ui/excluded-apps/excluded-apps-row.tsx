/** Shared Excluded apps disclosure row: summary value, editable app list, and contextual note. */

import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../ui/i18n";
import { useSnapshot } from "../../../../ui/use-snapshot/use-snapshot";
import { ExcludedAppsList, type ExcludedAppsPort } from "./excluded-apps-list";

export interface ExcludedAppsRowProps {
  excludedApps: ExcludedAppsPort;
  listOpenApps: () => Promise<readonly string[]>;
  revision: number;
  note: string;
}

export function ExcludedAppsRow({
  excludedApps,
  listOpenApps,
  revision,
  note,
}: ExcludedAppsRowProps) {
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  return (
    <DisclosureRow
      label={t("excluded_apps.label")}
      value={apps.length > 0 ? apps.join(", ") : t("playful.excluded_none")}
    >
      <ExcludedAppsList
        excludedApps={excludedApps}
        listOpenApps={listOpenApps}
        revision={revision}
        named={false}
      />
      <p className="yui-excluded-apps__note">{note}</p>
    </DisclosureRow>
  );
}
