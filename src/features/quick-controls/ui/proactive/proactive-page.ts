/** The Proactive page: its view, and the redraw of what no store announces. */

import { createElement } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { Logger } from "../../../../logger";
import type { ActiveHoursSettingsStore } from "../../../../settings/active-hours/active-hours-settings";
import type { BasePaceSettingsStore } from "../../../../settings/active-hours/base-pace-settings";
import type { createAgentNotifySettings } from "../../../../settings/backend/agent-notify-settings";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type {
  GuardrailsSettingsStore,
  RateLimitDefaults,
} from "../../../../settings/backend/guardrails-settings";
import type { createWorkflowSettings } from "../../../../settings/backend/workflow-settings";
import type {
  ScreenKnobSettingsStore,
  ScreenOverrides,
} from "../../../../settings/capture/screen-settings";
import type { createProactiveSettings } from "../../../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../../../settings/cues/schedule-settings";
import type {
  ClampedIntSettingsStore,
  FlagSettingsStore,
} from "../../../../settings/persisted-store";
import type { ThreadReactionThresholdsSettingsStore } from "../../../../settings/threads/thread-reaction-thresholds-settings";
import type { ThreadTurnsSettingsStore } from "../../../../settings/threads/thread-turns-settings";
import type { ExcludedAppsGroupProps } from "../excluded-apps/excluded-apps-group";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import type { NoticingDeps } from "./noticing/noticing-section";
import { ProactivePageView } from "./proactive-page-view";
import "./proactive-page.css";

export interface ProactivePageDeps {
  basePaceSettings?: BasePaceSettingsStore;
  activeHoursSettings?: ActiveHoursSettingsStore;
  agentSettings: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  /** The bundled config's default cards; undefined until the config loads. */
  getPersona?: () => PersonaConfig | undefined;
  scheduleSettings: ReturnType<typeof createScheduleSettings>;
  proactiveSettings: ReturnType<typeof createProactiveSettings>;
  openPersona(): void;
  proactiveGapSettings?: ClampedIntSettingsStore;
  presenceSettings?: ClampedIntSettingsStore;
  rateLimitSettings?: GuardrailsSettingsStore;
  /** Bundled config caps a field falls back to when it carries no override (undefined if not loaded). */
  getRateLimitDefaults?: () => RateLimitDefaults | undefined;
  /** Screen-watch on/off. With the knob store, the Screen changes group renders. */
  screenSettings?: FlagSettingsStore;
  /** Screen-watch threshold overrides. With the on/off store, the Screen changes group renders. */
  screenKnobSettings?: ScreenKnobSettingsStore;
  /** Bundled config thresholds a knob falls back to when it carries no override (undefined if not loaded). */
  getScreenDefaults?: () => ScreenOverrides | undefined;
  /** External signals on/off and port. If absent, the External signals group won't render. */
  agentNotifySettings?: ReturnType<typeof createAgentNotifySettings>;
  threadTurnsSettings?: ThreadTurnsSettingsStore;
  /** Thread reactions on/off. If absent, the Thread reactions group won't render. */
  threadReactionsSettings?: FlagSettingsStore;
  threadReactionThresholdsSettings?: ThreadReactionThresholdsSettingsStore;
  /** What she notices and why she speaks up. If absent, the two sections won't render. */
  noticing?: NoticingDeps;
  excludedAppsSettings?: ExcludedAppsGroupProps["excludedApps"];
  /** Names of the open apps for the excluded-apps quick picks. */
  listOpenApps?: ExcludedAppsGroupProps["listOpenApps"];
  boundId?: string | null;
  workflowSettings: ReturnType<typeof createWorkflowSettings>;
  log: Logger;
}

export interface ProactivePage extends PageView {
  /** Re-reads the bundled defaults, the edited preset's face and name, and the clock. */
  refresh(): void;
}

export function createProactivePage(deps: ProactivePageDeps): ProactivePage {
  const revision = createPageRevision();
  return {
    view: () =>
      pageStack(
        (n) =>
          createElement(ProactivePageView, {
            ...deps,
            rateLimitDefaults: deps.getRateLimitDefaults?.(),
            screenDefaults: deps.getScreenDefaults?.(),
            revision: n,
          }),
        { revision, className: "yui-proactive" },
      ),
    refresh: revision.bump,
  };
}
