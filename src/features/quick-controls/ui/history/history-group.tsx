/** The character's conversations: a row that opens on the running one's context and every session, and the row that starts a new one. */

import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../ui/i18n";
import type { DelegationFeed } from "../delegations/delegation-feed";
import { TabGroup } from "../tabs/tab-group";
import type { HistoryPorts } from "./history-ports";
import { SessionReadout } from "./session/session-readout";
import { SessionList } from "./session-list";
import { StartFresh } from "./start-fresh";
import { useSessionRows } from "./use-session-rows";

interface HistoryGroupProps {
  ports: HistoryPorts;
  delegations: DelegationFeed;
  characterName(): string;
  /** Absent where the reset stores are. */
  onReset?(): void;
  /** Moves on each open; the start-fresh confirm disarms with it. */
  revision: number;
}

/** How much was said, as the closed row shows it. */
const countText = (n: number): string =>
  n === 0 ? t("history.empty") : n === 1 ? t("history.messages_one") : t("history.messages", { n });

export function HistoryGroup({
  ports,
  delegations,
  characterName,
  onReset,
  revision,
}: HistoryGroupProps) {
  const { sessions, rows } = useSessionRows(ports);
  const total = rows.reduce((sum, session) => sum + session.length, 0);
  return (
    <TabGroup scope="character" title={t("settings.group_talks")}>
      <div className="yui-group">
        <DisclosureRow label={t("history.past")} value={countText(total)}>
          {ports.diagnostics ? (
            <SessionReadout
              diagnostics={ports.diagnostics}
              lost={ports.lost}
              delegations={delegations}
            />
          ) : null}
          <SessionList sessions={sessions} rows={rows} name={characterName()} />
          <p className="yui-hist__foot">{t("history.foot")}</p>
        </DisclosureRow>
        {onReset ? <StartFresh key={revision} onReset={onReset} /> : null}
      </div>
    </TabGroup>
  );
}
