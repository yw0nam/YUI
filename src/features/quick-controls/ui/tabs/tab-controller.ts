/** What the panel sees of a tab: its view, its scope, and the hooks of the controllers it holds. */

import type { RefObject } from "react";
import type { Logger } from "../../../../logger";
import type { SettingsTab } from "../../../../settings/panels/settings-tabs";
import type { DelegationFeed } from "../delegations/delegation-feed";
import type { PageView } from "../page-view";
import type { QuickControlsOptions } from "../quick-controls";
import type { Scope } from "./tab-scope";

export interface TabController extends PageView {
  /** The scope the tab states beside its title: its first group's. */
  scope: Scope;
}

/** What each tab controller is built with. */
export interface TabContext {
  options: QuickControlsOptions;
  selectTab(tab: SettingsTab): void;
  log: Logger;
  /** The Voice tab shows now: an audio drop goes to its speaker list. */
  isVoiceTabSelected(): boolean;
  isWebSocketMode(): boolean;
  delegationFeed: DelegationFeed;
  /** The panel-wide element the card's drop cover fills. */
  dropHost: RefObject<HTMLElement | null>;
}

type Hook = "refresh" | "entered" | "close" | "dispose";

/** Runs `hook` on each controller in the list that has it. */
export function eachController(items: readonly (PageView | null | undefined)[], hook: Hook): void {
  for (const item of items) item?.[hook]?.();
}

/** Runs `hook` on every tab, in tab order. */
export function eachTab(tabs: Readonly<Record<SettingsTab, TabController>>, hook: Hook): void {
  for (const tab of Object.values(tabs)) tab[hook]?.();
}
