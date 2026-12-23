/** The Plugin request card's facts in one box: the plugin, its quoted description, its launch commands, and its files, env and skills. */

import { Fragment, useState } from "react";
import { oneLine } from "../../../../io/chat/one-line";
import type {
  PluginRequestFrame,
  PluginRequestPlugin,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { Glyph } from "../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CHEVRON_PATHS } from "../../../../ui/glyph/glyph-markup";
import { getLocale, t } from "../../../../ui/i18n";

/** Files past this many fold under one "N files" toggle. */
const FILES_SHOWN = 3;

function size(bytes: number): string {
  const kb = bytes >= 1024;
  return new Intl.NumberFormat(getLocale(), {
    style: "unit",
    unit: kb ? "kilobyte" : "byte",
    maximumFractionDigits: 1,
  }).format(kb ? bytes / 1024 : bytes);
}

/** Each launch command in mono; on an update a changed one is tagged and shows its old one under it. */
function Commands({ plugin }: { plugin: PluginRequestPlugin }) {
  const several = plugin.servers.length > 1;
  return plugin.servers.map((server) => (
    <Fragment key={server.name}>
      <dt>{t("plugins.fact_command")}</dt>
      <dd>
        {several && <span className="yui-plugin-card__tag">{server.name}</span>}
        {server.was !== null && (
          <span className="yui-plugin-card__tag">{t("plugin_request.changed")}</span>
        )}
        <code className="yui-plugin-card__cmd">{server.command}</code>
        {server.was !== null && (
          <p className="yui-plugin-card__was">
            {`${t("plugin_request.was")} `}
            <code>{server.was}</code>
          </p>
        )}
      </dd>
    </Fragment>
  ));
}

/** The files the card names: every file on an add, the changed ones on an update. */
function fileRows(plugin: PluginRequestPlugin): { path: string; bytes?: number }[] {
  if (!plugin.filesChanged) return plugin.files;
  return plugin.filesChanged.map((path) => ({
    path,
    bytes: plugin.files.find((file) => file.path === path)?.bytes,
  }));
}

const CHEVRON = <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_PATHS} />;

function Files({ plugin }: { plugin: PluginRequestPlugin }) {
  const [open, setOpen] = useState(false);
  const rows = fileRows(plugin);
  const label = <dt>{t("plugin_request.files")}</dt>;
  if (rows.length === 0) {
    const none = plugin.filesChanged ? "plugin_request.files_unchanged" : "settings_request.none";
    return (
      <>
        {label}
        <dd className="is-none">{t(none)}</dd>
      </>
    );
  }
  const list = (
    <ul className="yui-plugin-card__files" hidden={rows.length > FILES_SHOWN && !open}>
      {rows.map((row) => (
        <li key={row.path}>
          <span>{row.path}</span>
          {row.bytes !== undefined && <span>{size(row.bytes)}</span>}
        </li>
      ))}
    </ul>
  );
  if (rows.length <= FILES_SHOWN) {
    return (
      <>
        {label}
        <dd>{list}</dd>
      </>
    );
  }
  return (
    <dd className="is-span">
      <Button
        variant="quiet"
        size="sm"
        className="yui-plugin-card__toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {CHEVRON}
        {t("plugin_request.files_n", { n: rows.length })}
      </Button>
      {list}
    </dd>
  );
}

function Names({ labelKey, values }: { labelKey: string; values: string[] }) {
  return (
    <>
      <dt>{t(labelKey)}</dt>
      {values.length ? (
        <dd>{values.join(", ")}</dd>
      ) : (
        <dd className="is-none">{t("settings_request.none")}</dd>
      )}
    </>
  );
}

interface PluginFactsProps {
  frame: PluginRequestFrame;
}

export function PluginFacts({ frame }: PluginFactsProps) {
  const { plugin } = frame;
  return (
    <div className="yui-ask-card__fact">
      <p className="yui-plugin-card__name">{plugin.id}</p>
      <p className="yui-settings-card__why">
        {t("settings_request.why", { why: plugin.description })}
      </p>
      {frame.kind === "remove" ? (
        <p>{t("plugin_request.keys_go")}</p>
      ) : (
        <dl className="yui-plugin-card__facts">
          <Commands plugin={plugin} />
          <Files plugin={plugin} />
          <Names labelKey="plugin_request.env" values={plugin.env} />
          <Names labelKey="plugins.skills_label" values={plugin.skills} />
        </dl>
      )}
      <p className="yui-settings-card__shared">
        {t("plugin_request.source", { name: oneLine(frame.name) })}
      </p>
    </div>
  );
}
