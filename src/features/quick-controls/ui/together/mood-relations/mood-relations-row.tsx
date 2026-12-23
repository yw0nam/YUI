/** The Mood and Relations switches of every character behind one row that says which of them is on. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";

interface MoodRelationsRowProps {
  mood?: SwitchRowStore;
  relations: SwitchRowStore;
  log: Logger;
}

const never = (): (() => void) => () => {};

/** The word for what is on; with no Mood switch the Relations one speaks alone. */
function valueKey(mood: boolean | undefined, relations: boolean): string {
  if (mood === undefined || mood === relations)
    return relations ? "mood_relations.both" : "head.off";
  return mood ? "mood_relations.mood_only" : "mood_relations.relations_only";
}

export function MoodRelationsRow({ mood, relations, log }: MoodRelationsRowProps) {
  const moodOn = useSyncExternalStore(mood?.subscribe ?? never, () => mood?.get().enabled);
  const relationsOn = useSyncExternalStore(relations.subscribe, () => relations.get().enabled);
  return (
    <DisclosureRow label={t("mood_relations.label")} value={t(valueKey(moodOn, relationsOn))}>
      {mood ? (
        <StoreSwitchRow
          className="yui-mood-switch"
          labelKey="mood.switch_label"
          ariaKey="mood.switch_label"
          store={mood}
          logKey="mood_toggle"
          log={log}
        />
      ) : null}
      <StoreSwitchRow
        className="yui-relations-switch"
        labelKey="relations.section"
        ariaKey="relations.section"
        store={relations}
        logKey="relations_toggle"
        log={log}
      />
    </DisclosureRow>
  );
}
