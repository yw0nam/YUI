/** A cue list's source group: its master switch row over a fold of the entries. */

import type { Cue, CueListSettings } from "../../../../../settings/cues/cue-list-settings";
import { t } from "../../../../../ui/i18n";
import { SwitchRow } from "../../switches/switch-row";
import { SourceFold } from "../source-group";
import { CueList } from "./cue-list";
import type { CueStore, CueTrigger } from "./cue-row";

export function CueListGroup<C extends Cue>({
  snapshot,
  store,
  title,
  sub,
  note,
  foldTitle,
  trigger,
  addLabel,
}: {
  /** The view's one read of the store. */
  snapshot: CueListSettings<C>;
  store: CueStore<C> & { setEnabled(enabled: boolean): void };
  title: string;
  sub: string;
  note?: string;
  foldTitle: string;
  trigger: CueTrigger<C>;
  addLabel: string;
}) {
  const { enabled, entries } = snapshot;
  // Every entry's trigger in list order, e.g. "5 · 10 · 30 min" or "09:00 · 12:00".
  const list = entries.map((cue) => String(cue[trigger.field])).join(" · ");
  const aside = list && trigger.kind === "minutes" ? t("cue.minutes_summary", { list }) : list;
  return (
    <div className="yui-group">
      <SwitchRow
        label={<span data-testid="cue-list-title">{title}</span>}
        sub={sub}
        detail={note ? <span className="yui-row__sub">{note}</span> : null}
        ariaLabel={title}
        checked={enabled}
        onCheckedChange={(next) => store.setEnabled(next)}
      />
      <SourceFold title={foldTitle} aside={aside} off={!enabled}>
        <CueList entries={entries} store={store} trigger={trigger} addLabel={addLabel} />
      </SourceFold>
    </div>
  );
}
