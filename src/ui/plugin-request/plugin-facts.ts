/** The Plugin request card's scrolling body: the plugin, its quoted description, its launch commands, and its files, env and skills. */

import { oneLine } from "../../io/chat/one-line";
import type {
  PluginRequestFrame,
  PluginRequestPlugin,
} from "../../io/chat/tools/plugins/plugin-request-frame";
import { getLocale, t } from "../i18n";

/** Files past this many fold under one "N files" toggle. */
const FILES_SHOWN = 3;

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

const CHEVRON =
  '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function size(bytes: number): string {
  const kb = bytes >= 1024;
  return new Intl.NumberFormat(getLocale(), {
    style: "unit",
    unit: kb ? "kilobyte" : "byte",
    maximumFractionDigits: 1,
  }).format(kb ? bytes / 1024 : bytes);
}

/** The launch commands in mono; on an update each changed one is tagged and shows its old one under it. */
function commands(plugin: PluginRequestPlugin): HTMLElement {
  const block = make("div", "yui-plugin-card__commands");
  const several = plugin.servers.length > 1;
  for (const server of plugin.servers) {
    const label = make("span", "yui-plugin-card__label", t("plugins.fact_command"));
    if (several) label.append(make("span", "yui-plugin-card__tag", server.name));
    if (server.was !== null) {
      label.append(make("span", "yui-plugin-card__tag", t("plugin_request.changed")));
    }
    block.append(label, make("code", "yui-plugin-card__cmd", server.command));
    if (server.was !== null) {
      const was = make("p", "yui-plugin-card__was", `${t("plugin_request.was")} `);
      was.append(make("code", "", server.was));
      block.append(was);
    }
  }
  return block;
}

/** The files the card names: every file on an add, the changed ones on an update. */
function fileRows(plugin: PluginRequestPlugin): { path: string; bytes?: number }[] {
  if (!plugin.filesChanged) return plugin.files;
  return plugin.filesChanged.map((path) => ({
    path,
    bytes: plugin.files.find((file) => file.path === path)?.bytes,
  }));
}

function files(dl: HTMLElement, plugin: PluginRequestPlugin, onToggle: () => void): void {
  const rows = fileRows(plugin);
  const label = make("dt", "", t("plugin_request.files"));
  if (rows.length === 0) {
    const none = plugin.filesChanged ? "plugin_request.files_unchanged" : "settings_request.none";
    dl.append(label, make("dd", "is-none", t(none)));
    return;
  }
  const list = make("ul", "yui-plugin-card__files");
  for (const row of rows) {
    const item = make("li", "");
    item.append(make("span", "", row.path));
    if (row.bytes !== undefined) item.append(make("span", "", size(row.bytes)));
    list.append(item);
  }
  if (rows.length <= FILES_SHOWN) {
    const dd = make("dd", "");
    dd.append(list);
    dl.append(label, dd);
    return;
  }
  const toggle = make("button", "yui-plugin-card__toggle");
  toggle.type = "button";
  toggle.innerHTML = CHEVRON;
  toggle.append(t("plugin_request.files_n", { n: rows.length }));
  toggle.setAttribute("aria-expanded", "false");
  list.hidden = true;
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    list.hidden = !open;
    onToggle();
  });
  const dd = make("dd", "is-span");
  dd.append(toggle, list);
  dl.append(dd);
}

function names(dl: HTMLElement, labelKey: string, values: string[]): void {
  dl.append(
    make("dt", "", t(labelKey)),
    values.length
      ? make("dd", "", values.join(", "))
      : make("dd", "is-none", t("settings_request.none")),
  );
}

/** Fills `body` with the frame's facts; `onToggle` follows the files fold opening or closing. */
export function renderFacts(
  body: HTMLElement,
  frame: PluginRequestFrame,
  onToggle: () => void,
): void {
  const { plugin } = frame;
  body.append(
    make("p", "yui-plugin-card__name", plugin.id),
    make("p", "yui-settings-card__why", t("settings_request.why", { why: plugin.description })),
  );
  if (frame.kind === "remove") {
    body.append(make("p", "yui-settings-card__why", t("plugin_request.keys_go")));
  } else {
    body.append(commands(plugin));
    const dl = make("dl", "yui-plugin-card__facts");
    files(dl, plugin, onToggle);
    names(dl, "plugin_request.env", plugin.env);
    names(dl, "plugins.skills_label", plugin.skills);
    body.append(dl);
  }
  body.append(
    make(
      "p",
      "yui-settings-card__shared",
      t("plugin_request.source", { name: oneLine(frame.name) }),
    ),
  );
}
