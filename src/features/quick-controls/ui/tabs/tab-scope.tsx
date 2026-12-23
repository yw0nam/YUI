/** Gives a tab's groups its scope and the edited character's name. */

import { createContext, type ReactNode, useContext } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { t } from "../../../../ui/i18n";
import type { EditedPreset } from "../preset/edited-preset";
import { useEditedName } from "../preset/preset-scope";

/** A tab or group applies to the edited character only, or to every character. */
export type Scope = "character" | "all";

interface ScopeSource {
  edited: EditedPreset;
  agentSettings?: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
}

export interface TabScopeValue {
  tabScope: Scope;
  name?: string;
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

const TabScopeContext = createContext<TabScopeValue>({ tabScope: "all" });

export function useTabScope(): TabScopeValue {
  return useContext(TabScopeContext);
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
