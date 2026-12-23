/** The plugins group: a row per installed plugin over one external store, then the row that adds one. */

import { type KeyboardEvent, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { t } from "../../../../ui/i18n";
import type { ConnectionSet } from "../perms/permissions-group";
import { TabGroup } from "../tabs/tab-group";
import { CatalogRow } from "./catalog-row";
import { ErrLine, KeyedEnterProvider, Spinner } from "./plugin-parts";
import { PluginRow } from "./plugin-row";
import type { PluginsState } from "./plugins-state";

interface PluginsGroupProps {
  state: PluginsState;
  connection: ConnectionSet;
}

export function PluginsGroup({ state, connection }: PluginsGroupProps) {
  useSyncExternalStore(state.subscribe, state.version);
  const connected = useSyncExternalStore(connection.subscribe, connection.isSet);
  // Blocks that mount after this commit fade in; the first commit's do not.
  const animate = useRef(false);
  useLayoutEffect(() => {
    animate.current = true;
  }, []);
  // Escape closes an open step 1 or remove confirm here, so the panel's own Escape does not close the window.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== "Escape") return;
    if (!state.escape()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const plugins = state.snapshot()?.plugins;
  const installed = !!plugins?.length;
  // The snapshot lists only running servers' tools, hidden names already left out.
  const tools = plugins?.reduce((sum, plugin) => sum + plugin.tools.length, 0) ?? 0;
  const removal = state.removal.error;
  return (
    <KeyedEnterProvider animate={animate}>
      {/* An installed plugin stays in view before a connection too: its program runs. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape inside the group closes its own panels */}
      <div hidden={!connected && !installed} onKeyDown={onKeyDown}>
        <TabGroup
          scope="all"
          title={t("plugins.title")}
          help={installed ? t("plugins.foot", { n: tools }) : undefined}
        >
          {!plugins || installed ? (
            <div className="yui-group">
              {plugins ? (
                plugins.map((plugin) => <PluginRow key={plugin.id} plugin={plugin} state={state} />)
              ) : (
                <div className="yui-plg-state" role="status">
                  <Spinner />
                  {t("plugins.loading")}
                </div>
              )}
            </div>
          ) : null}
          {removal ? <ErrLine lead={t(removal.lead)} message={removal.message} /> : null}
          <CatalogRow state={state} />
        </TabGroup>
      </div>
    </KeyedEnterProvider>
  );
}
