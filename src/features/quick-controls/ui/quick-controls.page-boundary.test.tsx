// @vitest-environment jsdom
/**
 * A settings page that fails to render keeps the panel usable: the page area shows the fallback,
 * the rail and search keep working, the page renders again when selected, and one line is logged.
 */

import { fireEvent } from "@testing-library/react";
import { act, createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginHostPlugin, PluginHostSnapshot } from "../../../io/mcp-host/mcp-host";
import type { SettingsTab } from "../../../settings/panels/settings-tabs";
import { createPresetRegistry } from "../../../settings/preset/preset-registry";
import type { TabsHandle } from "../../../ui/controls/tabs";
import type { TooltipHostHandle } from "../../../ui/controls/tooltip";
import { setLocale } from "../../../ui/i18n";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { createQuickControls } from "./quick-controls";
import { SettingsPanel, type SettingsSearchHandle } from "./settings-panel";
import type { TabController } from "./tabs/tab-controller";
import { defaultQcArgs, fakePlugins } from "./test-helpers";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock(
  "../../../logger",
  () => ({ createLogger: () => log }) satisfies Partial<typeof import("../../../logger")>,
);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const plugin = (id: string): PluginHostPlugin => ({
  id,
  version: "0.1.0",
  description: null,
  source: "official",
  path: `/plugins/${id}`,
  enabled: true,
  consented: true,
  error: null,
  servers: [],
  tools: [],
  skills: [],
  hidden: [],
});

const snapshot = (revision: number, ids: string[]): PluginHostSnapshot => ({
  revision,
  plugins: ids.map(plugin),
});

/** A fake host whose snapshot read throws while `fault.current` is set. */
function brokenPlugins(initial: PluginHostSnapshot) {
  const fake = fakePlugins(initial);
  const read = fake.host.snapshot;
  const fault = { on: true };
  fake.host.snapshot = () => {
    if (fault.on) throw new Error("unreadable plugin snapshot");
    return read();
  };
  return { ...fake, fault };
}

