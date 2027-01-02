/** Gives a tab's groups its scope and the edited character's name. */

import type { ReactNode } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { t } from "../../../../ui/i18n";
import type { EditedPreset } from "../preset/edited-preset";
import { useEditedName } from "../preset/use-edited-name";
import { type Scope, TabScopeContext } from "./use-tab-scope";

interface ScopeSource {
  edited: EditedPreset;
  agentSettings?: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
}

interface NamedScopeProps {
  source: ScopeSource;
  tabScope: Scope;
  children: ReactNode;
}

interface TabScopeProviderProps {
  tabScope: Scope;
  preset?: ScopeSource;
  children: ReactNode;
}

export function scopeLineText(scope: Scope, name: string | undefined): string | null {
  if (name === undefined) return null;
  return scope === "character" ? t("scope.only", { name }) : t("scope.every");
}

function NamedScope({ source, tabScope, children }: NamedScopeProps) {
  const name = useEditedName(source.edited, {
    agentSettings: source.agentSettings,
    persona: source.getPersona?.(),
  });
  return <TabScopeContext.Provider value={{ tabScope, name }}>{children}</TabScopeContext.Provider>;
}

export function TabScopeProvider({ tabScope, preset, children }: TabScopeProviderProps) {
  return preset ? (
    <NamedScope source={preset} tabScope={tabScope}>
      {children}
    </NamedScope>
  ) : (
    <TabScopeContext.Provider value={{ tabScope }}>{children}</TabScopeContext.Provider>
  );
}
