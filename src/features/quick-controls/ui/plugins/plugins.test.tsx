// @vitest-environment jsdom
/**
 * plugins.test.tsx — the plugin rows over the MCP host's snapshot, catalog and commands.
 */

import { createEvent, within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CatalogEntry,
  PluginErrorCode,
  PluginHostPlugin,
  PluginHostServer,
  PluginHostSnapshot,
} from "../../../../io/mcp-host/mcp-host";
import { setLocale } from "../../../../ui/i18n";
import { fakePlugins, renderPage, stubClipboard } from "../test-helpers";
import { createPlugins, type Plugins } from "./plugins";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const server = (
  pluginId: string,
  name: string,
  over: Partial<PluginHostServer> = {},
): PluginHostServer => ({
  id: `${pluginId}/${name}`,
  name,
  status: "running",
  phase: null,
  reason: null,
  command: `/plugins/${pluginId}/bin/${name} --stdio`,
  ...over,
});

const plugin = (over: Partial<PluginHostPlugin> & { id: string }): PluginHostPlugin => ({
  version: "0.1.0",
  description: null,
  source: "official",
  path: `/plugins/${over.id}`,
  enabled: true,
  consented: true,
  error: null,
  servers: [],
  tools: [],
  skills: [],
  hidden: [],
  ...over,
});

const SNAPSHOT: PluginHostSnapshot = {
  revision: 1,
  plugins: [
    plugin({
      id: "browser",
      servers: [server("browser", "browser")],
      hidden: [{ kind: "tool", name: "browser", holder: "builtin" }],
    }),
    plugin({ id: "yui-test", source: "local", servers: [server("yui-test", "main")] }),
    plugin({
      id: "weather",
      version: "0.4.1",
      source: "community",
      consented: false,
      servers: [server("weather", "weather", { status: "stopped" })],
    }),
  ],
};

const CATALOG: CatalogEntry[] = [
  { id: "weather", source: "community", version: "0.5.0", summary: "Weather.", error: null },
  { id: "calendar-ics", source: "community", version: "0.2.3", summary: "Events.", error: null },
];

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const pages: (Plugins & { unmount(): void })[] = [];

function mountPage(snapshot: PluginHostSnapshot | null = SNAPSHOT) {
  const fake = fakePlugins(snapshot);
  fake.manage.catalog.mockResolvedValue(CATALOG);
  const page = renderPage(
    createPlugins({
      host: fake.host,
      manage: fake.manage,
      connection: { isSet: () => true, subscribe: () => () => {} },
      log,
    }),
  );
  pages.push(page);
  return { ...fake, page };
}

/** Enters the page and lets the catalog load settle. */
async function enter(page: Plugins): Promise<void> {
  await act(async () => {
    page.entered();
  });
}

const group = (el: HTMLElement, id: string): HTMLElement =>
  el.querySelector(`[data-pid="${id}"]`)!.closest<HTMLElement>(".yui-disclosure-row")!;

