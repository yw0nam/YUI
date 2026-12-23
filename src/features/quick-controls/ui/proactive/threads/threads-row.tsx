/** Thread reactions: a switch row that opens the waiting-count and long-wait thresholds in place. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  REACTION_COUNTS,
  REACTION_WAITS,
  type ReactionCount,
  type ReactionWait,
  type ThreadReactionThresholdsSettings,
  type ThreadReactionThresholdsSettingsStore,
} from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import type { SwitchRowStore } from "../../switches/store-switch-row";

const countLabel = (n: ReactionCount): string =>
  n === 0 ? t("threadReactionThresholds.off") : t("threadReactionThresholds.count_value", { n });
const waitLabel = (n: ReactionWait): string =>
  n === 0 ? t("threadReactionThresholds.off") : t("threadReactionThresholds.wait_value", { n });

const EMPTY: ThreadReactionThresholdsSettings = { count: 3, wait_min: 10 };
const EMPTY_GET = () => EMPTY;
const EMPTY_SUBSCRIBE = () => () => {};

export interface ThreadsRowProps {
  /** Thread reactions on/off. */
  settings: SwitchRowStore;
  log: Logger;
  store?: ThreadReactionThresholdsSettingsStore;
}

export function ThreadsRow({ settings, log, store }: ThreadsRowProps) {
  return <ThreadsSource row={{ settings, log }} store={store} />;
}

function ThreadsSource({
  row,
  store,
}: {
  row: { settings: SwitchRowStore; log: Logger };
  store?: ThreadReactionThresholdsSettingsStore;
}) {
  const enabled = useSyncExternalStore(row.settings.subscribe, () => row.settings.get().enabled);
  const snapshot = useSnapshot(store?.get ?? EMPTY_GET, store?.subscribe ?? EMPTY_SUBSCRIBE);
  const parts: string[] = [];
  if (snapshot.count > 0) {
    parts.push(t("threadReactionThresholds.count_value", { n: snapshot.count }));
  }
  if (snapshot.wait_min > 0) {
    parts.push(t("threadReactionThresholds.wait_value", { n: snapshot.wait_min }));
  }
  const value = parts.length > 0 ? parts.join(" · ") : t("threadReactionThresholds.off");

  return (
    <DisclosureRow
      label={t("threadReactions.label")}
      value={value}
      switch={{
        checked: enabled,
        onCheckedChange: (next) => {
          row.settings.setEnabled(next);
          row.log.info("thread_reactions_toggle", { enabled: next });
        },
        className: "yui-thread-reactions-switch",
      }}
    >
      {store ? (
        <>
          <Row label={t("threadReactionThresholds.count_label")}>
            <Segment
              className="yui-reaction-thresholds-count-seg"
              options={REACTION_COUNTS.map((n) => ({ value: n, label: countLabel(n) }))}
              value={snapshot.count}
              label={t("threadReactionThresholds.count_label")}
              onValueChange={store.setCount}
            />
          </Row>
          <Row label={t("threadReactionThresholds.wait_label")}>
            <Segment
              className="yui-reaction-thresholds-wait-seg"
              options={REACTION_WAITS.map((n) => ({ value: n, label: waitLabel(n) }))}
              value={snapshot.wait_min}
              label={t("threadReactionThresholds.wait_label")}
              onValueChange={store.setWait}
            />
          </Row>
        </>
      ) : null}
    </DisclosureRow>
  );
}
