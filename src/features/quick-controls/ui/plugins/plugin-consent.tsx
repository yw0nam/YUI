/** The consent panel: step 1's facts, then the starting, started or failed step 2. */

import { type Ref, useLayoutEffect, useRef } from "react";
import { visibleSkills } from "../../../../io/mcp-host/enabled-plugins";
import type { PluginHostPlugin } from "../../../../io/mcp-host/mcp-host";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";
import { Commands, HiddenNote, PluginServerLine, ToolItems } from "./plugin-lines";
import { Badge, KeyedBlock, SHIELD_ICON, SourceWarning, Spinner } from "./plugin-parts";
import { SOURCES } from "./plugin-sources";
import type { PluginsState, PluginUi } from "./plugins-state";

/** The panel a flow shows once enable has resolved: starting, failed, or step 2. */
function stepTwoPanel(p: PluginHostPlugin): "starting" | "failed" | "started" {
  if (p.servers.some((sv) => sv.status === "starting")) return "starting";
  if (p.servers.some((sv) => sv.status === "failed" || sv.status === "exited")) return "failed";
  return "started";
}

/** The block a state keys its panel by, so a changed step remounts and fades in. */
export function consentKey(p: PluginHostPlugin, flow: NonNullable<PluginUi["flow"]>): string {
  if (flow === "step1") return `${p.id}:consent`;
  return `${p.id}:${flow === "enabling" ? "starting" : stepTwoPanel(p)}`;
}

function Step({ n }: { n: 1 | 2 }) {
  return (
    <p className="yui-plg-consent__step">
      <i className="on" />
      <i className={n === 2 ? "on" : undefined} />
      {t("plugins.step", { n })}
    </p>
  );
}

function Foot({
  id,
  state,
  note,
  okKey,
}: {
  id: string;
  state: PluginsState;
  note: string;
  okKey: string;
}) {
  return (
    <div className="yui-plg-btns">
      <span className="yui-plg-btns__note">{t(note)}</span>
      <Button size="sm" onClick={() => state.off(id)}>
        {t("plugins.turn_off")}
      </Button>
      <Button variant="outline" size="sm" onClick={() => state.cancel(id)}>
        {t(okKey)}
      </Button>
    </div>
  );
}

function StepOne({
  plugin,
  state,
  ref,
}: {
  plugin: PluginHostPlugin;
  state: PluginsState;
  ref: Ref<HTMLDivElement>;
}) {
  const question =
    plugin.enabled && !plugin.consented
      ? t("plugins.consent_q_reapprove")
      : t("plugins.consent_q", { id: plugin.id });
  return (
    <KeyedBlock
      ref={ref}
      className="yui-plg-consent"
      role="group"
      aria-label={t("plugins.consent_aria", { id: plugin.id })}
    >
      <Step n={1} />
      <p className="yui-plg-consent__q">{question}</p>
      <dl className="yui-plg-facts">
        <dt>{t("plugins.fact_source")}</dt>
        <dd>
          <Badge source={plugin.source} /> <small>{t(SOURCES[plugin.source].review)}</small>
          <br />
          <span>{plugin.path}</span>
        </dd>
        <dt>{t("plugins.fact_version")}</dt>
        <dd>
          {plugin.version ? (
            t("plugins.version", { version: plugin.version })
          ) : (
            <small>{t("plugins.no_version")}</small>
          )}
        </dd>
        <dt>{t("plugins.fact_command")}</dt>
        <dd>
          {plugin.servers.length ? (
            <Commands plugin={plugin} />
          ) : (
            <small>{t("plugins.no_servers")}</small>
          )}
        </dd>
      </dl>
      <p className="yui-plg-warn">
        {SHIELD_ICON}
        <span>{t("plugins.shield")}</span>
      </p>
      <SourceWarning source={plugin.source} />
      <div className="yui-plg-btns">
        <Button size="sm" onClick={() => state.cancel(plugin.id)}>
          {t("plugins.cancel")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => state.allow(plugin.id)}>
          {t("plugins.allow")}
        </Button>
      </div>
    </KeyedBlock>
  );
}

function Starting({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <KeyedBlock ref={ref} className="yui-plg-consent">
      <Step n={2} />
      <div className="yui-plg-wait" role="status">
        <Spinner />
        {t("plugins.starting")}
      </div>
    </KeyedBlock>
  );
}

function Started({
  plugin,
  state,
  ref,
}: {
  plugin: PluginHostPlugin;
  state: PluginsState;
  ref: Ref<HTMLDivElement>;
}) {
  const skills = visibleSkills(plugin).length;
  const any = plugin.tools.length || skills;
  const question = !any
    ? t("plugins.started_none")
    : skills
      ? t("plugins.started_both", { n: plugin.tools.length, m: skills })
      : t("plugins.started_tools", { n: plugin.tools.length });
  return (
    <KeyedBlock
      ref={ref}
      className="yui-plg-consent"
      role="group"
      aria-label={t("plugins.step2_aria", { id: plugin.id })}
    >
      <Step n={2} />
      <p className="yui-plg-consent__q">{question}</p>
      {any ? <ToolItems plugin={plugin} /> : null}
      {plugin.hidden.length ? <HiddenNote plugin={plugin} /> : null}
      <Foot id={plugin.id} state={state} note="plugins.backend_decides" okKey="plugins.ok" />
    </KeyedBlock>
  );
}

function Failed({
  plugin,
  state,
  ref,
}: {
  plugin: PluginHostPlugin;
  state: PluginsState;
  ref: Ref<HTMLDivElement>;
}) {
  return (
    <KeyedBlock
      ref={ref}
      className="yui-plg-consent"
      role="group"
      aria-label={t("plugins.failed_aria", { id: plugin.id })}
    >
      <Step n={2} />
      <p className="yui-plg-consent__q">{t("plugins.failed_q")}</p>
      <div className="yui-group">
        {plugin.servers.map((server) => (
          <PluginServerLine
            key={`${server.id}:${server.status}`}
            server={server}
            busy={false}
            onRetry={(serverId) => state.retry(plugin.id, serverId)}
          />
        ))}
      </div>
      <Foot id={plugin.id} state={state} note="plugins.keep_on_note" okKey="plugins.keep_on" />
    </KeyedBlock>
  );
}

interface ConsentPanelProps {
  plugin: PluginHostPlugin;
  flow: NonNullable<PluginUi["flow"]>;
  state: PluginsState;
}

export function ConsentPanel({ plugin, flow, state }: ConsentPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Return keyboard focus to the row's switch before the panel leaves the DOM.
  useLayoutEffect(() => {
    const el = panelRef.current;
    return () => {
      if (el?.contains(document.activeElement)) {
        el.closest(".yui-disclosure-row")?.querySelector<HTMLElement>('[role="switch"]')?.focus();
      }
    };
  }, []);

  if (flow === "step1") return <StepOne ref={panelRef} plugin={plugin} state={state} />;
  const panel = flow === "enabling" ? "starting" : stepTwoPanel(plugin);
  if (panel === "starting") return <Starting ref={panelRef} />;
  if (panel === "started") return <Started ref={panelRef} plugin={plugin} state={state} />;
  return <Failed ref={panelRef} plugin={plugin} state={state} />;
}
