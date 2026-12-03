/** The Plugin request card's scrolling body: the plugin, its quoted description, its launch commands, and its files, env and skills. */

import { useLayoutEffect, useState } from "react";
import { oneLine } from "../../io/chat/one-line";
import type {
  PluginRequestFrame,
  PluginRequestPlugin,
} from "../../io/chat/tools/plugins/plugin-request-frame";
import { getLocale, t } from "../i18n";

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

/** The launch commands in mono; on an update each changed one is tagged and shows its old one under it. */
function Commands({ plugin }: { plugin: PluginRequestPlugin }) {
  const several = plugin.servers.length > 1;
  return (
    <div className="yui-plugin-card__commands">
      {plugin.servers.map((server) => [
        <span key={`${server.name}-label`} className="yui-plugin-card__label">
          {t("plugins.fact_command")}
          {several && <span className="yui-plugin-card__tag">{server.name}</span>}
          {server.was !== null && (
            <span className="yui-plugin-card__tag">{t("plugin_request.changed")}</span>
          )}
        </span>,
        <code key={`${server.name}-cmd`} className="yui-plugin-card__cmd">
          {server.command}
        </code>,
        server.was !== null && (
          <p key={`${server.name}-was`} className="yui-plugin-card__was">
            {`${t("plugin_request.was")} `}
            <code>{server.was}</code>
          </p>
        ),
      ])}
    </div>
  );
}

/** The files the card names: every file on an add, the changed ones on an update. */
function fileRows(plugin: PluginRequestPlugin): { path: string; bytes?: number }[] {
  if (!plugin.filesChanged) return plugin.files;
  return plugin.filesChanged.map((path) => ({
    path,
    bytes: plugin.files.find((file) => file.path === path)?.bytes,
  }));
}

const CHEVRON = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M9 6l6 6-6 6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

function Files({ plugin, onToggle }: { plugin: PluginRequestPlugin; onToggle(): void }) {
  const [open, setOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the fold's change re-measures the fades.
  useLayoutEffect(onToggle, [open]);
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
      <button
        type="button"
        className="yui-plugin-card__toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {CHEVRON}
        {t("plugin_request.files_n", { n: rows.length })}
      </button>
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

/** The frame's facts; `onToggle` follows the files fold opening or closing. */
interface PluginFactsProps {
  frame: PluginRequestFrame;
  onToggle(): void;
}

export function PluginFacts({ frame, onToggle }: PluginFactsProps) {
  const { plugin } = frame;
  return (
    <>
      <p className="yui-plugin-card__name">{plugin.id}</p>
      <p className="yui-settings-card__why">
        {t("settings_request.why", { why: plugin.description })}
      </p>
      {frame.kind === "remove" ? (
        <p className="yui-settings-card__why">{t("plugin_request.keys_go")}</p>
      ) : (
        <>
          <Commands plugin={plugin} />
          <dl className="yui-plugin-card__facts">
            <Files plugin={plugin} onToggle={onToggle} />
            <Names labelKey="plugin_request.env" values={plugin.env} />
            <Names labelKey="plugins.skills_label" values={plugin.skills} />
          </dl>
        </>
      )}
      <p className="yui-settings-card__shared">
        {t("plugin_request.source", { name: oneLine(frame.name) })}
      </p>
    </>
  );
}
