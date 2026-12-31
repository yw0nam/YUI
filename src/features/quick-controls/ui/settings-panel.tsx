/** The settings panel's view: the character strip, six tabs, the title line and each tab's panel. */

import { Tabs } from "@base-ui/react/tabs";
import type { Ref, RefObject } from "react";
import { useImperativeHandle, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { type SettingsTab, TABS } from "../../../settings/panels/settings-tabs";
import { Tab, TabPanel, type TabsHandle, TabsRoot, useTabs } from "../../../ui/controls/tabs";
import { TooltipHost, type TooltipHostHandle } from "../../../ui/controls/tooltip";
import { Icon } from "../../../ui/glyph/icon/icon";
import { t } from "../../../ui/i18n";
import { RenderBoundary } from "../../../ui/react-root/render-boundary";
import { TAB_ICONS } from "./glyphs";
import { PresetHeader, type PresetHeaderProps } from "./preset/preset-header";
import { applySettingsSearch } from "./search/settings-search";
import type { TabController } from "./tabs/tab-controller";
import { TabScopeProvider } from "./tabs/tab-scope";
import { TabScopeLine } from "./tabs/tab-scope-line";

export interface SettingsSearchHandle {
  /** Ends the search, as a press on a tab does. */
  clear(): void;
}

interface SettingsPanelProps {
  /** The six tab controllers. */
  tabs: Readonly<Record<SettingsTab, TabController>>;
  initial: SettingsTab;
  preset?: PresetHeaderProps;
  handle: Ref<TabsHandle>;
  onSelect(id: SettingsTab): void;
  tooltip: Ref<TooltipHostHandle>;
  /** The panel-wide element the card's drop cover fills. */
  dropHost: RefObject<HTMLDivElement | null>;
  /** The panel root the search filters. */
  root: HTMLElement;
  search: Ref<SettingsSearchHandle>;
}

const noopSubscribe = (): (() => void) => () => {};

interface TabContentProps {
  controller: TabController;
}

function TabContent({ controller }: TabContentProps) {
  return controller.view();
}

export function SettingsPanel({
  tabs: controllers,
  initial,
  preset,
  handle,
  onSelect,
  tooltip,
  dropHost,
  root,
  search,
}: SettingsPanelProps) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Record<SettingsTab, number> | null>(null);
  const searching = query.trim() !== "";
  useImperativeHandle(search, () => ({ clear: () => setQuery("") }), []);
  const tabs = useTabs({
    ids: TABS,
    initial,
    onSelect: (id) => {
      setQuery("");
      onSelect(id as SettingsTab);
    },
    handle,
  });
  const selected = tabs.value as SettingsTab;
  const selectedTab = controllers[selected];
  const showStrip = useSyncExternalStore(
    preset?.edited.subscribe ?? noopSubscribe,
    () => !!preset && preset.edited.get().list.length >= 2,
  );

  useLayoutEffect(() => {
    const counts = applySettingsSearch(root, query);
    setHits(query.trim() === "" ? null : counts);
  }, [query, root]);

  const total = hits ? Object.values(hits).reduce((sum, n) => sum + n, 0) : 0;

  return (
    <TooltipHost handle={tooltip}>
      {preset && showStrip && <PresetHeader {...preset} />}
      <TabsRoot tabs={tabs} orientation="horizontal" className="yui-quick__panel">
        <Tabs.List className="yui-tabs" aria-label={t("panel.tablist_label")} activateOnFocus>
          {TABS.map((id) => (
            <Tab
              key={id}
              value={id}
              className="yui-tabs__tab"
              aria-label={t(`tabs.${id}`)}
              // The selected tab fires no change, and a press on it ends the search too.
              onClick={() => setQuery("")}
            >
              <Icon name={TAB_ICONS[id]} size={26} />
              <span className="yui-tabs__label">{t(`tabs.${id}`)}</span>
            </Tab>
          ))}
        </Tabs.List>
        <div className="yui-quick__heading">
          <h1 className="yui-tabpanel__title">
            {searching ? t("search.found") : t(`tabs.${selected}`)}
          </h1>
          {!searching && (
            <TabScopeProvider tabScope={selectedTab.scope} preset={preset}>
              <TabScopeLine scope={selectedTab.scope} />
            </TabScopeProvider>
          )}
          <input
            className="yui-search__input"
            type="search"
            placeholder={t("search.placeholder")}
            aria-label={t("search.aria")}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || query === "") return;
              e.stopPropagation();
              setQuery("");
            }}
          />
        </div>
        <div className="yui-quick__body">
          {TABS.map((id) => {
            const controller = controllers[id];
            const shown = searching ? (hits?.[id] ?? 0) > 0 : selected === id;
            return (
              <TabPanel key={id} value={id} className="yui-tabpanel" shown={shown}>
                {searching ? (
                  <h2 className="yui-tabpanel__search-title">{t(`tabs.${id}`)}</h2>
                ) : null}
                <TabScopeProvider tabScope={controller.scope} preset={preset}>
                  <RenderBoundary
                    name={`settings-page:${id}`}
                    title="root_fallback.page_title"
                    resetKeys={[selected === id]}
                  >
                    <TabContent controller={controller} />
                  </RenderBoundary>
                </TabScopeProvider>
              </TabPanel>
            );
          })}
          <p className="yui-search__empty" role="status">
            {searching && hits !== null && total === 0 ? t("search.no_match") : null}
          </p>
        </div>
      </TabsRoot>
      <div ref={dropHost} />
    </TooltipHost>
  );
}
