/** What the noticing rows and the speaking reasons read and write. */

import type { ActivityClient } from "../../../../../io/activity/activity-client";
import type { DecisionHealthSettingsStore } from "../../../../../settings/noticing/decision-health-settings";
import type { DecisionKeySettings } from "../../../../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../../../../settings/noticing/noticing-settings";
import type { NoticingTimingSettingsStore } from "../../../../../settings/noticing/noticing-timing-settings";
import type { SpeakingReasonsSettingsStore } from "../../../../../settings/noticing/speaking-reasons-settings";

export interface NoticingDeps {
  settings: NoticingSettingsStore;
  keys: DecisionKeySettings;
  /** How the decision model last answered; the key check writes it too. */
  health: DecisionHealthSettingsStore;
  /** The editable noticing times: the response limit is read when a key is checked. */
  timing: Pick<NoticingTimingSettingsStore, "get">;
  /** The edited character's own reasons. */
  reasons: SpeakingReasonsSettingsStore;
  activity: Pick<ActivityClient, "status" | "onStatus" | "deleteSince" | "deleteAll">;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
}
