/** A cue list's source row: its switch over a row that opens the entries in place, the triggers its value. */

import type { ReactNode } from "react";
import type { Cue, CueListSettings } from "../../../../../settings/cues/cue-list-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { CueList } from "./cue-list";
import type { CueStore, CueTrigger } from "./cue-row";

export interface CueSourceRowProps<C extends Cue> {
  /** The tab's one read of the store. */
  snapshot: CueListSettings<C>;
  store: CueStore<C> & { setEnabled(enabled: boolean): void };
  label: string;
  trigger: CueTrigger<C>;
  addLabel: string;
  /** What the open fields explain above the entries. */
  notes?: ReactNode;
}

export function CueSourceRow<C extends Cue>({
  snapshot,
  store,
  label,
  trigger,
  addLabel,
  notes,
}: CueSourceRowProps<C>) {
  const { enabled, entries } = snapshot;
  // Every entry's trigger in list order, e.g. "5 · 10 · 30 min" or "09:00 · 12:00".
  const list = entries.map((cue) => String(cue[trigger.field])).join(" · ");
  const aside = list && trigger.kind === "minutes" ? t("cue.minutes_summary", { list }) : list;
  const value = !enabled ? t("fold.off") : aside;
  return (
    <DisclosureRow
      label={label}
      value={value}
      switch={{ checked: enabled, onCheckedChange: (next) => store.setEnabled(next) }}
    >
      {notes}
      <CueList entries={entries} store={store} trigger={trigger} addLabel={addLabel} />
    </DisclosureRow>
  );
}