describe("createQuickControls — a settings page that fails to render", () => {
  let mount: HTMLElement;
  let roots: { unmount(): void }[];

  beforeEach(() => {
    mount = document.body.appendChild(document.createElement("div"));
    roots = [];
    log.error.mockClear();
    setLocale("en");
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.clear();
  });

  afterEach(() => {
    act(() => {
      for (const qc of roots.splice(0)) qc.unmount();
    });
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    localStorage.clear();
  });

  function build(extra: Partial<Parameters<typeof createQuickControls>[0]>) {
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: createPresetRegistry(),
      ...extra,
    });
    roots.push({ unmount: qc.dispose });
    return qc;
  }

  const tab = (el: HTMLElement, page: string) =>
    el.querySelector<HTMLButtonElement>(`#yui-tab-${page}`)!;
  const panel = (el: HTMLElement, page: string) =>
    el.querySelector<HTMLElement>(`#yui-panel-${page}`)!;

  it("keeps the tabs, the search and the preset strip while the failed tab shows the fallback", () => {
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "aaaa0001",
        list: [
          { id: "default", name: "default" },
          { id: "aaaa0001", name: "natsume" },
        ],
      }),
    );
    const { host, manage } = brokenPlugins(snapshot(1, ["one"]));
    const qc = build({ plugins: { host, manage } });
    qc.open();

    expect(panel(qc.el, "connection")).not.toBeNull();
    const connection = panel(qc.el, "connection");
    const title = qc.el.querySelector<HTMLElement>(".yui-tabpanel__title")!;
    const fallback = connection.querySelector<HTMLElement>(".yui-root-fallback")!;
    expect(fallback.querySelector(".yui-root-fallback__title")?.textContent).toBe(
      "Could not load this page",
    );
    // The tab's title line stays above the fallback.
    expect(title.textContent).toBe("Talk first");
    expect(title.compareDocumentPosition(fallback) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(qc.el.querySelector(".yui-preset")).not.toBeNull();

    const generalTab = tab(qc.el, "general");
    act(() => generalTab.click());
    expect(generalTab.getAttribute("aria-selected")).toBe("true");
    expect(panel(qc.el, "general").hidden).toBe(false);
    expect(panel(qc.el, "general").querySelector(".yui-lang-seg")).not.toBeNull();

    const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
    act(() => {
      fireEvent.change(input, { target: { value: "language" } });
    });
    expect(
      panel(qc.el, "general").querySelector(".yui-row.is-match .yui-row__label")?.textContent,
    ).toBe("Language");

    act(() => tab(qc.el, "connection").click());
    expect(panel(qc.el, "connection").hidden).toBe(false);
    expect(panel(qc.el, "connection").querySelector(".yui-root-fallback")).not.toBeNull();
  });

  it("renders a page again when it is selected, and its live updates arrive once it recovers", async () => {
    const fake = brokenPlugins(snapshot(1, ["one"]));
    // The catalog never settles, so only the host's emission can redraw the page.
    fake.manage.catalog.mockReturnValue(new Promise<never>(() => {}));
    fake.fault.on = false;
    const qc = build({ plugins: { host: fake.host, manage: fake.manage } });
    qc.open();
    expect(panel(qc.el, "connection").querySelector('[data-pid="one"]')).not.toBeNull();

    // The committed page fails on its next render, so its boundary unmounts it.
    fake.fault.on = true;
    await act(async () => {
      fake.emit(snapshot(1, ["one"]));
    });
    expect(panel(qc.el, "connection")).not.toBeNull();
    expect(panel(qc.el, "connection").querySelector(".yui-root-fallback")).not.toBeNull();

    expect(tab(qc.el, "general")).not.toBeNull();
    act(() => tab(qc.el, "general").click());
    fake.fault.on = false;

    act(() => tab(qc.el, "connection").click());
    expect(panel(qc.el, "connection").querySelector(".yui-root-fallback")).toBeNull();
    expect(panel(qc.el, "connection").querySelector('[data-pid="one"]')).not.toBeNull();

    await act(async () => {
      fake.emit(snapshot(2, ["two"]));
      await Promise.resolve();
    });
    expect(panel(qc.el, "connection").querySelector('[data-pid="two"]')).not.toBeNull();
  });

  it("logs one render_failed for the failed page, never one for the panel root", () => {
    const { host, manage } = brokenPlugins(snapshot(1, ["one"]));
    const qc = build({ plugins: { host, manage } });
    qc.open();

    expect(log.error.mock.calls.filter(([event]) => event === "render_failed")).toEqual([
      ["render_failed", expect.objectContaining({ root: "settings-page:connection" })],
    ]);
    expect(log.error).not.toHaveBeenCalledWith(
      "render_failed",
      expect.objectContaining({ root: "settings-panel" }),
    );
  });

  // Every page factory builds a pageStack element, so only the panel's own view map can throw here.
  it("keeps the panel when a tab's view factory itself throws", () => {
    const el = document.body.appendChild(document.createElement("div"));
    const fine = (scope: "character" | "all") => ({ scope, view: () => <div /> });
    roots.push(
      mountReactRoot(
        el,
        <SettingsPanel
          tabs={
            {
              talk: fine("all"),
              voice: fine("character"),
              character: fine("character"),
              movement: fine("all"),
              connection: {
                scope: "character",
                view: () => {
                  throw new Error("bad view factory");
                },
              },
              general: fine("all"),
            } as unknown as Record<SettingsTab, TabController>
          }
          initial="connection"
          handle={createRef<TabsHandle>()}
          onSelect={() => {}}
          tooltip={createRef<TooltipHostHandle>()}
          dropHost={createRef<HTMLDivElement>()}
          root={el}
          search={createRef<SettingsSearchHandle>()}
        />,
        { name: "settings-panel", title: "root_fallback.settings_title" },
      ),
    );

    expect(el.querySelector(".yui-tabs")).not.toBeNull();
    expect(el.querySelector(".yui-search__input")).not.toBeNull();
    expect(el.querySelector("#yui-panel-connection .yui-root-fallback__title")?.textContent).toBe(
      "Could not load this page",
    );
    expect(log.error.mock.calls.filter(([event]) => event === "render_failed")).toEqual([
      ["render_failed", expect.objectContaining({ root: "settings-page:connection" })],
    ]);
  });
});
