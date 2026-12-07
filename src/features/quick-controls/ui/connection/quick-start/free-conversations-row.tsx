/** Post-connect switch row letting free-tier Gemini users toggle proactive speech and scheduled greetings together. */

import { useMemo, useSyncExternalStore } from "react";
import type { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";

interface FreeConversationsRowProps {
  proactiveSettings: Pick<
    ReturnType<typeof createProactiveSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
  scheduleSettings: Pick<
    ReturnType<typeof createScheduleSettings>,
    "get" | "setEnabled" | "subscribe"
  >;
}

export function FreeConversationsRow({
  proactiveSettings,
  scheduleSettings,
}: FreeConversationsRowProps) {
  const store = useMemo<SwitchRowStore>(() => {
    const subscribe: SwitchRowStore["subscribe"] = (cb) => {
      const a = proactiveSettings.subscribe(cb);
      const b = scheduleSettings.subscribe(cb);
      return () => {
        a();
        b();
      };
    };
    return {
      get: () => ({
        enabled: proactiveSettings.get().enabled || scheduleSettings.get().enabled,
      }),
      setEnabled: (next) => {
        proactiveSettings.setEnabled(next);
        scheduleSettings.setEnabled(next);
      },
      subscribe,
    };
  }, [proactiveSettings, scheduleSettings]);

  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);

  return (
    <StoreSwitchRow
      className="yui-start__conversations"
      labelKey="start.conversations_label"
      ariaKey="start.conversations_label"
      subKey={enabled ? "start.conversations_on_sub" : "start.conversations_off_sub"}
      store={store}
    />
  );
}
