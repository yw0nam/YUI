/**
 * Tabs on Base UI's Tabs: tab `yui-tab-<id>` controls panel `yui-panel-<id>`, every panel stays
 * mounted, and a handle selects a tab from code. The caller renders `Tabs.List` and owns the state
 * through `useTabs`, so a selection re-renders everything the caller renders.
 */

import { Tabs } from "@base-ui/react/tabs";
import { type ComponentProps, createContext, useContext } from "react";
import type { TabsState } from "./use-tabs";

const Selected = createContext("");

export function TabsRoot({
  tabs,
  ...props
}: Omit<ComponentProps<typeof Tabs.Root>, "value" | "defaultValue" | "onValueChange"> & {
  tabs: TabsState;
}) {
  return (
    <Selected.Provider value={tabs.value}>
      <Tabs.Root value={tabs.value} onValueChange={(id: string) => tabs.select(id)} {...props} />
    </Selected.Provider>
  );
}

export function Tab({ value, ...props }: ComponentProps<typeof Tabs.Tab> & { value: string }) {
  return (
    // The ids are the tab's contract, kept over any a composed trigger passes.
    <Tabs.Tab
      {...props}
      value={value}
      id={`yui-tab-${value}`}
      aria-controls={`yui-panel-${value}`}
    />
  );
}

export function TabPanel({
  value,
  shown,
  ...props
}: ComponentProps<typeof Tabs.Panel> & { value: string; shown?: boolean }) {
  const selected = useContext(Selected);
  const open = shown ?? selected === value;
  // Base UI hides a closing panel only after its fade ends; the hide lands with the selection instead.
  return (
    <Tabs.Panel
      value={value}
      keepMounted
      id={`yui-panel-${value}`}
      hidden={!open}
      // Base UI makes every panel but the selected one inert; one shown beside it takes input too.
      inert={!open}
      {...props}
    />
  );
}
