/** How the characters talk with the user together: one window for all of them, and one voice at a time. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";

interface GroupChatRowProps {
  /** Absent where the unified window cannot be opened. */
  unified?: SwitchRowStore;
  oneVoice?: SwitchRowStore;
  /** How many characters are on the desktop; the unified window needs two. */
  onDesktop: number;
  log: Logger;
}

const never = (): (() => void) => () => {};

export function GroupChatRow({ unified, oneVoice, onDesktop, log }: GroupChatRowProps) {
  const inOneWindow = useSyncExternalStore(
    unified?.subscribe ?? never,
    () => unified?.get().enabled,
  );
  if (!unified && !oneVoice) return null;
  const value =
    inOneWindow === undefined
      ? undefined
      : t(inOneWindow ? "group_chat.unified_on" : "group_chat.unified_off");
  return (
    <DisclosureRow label={t("group_chat.label")} value={value}>
      {unified ? (
        <StoreSwitchRow
          className="yui-unified-switch"
          labelKey="unified.enable_label"
          subKey={onDesktop < 2 ? "unified.needs_two" : undefined}
          ariaKey="unified.enable_label"
          store={unified}
          logKey="unified_chat_toggle"
          log={log}
        />
      ) : null}
      {oneVoice ? (
        <StoreSwitchRow
          className="yui-one-voice-switch"
          labelKey="one_voice.label"
          ariaKey="one_voice.label"
          store={oneVoice}
          logKey="one_voice_toggle"
          log={log}
        />
      ) : null}
    </DisclosureRow>
  );
}
