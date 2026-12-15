/** The Advanced panel: the backend client-context wording overrides. */

import type { ContextWordingSettingsStore } from "../../../settings/backend/context-wording-settings";
import { ContextWordingSection } from "./context-wording/context-wording-section";

interface AdvancedSettingsProps {
  contextWordingSettings: ContextWordingSettingsStore;
}

export function AdvancedSettings({ contextWordingSettings }: AdvancedSettingsProps) {
  return <ContextWordingSection contextWordingSettings={contextWordingSettings} />;
}
