/** Workflows: a row that shows None or the saved names and opens the list and add form in place. */

import type { Logger } from "../../../../../logger";
import type { createWorkflowSettings } from "../../../../../settings/backend/workflow-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { WorkflowList } from "./workflow-list";

export interface WorkflowsRowProps {
  store: ReturnType<typeof createWorkflowSettings>;
  log: Logger;
}

export function WorkflowsRow({ store, log }: WorkflowsRowProps) {
  const { entries } = useSnapshot(store.get, store.subscribe);
  const value =
    entries.length === 0 ? t("workflows.none") : entries.map((e) => e.label).join(" · ");
  return (
    <DisclosureRow label={t("workflows.title")} value={value}>
      <WorkflowList entries={entries} store={store} log={log} />
    </DisclosureRow>
  );
}