describe("createPlugins", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    act(() => {
      for (const page of pages.splice(0)) {
        page.unmount();
        page.dispose();
      }
    });
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("lists the installed plugins and the catalog entries not installed", async () => {
    const { page, manage } = mountPage();
    await enter(page);

    expect(
      Array.from(page.el.querySelectorAll<HTMLElement>("[data-pid]"), (g) => g.dataset.pid),
    ).toEqual(["browser", "yui-test", "weather"]);
    expect(group(page.el, "browser").querySelector(".yui-plg-hid")?.textContent).toBe(
      "Hidden tool browser: a built-in tool uses this name",
    );
    const weather = group(page.el, "weather");
    const weatherScope = within(weather);
    act(() => {
      fireEvent.click(weatherScope.getByRole("button", { name: "Allow again…" }));
    });
    expect(weather.querySelector(".yui-plg-consent__q")?.textContent).toBe(
      "The update changed its contents. Run it again?",
    );
    expect(weather.querySelector(".yui-plg-sv")).toBeNull();
    act(() => {
      fireEvent.click(weatherScope.getByRole("button", { name: "Update to v0.5.0" }));
    });
    expect(manage.install).toHaveBeenCalledWith("weather");
    within(page.el).getByRole("button", { name: "Install calendar-ics" });
    expect(within(page.el).queryByRole("button", { name: "Install weather" })).toBeNull();
  });

  it("draws each source's badge and its consent warning as sticker icons", async () => {
    const fresh = (id: string, source: PluginHostPlugin["source"]) =>
      plugin({ id, source, enabled: false, consented: false });
    const { page } = mountPage({
      revision: 1,
      plugins: [
        plugin({ id: "official-one", source: "official" }),
        fresh("community-one", "community"),
        fresh("local-one", "local"),
        plugin({ id: "agent-one", source: "agent", addedBy: "nobody" }),
      ],
    });
    await enter(page);

    const iconOf = (el: Element | null | undefined) =>
      el?.querySelector("[data-icon]")?.getAttribute("data-icon");
    expect(
      Object.fromEntries(
        ["official-one", "community-one", "local-one", "agent-one"].map((id) => [
          id,
          iconOf(group(page.el, id).querySelector(".yui-plg-badge")),
        ]),
      ),
    ).toEqual({
      "official-one": "seal",
      "community-one": "people",
      "local-one": "folder",
      "agent-one": "agent",
    });

    for (const id of ["community-one", "local-one"]) {
      act(() => {
        fireEvent.click(within(group(page.el, id)).getByRole("switch", { name: id }));
      });
    }
    const warningsOf = (id: string) =>
      [...group(page.el, id).querySelectorAll(".yui-plg-consent .yui-plg-warn")].map(iconOf);
    expect(warningsOf("community-one")).toEqual(["shield", "warn"]);
    expect(warningsOf("local-one")).toEqual(["shield", "folder"]);
  });

  it("asks consent with the launch command, then lists the declared tools once started", async () => {
    const fresh = plugin({
      id: "calendar-ics",
      enabled: false,
      consented: false,
      servers: [server("calendar-ics", "calendar-ics", { status: "stopped" })],
    });
    const { page, manage, emit } = mountPage({ revision: 1, plugins: [fresh] });
    manage.enable.mockImplementation(async () => {
      emit({
        revision: 2,
        plugins: [
          {
            ...fresh,
            enabled: true,
            consented: true,
            servers: [server("calendar-ics", "calendar-ics")],
            tools: [
              {
                name: "calendar_today",
                server: "calendar-ics/calendar-ics",
                description: "Today's events.",
                inputSchema: {},
                meta: null,
              },
            ],
          },
        ],
      });
    });

    act(() => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("switch", {
          name: "calendar-ics",
        }),
      );
    });
    const consent = group(page.el, "calendar-ics").querySelector<HTMLElement>(".yui-plg-consent")!;
    expect(consent.querySelector(".yui-plg-cmd")?.textContent).toBe(
      "/plugins/calendar-ics/bin/calendar-ics --stdio",
    );

    await act(async () => {
      fireEvent.click(within(consent).getByRole("button", { name: "Allow" }));
    });
    expect(manage.enable).toHaveBeenCalledWith("calendar-ics");
    expect(
      Array.from(
        group(page.el, "calendar-ics").querySelectorAll(".yui-plg-consent .yui-plg-tools__name"),
        (n) => n.textContent,
      ),
    ).toEqual(["calendar_today"]);
  });

  it("keeps the switch off while a plugin's step-1 consent is open", () => {
    const fresh = plugin({
      id: "calendar-ics",
      enabled: false,
      consented: false,
      servers: [server("calendar-ics", "calendar-ics", { status: "stopped" })],
    });
    const { page } = mountPage({ revision: 1, plugins: [fresh] });
    const toggle = () =>
      within(group(page.el, "calendar-ics")).getByRole("switch", { name: "calendar-ics" });
    const panel = () => group(page.el, "calendar-ics").querySelector(".yui-plg-consent");

    act(() => {
      fireEvent.click(toggle());
    });
    expect(panel()).not.toBeNull();
    expect(toggle().getAttribute("aria-checked")).toBe("false");

    act(() => {
      fireEvent.click(toggle());
    });
    expect(panel()).toBeNull();
  });

  it("shows the failed panel when a server fails after enable has resolved", async () => {
    const fresh = plugin({
      id: "calendar-ics",
      enabled: false,
      consented: false,
      servers: [server("calendar-ics", "calendar-ics", { status: "stopped" })],
    });
    const { page, manage, emit } = mountPage({ revision: 1, plugins: [fresh] });
    const started = (status: PluginHostServer["status"], revision: number) => ({
      revision,
      plugins: [
        {
          ...fresh,
          enabled: true,
          consented: true,
          servers: [server("calendar-ics", "calendar-ics", { status })],
        },
      ],
    });
    manage.enable.mockImplementation(async () => emit(started("starting", 2)));
    const question = () =>
      group(page.el, "calendar-ics").querySelector(".yui-plg-consent__q")?.textContent;

    act(() => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("switch", {
          name: "calendar-ics",
        }),
      );
    });
    await act(async () => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("button", { name: "Allow" }),
      );
    });
    // enable has resolved and the page has settled while the snapshot still says starting.
    act(() => emit(started("failed", 3)));

    expect(question()).toBe("Some servers could not start.");
  });

  it("shows an install rejection as the host sent it, with a Retry that installs again", async () => {
    const { page, manage } = mountPage();
    manage.install.mockRejectedValue("checksum mismatch: x");
    await enter(page);

    await act(async () => {
      fireEvent.click(within(page.el).getByRole("button", { name: "Install calendar-ics" }));
    });
    const error = page.el.querySelector<HTMLElement>(".yui-plg-err")!;
    expect(error.querySelector(".yui-plg-err__text")?.textContent).toBe(
      "Could not install. checksum mismatch: x",
    );

    await act(async () => {
      fireEvent.click(within(error).getByRole("button", { name: "Retry" }));
    });
    expect(manage.install.mock.calls).toEqual([["calendar-ics"], ["calendar-ics"]]);
  });

  it.each<{
    code: PluginErrorCode;
    hostText: string;
    sentence: string;
    retry: boolean;
  }>([
    {
      code: "network_error",
      hostText: "download failed: connection reset by peer",
      sentence: "Couldn't get it from the internet. Check your connection and try again.",
      retry: true,
    },
    {
      code: "checksum_mismatch",
      hostText: "checksum mismatch: calendar-ics-0.2.3.zip",
      sentence:
        "The downloaded file doesn't match the published one, so it wasn't installed. Try again.",
      retry: true,
    },
    {
      code: "incompatible_platform",
      hostText: "no plugin build for this platform: calendar-ics",
      sentence: "This plugin has no version for this computer.",
      retry: false,
    },
  ])("shows a coded install failure's sentence, folds the host text behind Details, and gates Retry: $code", async ({
    code,
    hostText,
    sentence,
    retry,
  }) => {
    const clipboard = stubClipboard();
    const { page, manage } = mountPage();
    manage.install.mockRejectedValue({ code, message: hostText });
    await enter(page);

    await act(async () => {
      fireEvent.click(within(page.el).getByRole("button", { name: "Install calendar-ics" }));
    });
    const error = page.el.querySelector<HTMLElement>(".yui-plg-err")!;
    const scope = within(error);

    expect(scope.queryByText(sentence)).not.toBeNull();
    expect(scope.queryByText(hostText)).toBeNull();
    expect(scope.queryByRole("button", { name: "Retry" }) !== null).toBe(retry);

    const details = scope.getByRole("button", { name: "Details" });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      fireEvent.click(details);
    });
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(scope.getByText(hostText).textContent).toBe(hostText);

    await act(async () => {
      fireEvent.click(scope.getByRole("button", { name: "Copy error" }));
    });
    expect(clipboard.writes).toEqual([hostText]);
  });

  it("shows a timed-out server's sentence with Retry, and its reason after Details", () => {
    const reason = "timed out after 30000 ms";
    const { page, manage } = mountPage({
      revision: 1,
      plugins: [
        plugin({
          id: "herdr",
          servers: [
            server("herdr", "herdr", {
              status: "failed",
              phase: "initialize",
              reason,
              code: "start_timeout",
            }),
          ],
        }),
      ],
    });
    const sv = group(page.el, "herdr").querySelector<HTMLElement>(".yui-plg-sv")!;
    const scope = within(sv);

    expect(scope.queryByText("The server didn't start in time. Try again.")).not.toBeNull();
    expect(scope.queryByText(reason)).toBeNull();
    expect(scope.queryByRole("button", { name: "Retry" })).not.toBeNull();

    act(() => {
      fireEvent.click(scope.getByRole("button", { name: "Details" }));
    });
    expect(scope.getByText(reason).textContent).toBe(reason);

    act(() => {
      fireEvent.click(scope.getByRole("button", { name: "Retry" }));
    });
    expect(manage.retry.mock.calls).toEqual([["herdr/herdr"]]);
  });

  it("retries an unreadable catalog entry by reloading the list and disables Retry until it arrives", async () => {
    const unreadable: CatalogEntry = {
      id: "daily-digest",
      source: "community",
      version: null,
      summary: null,
      error: "plugin catalog unavailable: error sending request",
      code: "network_error",
    };
    let resolveReload: (entries: CatalogEntry[]) => void = () => {};
    const { page, manage } = mountPage();
    manage.catalog.mockResolvedValueOnce([unreadable]).mockImplementationOnce(
      () =>
        new Promise<CatalogEntry[]>((resolve) => {
          resolveReload = resolve;
        }),
    );
    await enter(page);

    const error = page.el.querySelector<HTMLElement>(".yui-plg-err")!;
    expect(
      within(error).queryByText(
        "Couldn't get it from the internet. Check your connection and try again.",
      ),
    ).not.toBeNull();
    const retry = within(error).queryByRole<HTMLButtonElement>("button", { name: "Retry" });
    expect(retry).not.toBeNull();
    expect(retry!.disabled).toBe(false);

    act(() => {
      fireEvent.click(retry!);
    });
    expect(manage.catalog).toHaveBeenCalledTimes(2);
    expect(within(error).getByRole<HTMLButtonElement>("button", { name: "Retry" }).disabled).toBe(
      true,
    );

    await act(async () => {
      resolveReload([unreadable]);
    });
    expect(within(error).getByRole<HTMLButtonElement>("button", { name: "Retry" }).disabled).toBe(
      false,
    );
  });

  it("shows a catalog load failure's sentence, and Retry loads the list again", async () => {
    const { page, manage } = mountPage();
    manage.catalog.mockRejectedValueOnce({
      code: "network_error",
      message: "plugin catalog unavailable: error sending request",
    });
    await enter(page);

    const error = page.el.querySelector<HTMLElement>(".yui-plg-err")!;
    const scope = within(error);
    expect(
      scope.queryByText("Couldn't get it from the internet. Check your connection and try again."),
    ).not.toBeNull();
    expect(scope.queryByText("plugin catalog unavailable: error sending request")).toBeNull();

    await act(async () => {
      fireEvent.click(scope.getByRole("button", { name: "Retry" }));
    });
    expect(manage.catalog).toHaveBeenCalledTimes(2);
    within(page.el).getByRole("button", { name: "Install calendar-ics" });
  });

  it("shows an update refused for this computer as its sentence and offers no Retry", async () => {
    const weather = plugin({ id: "weather", version: "0.4.1", source: "community" });
    const { page, manage } = mountPage({ revision: 1, plugins: [weather] });
    manage.install.mockRejectedValueOnce({
      code: "incompatible_platform",
      message: "no plugin build for this platform: weather",
    });
    await enter(page);

    await act(async () => {
      fireEvent.click(
        within(group(page.el, "weather")).getByRole("button", { name: "Update to v0.5.0" }),
      );
    });

    const error = group(page.el, "weather").querySelector<HTMLElement>(".yui-plg-err")!;
    const scope = within(error);
    expect(scope.queryByText("This plugin has no version for this computer.")).not.toBeNull();
    expect(scope.queryByText("no plugin build for this platform: weather")).toBeNull();
    expect(scope.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(manage.install.mock.calls).toEqual([["weather"]]);
  });

  it("deletes a plugin only after its inline confirm", () => {
    const { page, manage } = mountPage();

    act(() => {
      fireEvent.click(within(group(page.el, "browser")).getByRole("button", { name: "Delete" }));
    });
    expect(manage.remove).not.toHaveBeenCalled();
    const confirm = group(page.el, "browser").querySelector<HTMLElement>(".yui-confirm")!;
    expect(confirm.querySelector(".yui-confirm__q")?.textContent).toBe(
      "Delete browser's code and data?",
    );
    expect(document.activeElement).toBe(within(confirm).getByRole("button", { name: "Cancel" }));

    act(() => {
      fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    });
    expect(manage.remove.mock.calls).toEqual([["browser"]]);
  });

  it("keeps the plugin remove confirm a group that fades in", () => {
    const { page } = mountPage();

    act(() => {
      fireEvent.click(within(group(page.el, "browser")).getByRole("button", { name: "Delete" }));
    });
    const confirm = group(page.el, "browser").querySelector<HTMLElement>(".yui-confirm")!;
    const wrapper = confirm.parentElement!;
    expect([wrapper.getAttribute("role"), wrapper.classList.contains("yui-keyed-enter")]).toEqual([
      "group",
      true,
    ]);
  });

  it("shows a failed delete at the foot of the Installed section after the plugin left the list", async () => {
    const { page, manage, emit } = mountPage();
    manage.remove.mockImplementation(async () => {
      emit({ revision: 2, plugins: SNAPSHOT.plugins.filter((p) => p.id !== "browser") });
      throw "os error 5";
    });

    act(() => {
      fireEvent.click(within(group(page.el, "browser")).getByRole("button", { name: "Delete" }));
    });
    await act(async () => {
      fireEvent.click(
        within(group(page.el, "browser").querySelector<HTMLElement>(".yui-confirm")!).getByRole(
          "button",
          { name: "Delete" },
        ),
      );
    });

    expect(page.el.querySelector(".yui-plg-err__text")?.textContent).toBe(
      "Could not delete it. os error 5",
    );
    expect(page.el.querySelector('[data-pid="browser"]')).toBeNull();
  });

  it("clears a failed delete's error once a plugin is installed", async () => {
    const { page, manage, emit } = mountPage();
    manage.remove.mockImplementation(async () => {
      emit({ revision: 2, plugins: SNAPSHOT.plugins.filter((p) => p.id !== "browser") });
      throw "os error 5";
    });
    await enter(page);
    act(() => {
      fireEvent.click(within(group(page.el, "browser")).getByRole("button", { name: "Delete" }));
    });
    await act(async () => {
      fireEvent.click(
        within(group(page.el, "browser").querySelector<HTMLElement>(".yui-confirm")!).getByRole(
          "button",
          { name: "Delete" },
        ),
      );
    });
    expect(page.el.querySelector(".yui-plg-err")).not.toBeNull();

    await act(async () => {
      fireEvent.click(within(page.el).getByRole("button", { name: "Install calendar-ics" }));
    });

    expect(manage.install.mock.calls).toEqual([["calendar-ics"]]);
    expect(page.el.querySelector(".yui-plg-err")).toBeNull();
  });

  it("shows a plugin's description as text", () => {
    const description = "<img src=x onerror=alert(1)>";
    const { page } = mountPage({ revision: 1, plugins: [plugin({ id: "p1", description })] });

    const sum = group(page.el, "p1").querySelector(".yui-plg-sum")!;
    expect(sum.textContent).toBe(description);
    expect(page.el.querySelector("img")).toBeNull();
  });

  it("shows which character added an agent plugin and its launch command", () => {
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({ active: "aaaa0001", list: [{ id: "aaaa0001", name: "Hana" }] }),
    );
    const { page } = mountPage({
      revision: 1,
      plugins: [
        plugin({
          id: "notes",
          source: "agent",
          addedBy: "aaaa0001",
          servers: [server("notes", "notes")],
        }),
      ],
    });

    const notes = group(page.el, "notes");
    expect(notes.querySelector(".yui-plg-badge")?.textContent).toBe("Added by Hana");
    expect(notes.querySelector(".yui-plg-cmd")?.textContent).toBe(
      "/plugins/notes/bin/notes --stdio",
    );
  });

  it("says an agent added the plugin when the preset that added it is no longer listed", () => {
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({ active: "aaaa0001", list: [{ id: "aaaa0001", name: "Hana" }] }),
    );
    const { page } = mountPage({
      revision: 1,
      plugins: [plugin({ id: "notes", source: "agent", addedBy: "3fa9c2e1" })],
    });

    expect(group(page.el, "notes").querySelector(".yui-plg-badge")?.textContent).toBe(
      "Added by an agent",
    );
  });

  it("says a running plugin's tool count once, on the tools disclosure", () => {
    const { page } = mountPage({
      revision: 1,
      plugins: [
        plugin({
          id: "yui-test",
          source: "local",
          servers: [server("yui-test", "main")],
          tools: ["t1", "t2", "t3", "t4"].map((name) => ({
            name,
            server: "yui-test/main",
            description: null,
            inputSchema: {},
            meta: null,
          })),
          skills: [{ name: "s1", description: "Skill." }],
        }),
      ],
    });

    expect(group(page.el, "yui-test").querySelector(".yui-plg-sv__state")?.textContent).toBe(
      "Running",
    );
    expect(group(page.el, "yui-test").querySelector(".yui-plg-disc")?.textContent).toBe(
      "Tools: 4, skills: 1",
    );
  });

  it("fades a block that appears after the page's first render, and not one already there", () => {
    const { page } = mountPage({
      revision: 1,
      plugins: [
        plugin({
          id: "yui-test",
          source: "local",
          servers: [server("yui-test", "main")],
          tools: [
            {
              name: "t1",
              server: "yui-test/main",
              description: null,
              inputSchema: {},
              meta: null,
            },
          ],
        }),
      ],
    });
    const installed = group(page.el, "yui-test");
    expect(installed.querySelector("[data-pid]")!.classList.contains("yui-keyed-enter")).toBe(
      false,
    );

    act(() => {
      fireEvent.click(within(installed).getByRole("button", { name: "Tools: 1" }));
    });

    expect(
      installed
        .querySelector(".yui-plg-tools")!
        .parentElement!.classList.contains("yui-keyed-enter"),
    ).toBe(true);
  });

  it("shows Checking… when a check joins the catalog load in flight", () => {
    const { page, manage } = mountPage();
    manage.catalog.mockReturnValue(new Promise<CatalogEntry[]>(() => {}));
    act(() => {
      page.entered();
    });
    within(page.el).getByRole("button", { name: "Check for updates" });

    act(() => {
      fireEvent.click(within(page.el).getByRole("button", { name: "Check for updates" }));
    });

    expect(page.el.querySelector(".yui-plg-catalog .yui-plg-busy")?.textContent).toBe("Checking…");
  });

  it("closes the remove confirm on Escape and keeps the key from the window", () => {
    const { page } = mountPage();
    const browser = group(page.el, "browser");

    act(() => {
      fireEvent.click(within(browser).getByRole("button", { name: "Delete" }));
    });
    const cancel = within(browser.querySelector<HTMLElement>(".yui-confirm")!).getByRole("button", {
      name: "Cancel",
    });
    const event = createEvent.keyDown(cancel, { key: "Escape" });

    fireEvent(cancel, event);

    expect(browser.querySelector(".yui-confirm")).toBeNull();
    expect(event.defaultPrevented).toBe(true);
  });

  it("keeps no step-2 panel when the switch turns the plugin off while enable runs", async () => {
    const fresh = plugin({
      id: "calendar-ics",
      enabled: false,
      consented: false,
      servers: [server("calendar-ics", "calendar-ics", { status: "stopped" })],
    });
    const { page, manage, emit } = mountPage({ revision: 1, plugins: [fresh] });
    let settleEnable: () => void = () => {};
    manage.enable.mockImplementation(async () => {
      emit({
        revision: 2,
        plugins: [
          {
            ...fresh,
            enabled: true,
            consented: true,
            servers: [server("calendar-ics", "calendar-ics")],
          },
        ],
      });
      await new Promise<void>((resolve) => {
        settleEnable = resolve;
      });
    });

    act(() => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("switch", {
          name: "calendar-ics",
        }),
      );
    });
    act(() => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("button", { name: "Allow" }),
      );
    });
    act(() => {
      fireEvent.click(
        within(group(page.el, "calendar-ics")).getByRole("switch", {
          name: "calendar-ics",
        }),
      );
    });
    await act(async () => {
      settleEnable();
    });

    expect(group(page.el, "calendar-ics").querySelector(".yui-plg-consent")).toBeNull();
    expect(manage.disable).toHaveBeenCalledWith("calendar-ics");
  });

  it.each([
    "Escape",
    "Cancel",
    "Allow",
    "OK",
  ] as const)("returns focus to the plugin switch when the consent panel closes via %s", async (action) => {
    const fresh = plugin({
      id: "calendar-ics",
      enabled: false,
      consented: false,
      servers: [server("calendar-ics", "calendar-ics", { status: "stopped" })],
    });
    const { page, manage, emit } = mountPage({ revision: 1, plugins: [fresh] });
    manage.enable.mockImplementation(async () => {
      emit({
        revision: 2,
        plugins: [
          {
            ...fresh,
            enabled: true,
            consented: true,
            servers: [server("calendar-ics", "calendar-ics")],
          },
        ],
      });
    });
    const row = group(page.el, "calendar-ics");
    const toggle = within(row).getByRole("switch", { name: "calendar-ics" });
    act(() => {
      fireEvent.click(toggle);
    });
    const consent = () => row.querySelector<HTMLElement>(".yui-plg-consent")!;

    if (action === "OK") {
      await act(async () => {
        fireEvent.click(within(consent()).getByRole("button", { name: "Allow" }));
      });
    }

    const target = within(consent()).getByRole("button", {
      name: action === "Escape" ? "Cancel" : action,
    });
    target.focus();
    expect(document.activeElement).toBe(target);

    await act(async () => {
      if (action === "Escape") {
        fireEvent.keyDown(target, { key: "Escape" });
      } else {
        fireEvent.click(target);
      }
    });

    expect(document.activeElement).toBe(toggle);
  });
});
