/** Thread reactions: the waiting count and long wait segments, in a fold that dims while the source is off. */

import type { ReactNode } from "react";
import type { Logger } from "../../../../logger";
import {
  REACTION_COUNTS,
  REACTION_WAITS,
  type ReactionCount,
  type ReactionWait,
  type ThreadReactionThresholdsSettingsStore,
} from "../../../../settings/threads/thread-reaction-thresholds-settings";
import { Segment } from "../../../controls/segment/segment";
import { t } from "../../../i18n";
import { useSnapshot } from "../../../use-snapshot/use-snapshot";
import { SwitchRow, type SwitchRowStore } from "../../switches/switch-row";
import { SourceGroup } from "../source-group";

const countLabel = (n: ReactionCount): string =>
  n === 0 ? t("threadReactionThresholds.off") : t("threadReactionThresholds.count_value", { n });
const waitLabel = (n: ReactionWait): string =>
  n === 0 ? t("threadReactionThresholds.off") : t("threadReactionThresholds.wait_value", { n });

export function ThreadsGroup({
  settings,
  log,
  store,
}: {
  /** Thread reactions on/off. */
  settings: SwitchRowStore;
  log: Logger;
  store?: ThreadReactionThresholdsSettingsStore;
}) {
  const row = (
    <SwitchRow
      className="yui-thread-reactions-switch"
      labelKey="threadReactions.label"
      subKey="threadReactions.sub"
      ariaKey="threadReactions.aria"
      store={settings}
      logKey="thread_reactions_toggle"
      log={log}
    />
  );
  return store ? (
    <ThreadsSource settings={settings} row={row} store={store} />
  ) : (
    <SourceGroup store={settings} row={row} title={t("threadReactions.fold")} aside="" />
  );
}

function ThreadsSource({
  settings,
  row,
  store,
}: {
  settings: SwitchRowStore;
  row: ReactNode;
  store: ThreadReactionThresholdsSettingsStore;
}) {
  const snapshot = useSnapshot(store.get, store.subscribe);
  const aside =
    [
      snapshot.count > 0 ? t("threadReactionThresholds.count_summary", { n: snapshot.count }) : "",
      snapshot.wait_min > 0 ? waitLabel(snapshot.wait_min) : "",
    ]
      .filter(Boolean)
      .join(" · ") || t("threadReactionThresholds.off");

  return (
    <SourceGroup store={settings} row={row} title={t("threadReactions.fold")} aside={aside}>
      <div className="yui-row">
        <div className="yui-row__main">
          <span className="yui-row__label">{t("threadReactionThresholds.count_label")}</span>
          <span className="yui-row__sub">{t("threadReactionThresholds.count_sub")}</span>
        </div>
        <Segment
          className="yui-reaction-thresholds-count-seg"
          options={REACTION_COUNTS.map((n) => ({ value: n, label: countLabel(n) }))}
          value={snapshot.count}
          label={t("threadReactionThresholds.count_label")}
          onValueChange={store.setCount}
        />
      </div>
      <div className="yui-row">
        <div className="yui-row__main">
          <span className="yui-row__label">{t("threadReactionThresholds.wait_label")}</span>
          <span className="yui-row__sub">{t("threadReactionThresholds.wait_sub")}</span>
        </div>
        <Segment
          className="yui-reaction-thresholds-wait-seg"
          options={REACTION_WAITS.map((n) => ({ value: n, label: waitLabel(n) }))}
          value={snapshot.wait_min}
          label={t("threadReactionThresholds.wait_label")}
          onValueChange={store.setWait}
        />
      </div>
    </SourceGroup>
  );
}
