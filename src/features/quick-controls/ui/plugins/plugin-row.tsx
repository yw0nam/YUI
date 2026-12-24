/** One installed plugin: a row with its source, its state and its switch, that opens on its consent, servers, tools, log and removal. */

import { type ReactNode, useLayoutEffect, useRef } from "react";
import { visibleSkills } from "../../../../io/mcp-host/enabled-plugins";
import type { PluginHostPlugin } from "../../../../io/mcp-host/mcp-host";
import { Button } from "../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../ui/i18n";
import { ConsentPanel, consentKey } from "./plugin-consent";
import { Commands, HiddenNote, PluginServerLine, ToolItems } from "./plugin-lines";
import {
  Badge,
  CHEV_ICON,
  ErrLine,
  KeyedBlock,
  Spinner,
  sourceText,
  Version,
} from "./plugin-parts";
import { SOURCES } from "./plugin-sources";
import type { PluginsState } from "./plugins-state";

function countLabel(plugin: PluginHostPlugin): string {
  const skills = visibleSkills(plugin).length;
  return skills
    ? t("plugins.count_both", { n: plugin.tools.length, m: skills })
    : t("plugins.tools_n", { n: plugin.tools.length });
}

function LogBox({ plugin, state }: { plugin: PluginHostPlugin; state: PluginsState }) {
  const ui = state.uiOf(plugin.id);
  const log = ui.log;
  let body: ReactNode = null;
  let count = "";
  if (log && "error" in log) body = <ErrLine lead={t("plugins.err_log")} message={log.error} />;
  else if (log?.lines.length) {
    body = (
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the log block keeps its markup, with no role added here
      <pre className="yui-plg-log" aria-label={t("plugins.log_aria", { id: plugin.id })}>
        {log.lines.join("\n")}
      </pre>
    );
    count = t("plugins.log_lines", { n: log.lines.length });
  } else if (log) body = <p className="yui-plg-log__foot">{t("plugins.log_empty")}</p>;
  return (
    <KeyedBlock className="yui-plg-logbox">
      {body}
      <span className="yui-plg-log__foot">
        {count}
        <Button variant="link" onClick={() => state.reveal(plugin.id)}>
          {t("plugins.log_folder")}
        </Button>
      </span>
      {ui.revealError ? <ErrLine lead={t("plugins.err_reveal")} message={ui.revealError} /> : null}
    </KeyedBlock>
  );
}

function RemoveConfirm({ plugin, state }: { plugin: PluginHostPlugin; state: PluginsState }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    cancel.current?.focus({ preventScroll: true });
  }, []);
  const source = SOURCES[plugin.source];
  return (
    <KeyedBlock className="yui-confirm" role="group">
      <span className="yui-confirm__q">{t(source.confirm, { id: plugin.id })}</span>
      <Button ref={cancel} size="sm" onClick={() => state.rmCancel(plugin.id)}>
        {t("plugins.cancel")}
      </Button>
      <Button variant="danger" size="sm" onClick={() => state.rmGo(plugin.id)}>
        {t(source.confirmGo)}
      </Button>
    </KeyedBlock>
  );
}

/** Where the plugin stands, in the words its closed row shows; null while it is simply off. */
function stateText(plugin: PluginHostPlugin, updating: boolean): string | null {
  if (updating) return t("plugins.updating");
  if (plugin.error) return t("plugins.manifest_error");
  if (!plugin.enabled) return null;
  if (!plugin.consented) return t("plugins.needs_ok");
  const has = (...status: string[]) => plugin.servers.some((sv) => status.includes(sv.status));
  if (has("failed", "exited")) return t("plugins.sv_failed");
  if (has("starting")) return t("plugins.starting");
  return plugin.servers.length > 0 ? t("plugins.sv_running") : null;
}

interface PluginRowProps {
  plugin: PluginHostPlugin;
  state: PluginsState;
}

