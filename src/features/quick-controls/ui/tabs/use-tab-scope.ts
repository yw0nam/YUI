/** Context and reader hook for a settings tab's scope and edited character name. */

import { createContext, useContext } from "react";

/** A tab or group applies to the edited character only, or to every character. */
export type Scope = "character" | "all";

export interface TabScopeValue {
  tabScope: Scope;
  name?: string;
}

export const TabScopeContext = createContext<TabScopeValue>({ tabScope: "all" });

export function useTabScope(): TabScopeValue {
  return useContext(TabScopeContext);
}