export function PluginRow({ plugin, state }: PluginRowProps) {
  const ui = state.uiOf(plugin.id);
  const flow = ui.flow;
  const busy = !!ui.updating;
  const awaitsReapproval = plugin.enabled && !plugin.consented;
  const to = state.catalog.updateTo(plugin);
  const updateOrPath: ReactNode = busy ? (
    <span className="yui-plg-busy" role="status">
      <Spinner />
      {t("plugins.updating")}
    </span>
  ) : to ? (
    <Button size="sm" onClick={() => state.update(plugin.id)}>
      {t("plugins.update_to", { v: to })}
    </Button>
  ) : SOURCES[plugin.source].showsFolder ? (
    <span className="yui-plg-path" title={plugin.path}>
      {plugin.path}
    </span>
  ) : null;

  // What waits for an answer or went wrong shows itself: the row opens on it.
  const row = useRef<HTMLDetailsElement>(null);
  const calls = !!flow || !!ui.error;
  useLayoutEffect(() => {
    if (calls && row.current) row.current.open = true;
  }, [calls]);

  return (
    <DisclosureRow
      ref={row}
      className="yui-plg-row"
      label={plugin.id}
      value={[sourceText(plugin), stateText(plugin, busy), to && t("plugins.update_to", { v: to })]
        .filter(Boolean)
        .join(" · ")}
      switch={{
        checked: plugin.enabled && plugin.consented,
        disabled: busy || !!plugin.error,
        onCheckedChange: () => state.toggle(plugin.id),
      }}
    >
      <KeyedBlock className="yui-plg" data-pid={plugin.id}>
        <div className="yui-plg-about">
          <Badge source={plugin.source} addedBy={plugin.addedBy} />
          <Version version={plugin.version} />
          {plugin.description ? <p className="yui-plg-sum">{plugin.description}</p> : null}
        </div>
        {plugin.error ? (
          <div>
            <ErrLine lead={t("plugins.manifest_error")} message={plugin.error} />
          </div>
        ) : (
          <>
            {awaitsReapproval && !flow ? (
              <KeyedBlock className="yui-plg-reap">
                <p>{t("plugins.reapprove_note")}</p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => state.reapprove(plugin.id)}
                >
                  {t("plugins.reapprove")}
                </Button>
              </KeyedBlock>
            ) : null}
            {flow ? (
              <ConsentPanel
                key={consentKey(plugin, flow)}
                plugin={plugin}
                flow={flow}
                state={state}
              />
            ) : null}
            {!flow ? (
              <>
                {!awaitsReapproval
                  ? plugin.servers.map((server) => (
                      <PluginServerLine
                        key={`${server.id}:${server.status}`}
                        server={server}
                        busy={busy}
                        onRetry={(serverId) => state.retry(plugin.id, serverId)}
                      />
                    ))
                  : null}
                {plugin.source === "agent" && plugin.servers.length ? (
                  <dl className="yui-plg-facts yui-plg-agent-facts">
                    <dt>{t("plugins.fact_command")}</dt>
                    <dd>
                      <Commands plugin={plugin} />
                    </dd>
                  </dl>
                ) : null}
                {plugin.hidden.length ? <HiddenNote plugin={plugin} /> : null}
                {plugin.tools.length || visibleSkills(plugin).length ? (
                  <>
                    <button
                      className="yui-plg-disc"
                      type="button"
                      aria-expanded={!!ui.toolsOpen}
                      onClick={() => state.tools(plugin.id)}
                    >
                      {CHEV_ICON}
                      {countLabel(plugin)}
                    </button>
                    {ui.toolsOpen ? (
                      <KeyedBlock>
                        <ToolItems plugin={plugin} />
                      </KeyedBlock>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
          </>
        )}
        {ui.confirm ? (
          <RemoveConfirm plugin={plugin} state={state} />
        ) : (
          <>
            <div className="yui-row yui-row--action">
              <div className="yui-plg-acts">
                <Button
                  variant="link"
                  aria-expanded={!!ui.logOpen}
                  onClick={() => state.log(plugin.id)}
                >
                  {CHEV_ICON}
                  {t("plugins.log")}
                </Button>
                {updateOrPath}
                <Button
                  variant="quiet"
                  size="sm"
                  className="yui-plg-acts__end"
                  disabled={busy}
                  onClick={() => state.remove(plugin.id)}
                >
                  {t(SOURCES[plugin.source].removeLabel)}
                </Button>
              </div>
            </div>
            {ui.error ? (
              <div>
                <ErrLine
                  lead={t(ui.error.lead)}
                  message={ui.error.message}
                  tail={
                    ui.error.retry ? (
                      <Button variant="link" onClick={() => state.update(plugin.id)}>
                        {t("plugins.retry")}
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : null}
            {ui.logOpen ? <LogBox plugin={plugin} state={state} /> : null}
          </>
        )}
      </KeyedBlock>
    </DisclosureRow>
  );
}
