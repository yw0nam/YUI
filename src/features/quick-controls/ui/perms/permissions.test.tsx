// @vitest-environment jsdom
/**
 * permissions.test.tsx — what the user allows, through its facade: the two switches, the monitor
 * list and when it loads, and the same group inside the composer.
 */

import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MonitorInfo } from "../../../../io/window/capture/screen-source-provider";
import type { Logger } from "../../../../logger";
import { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import { createExcludedAppsSettings } from "../../../../settings/playful/excluded-apps-settings";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, renderPage } from "../test-helpers";
import { createPermissions } from "./permissions";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const newSettings = () =>
  createScreenshotSettings({ storage: { load: () => null, save: () => {} } });
// listMonitors is async; let its promise settle inside act before asserting.
const settle = () => act(async () => {});

const pages: { unmount(): void }[] = [];

function build({
  enabled = false,
  listMonitors = vi.fn(async (): Promise<MonitorInfo[]> => [{ index: 0, primary: true }]),
  frontWindowSupported = async () => true,
  screenRecording = async (): Promise<"granted" | "denied" | "unknown"> => "unknown",
  openScreenSettings,
  localAccessSection,
}: {
  enabled?: boolean;
  listMonitors?: () => Promise<MonitorInfo[]>;
  frontWindowSupported?: () => Promise<boolean>;
  screenRecording?: () => Promise<"granted" | "denied" | "unknown">;
  openScreenSettings?: () => void;
  localAccessSection?: () => import("react").ReactNode;
} = {}) {
  const settings = newSettings();
  if (enabled) settings.setEnabled(true);
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const page = renderPage(
    createPermissions({
      settings,
      sourceProvider: {
        listMonitors,
        frontWindowSupported,
        screenRecording,
      },
      connection: { isSet: () => true, subscribe: () => () => {} },
      excludedApps: createExcludedAppsSettings(),
      log,
      openScreenSettings,
      localAccessSection,
    }),
  );
  pages.push(page);
  const view = within(page.el);
  return {
    page,
    settings,
    log,
    listMonitors,
    view,
    switchBtn: page.el.querySelector<HTMLButtonElement>(".yui-screenshot-switch")!,
    // The composer calls this on open.
    open: () => act(async () => page.refresh()),
  };
}

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("createPermissions", () => {
  it("enabling the store while open checks the switch and lists the monitors once", async () => {
    const { settings, listMonitors, switchBtn } = build();

    await act(async () => settings.setEnabled(true));

    expect(switchBtn.getAttribute("aria-checked")).toBe("true");
    expect(listMonitors).toHaveBeenCalledTimes(1);
  });

  it("one attach click while open lists the monitors once", async () => {
    const { log, listMonitors, switchBtn } = build();

    await act(async () => {
      fireEvent.click(switchBtn);
    });

    expect(listMonitors).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith("screenshot_attach_toggle", { enabled: true });
  });

  it("refresh() lists the monitors only while a screen may leave", async () => {
    const off = build();
    off.page.refresh();
    await settle();
    expect(off.listMonitors).not.toHaveBeenCalled();

    const on = build({ enabled: true });
    on.page.refresh();
    await settle();
    expect(on.listMonitors).toHaveBeenCalledTimes(1);
  });

  it("after the page unmounts a store change does not load and the page's switch is gone", async () => {
    const { page, settings, listMonitors } = build();

    page.unmount();
    await act(async () => settings.setEnabled(true));

    expect(listMonitors).not.toHaveBeenCalled();
    expect(document.querySelector(".yui-screenshot-switch")).toBeNull();
  });

  it("renders the injected localAccessSection directly below the screen rows", () => {
    const { page } = build({
      localAccessSection: () => (
        <details className="yui-caution-row yui-local-access" data-test-local-access="true">
          <summary className="yui-caution-row__head">
            <span className="yui-caution-row__title">Files and commands</span>
          </summary>
        </details>
      ),
    });

    const injected = page.el.querySelector<HTMLElement>("[data-test-local-access='true']");
    expect(
      injected?.previousElementSibling?.querySelector(".yui-screenshot-switch"),
    ).not.toBeNull();
  });
});

describe("screenshot request switch", () => {
  it("puts the screenshot switch before the screen request switch on the page", () => {
    const { page } = build();
    const order = [
      ...page.el.querySelectorAll(".yui-screenshot-switch, .yui-screenshot-requests-switch"),
    ].map((el) => el.classList.contains("yui-screenshot-switch"));
    expect(order).toEqual([true, false]);
  });

  it("draws capture on the screenshot row and eye on the screen request row", () => {
    const { page, switchBtn } = build();

    const iconOf = (button: HTMLButtonElement) =>
      button
        .closest(".yui-row")
        ?.querySelector(".yui-row__label [data-icon]")
        ?.getAttribute("data-icon");
    expect(iconOf(switchBtn)).toBe("capture");
    expect(
      iconOf(page.el.querySelector<HTMLButtonElement>(".yui-screenshot-requests-switch")!),
    ).toBe("eye");
  });

  it.each([
    "en",
    "ja",
    "ko",
  ] as const)("mirrors the enabled row, keeps Screen to send hidden when allowed alone, and is named in %s", async (locale) => {
    setLocale(locale);
    const { page, settings, log, listMonitors, switchBtn } = build();
    const button = page.el.querySelector<HTMLButtonElement>(".yui-screenshot-requests-switch")!;
    expect(button.classList.contains("yui-switch")).toBe(true);
    expect(button.getAttribute("role")).toBe("switch");
    expect(button.getAttribute("type")).toBe("button");
    const row = button.closest(".yui-row")!;
    const screenshotRow = switchBtn.closest(".yui-row")!;
    expect([...row.classList].filter((name) => !screenshotRow.classList.contains(name))).toEqual(
      [],
    );
    expect(row.querySelector(".yui-row__main .yui-row__label")?.textContent?.trim()).toBe(
      button.getAttribute("aria-label"),
    );
    expect(button.getAttribute("aria-label")).not.toMatch(/^screenshot\./);
    expect(button.getAttribute("aria-checked")).toBe("false");
    expect(row.querySelector(".yui-row__sub")).toBeNull();
    await act(async () => {
      fireEvent.click(button);
    });
    expect(settings.get().allowRequests).toBe(true);
    expect(settings.get().enabled).toBe(false);
    expect(button.getAttribute("aria-checked")).toBe("true");
    expect(log.info).toHaveBeenCalledWith("screenshot_request_toggle", { allowed: true });
    expect(listMonitors).not.toHaveBeenCalled();
    expect(page.el.querySelector(".yui-monitors")).toBeNull();
    await act(async () => settings.setAllowRequests(false));
    expect(button.getAttribute("aria-checked")).toBe("false");
  });
});

describe("monitor list", () => {
  const TWO = async (): Promise<MonitorInfo[]> => [
    { index: 0, primary: true, width: 1920, height: 1080 },
    { index: 1, width: 2560, height: 1440 },
  ];

  it("renders Window you're using plus one radio per monitor with the current source checked, and follows the store", async () => {
    const { settings, view, open } = build({ enabled: true, listMonitors: TWO });
    await open();

    const radios = view.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios[0]!.getAttribute("aria-checked")).toBe("false");
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    expect(radios[2]!.getAttribute("aria-checked")).toBe("false");

    await act(async () => settings.setSource({ kind: "monitor", index: 1 }));
    expect(radios[1]!.getAttribute("aria-checked")).toBe("false");
    expect(radios[2]!.getAttribute("aria-checked")).toBe("true");
  });

  it("renders the empty notice, and a successful empty result is not requested again", async () => {
    const listMonitors = vi.fn(async (): Promise<MonitorInfo[]> => []);
    const { view, open } = build({ enabled: true, listMonitors });
    await open();

    const notice = view.getByRole("status");
    expect(notice.classList.contains("yui-mon__empty")).toBe(true);
    expect(notice.textContent).toBe("No displays found.");

    await open();
    expect(listMonitors).toHaveBeenCalledTimes(1);
  });

  it("renders the error notice and asks again on the next trigger", async () => {
    const listMonitors = vi
      .fn<() => Promise<MonitorInfo[]>>()
      .mockRejectedValueOnce(new Error("enumeration failed"))
      .mockResolvedValue([{ index: 0, primary: true }]);
    const { view, log, open } = build({ enabled: true, listMonitors });
    await open();

    const notice = view.getByRole("status");
    expect(notice.classList.contains("yui-mon__error")).toBe(true);
    expect(notice.textContent).toBe("Could not load the display list.");
    expect(log.error).toHaveBeenCalledWith("monitor_list_failed", {
      error: "Error: enumeration failed",
    });

    await open();
    expect(listMonitors).toHaveBeenCalledTimes(2);
    expect(view.getAllByRole("radio")).toHaveLength(2);
    expect(view.queryByRole("status")).toBeNull();
  });

  it("picking Window you're using stores front_window and updates the row value", async () => {
    const { page, settings, view, open } = build({ enabled: true, listMonitors: TWO });
    await open();

    const radio = view.queryByRole("radio", { name: "Window you're using" });
    expect(radio).not.toBeNull();

    await act(async () => {
      fireEvent.click(radio!);
    });

    expect(settings.get().source).toEqual({ kind: "front_window" });
    expect(radio!.getAttribute("aria-checked")).toBe("true");
    expect(page.el.querySelector(".yui-disclosure-row__value")?.textContent).toBe(
      "Window you're using",
    );
  });

  it("when front-window capture is not supported, press and arrow store nothing and aria-describedby points only at the macOS line", async () => {
    const { settings, view, open } = build({
      enabled: true,
      listMonitors: TWO,
      frontWindowSupported: async () => false,
    });
    await open();

    const frontRadio = view.getByRole("radio", { name: "Window you're using" });
    const display1 = view.getByRole("radio", { name: /Display 1/ });
    expect(frontRadio.getAttribute("aria-disabled")).toBe("true");
    expect(frontRadio.hasAttribute("disabled")).toBe(false);
    expect([frontRadio.tabIndex, display1.tabIndex]).toEqual([-1, 0]);
    const descIds = (frontRadio.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean);
    expect(descIds.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Needs macOS 14 or newer.",
    ]);

    await act(async () => {
      fireEvent.click(frontRadio);
    });
    expect(settings.get().source).toEqual({ kind: "monitor", index: 0 });

    display1.focus();
    await act(async () => {
      fireEvent.keyDown(display1, { key: "ArrowUp" });
    });
    expect(document.activeElement).toBe(frontRadio);
    expect(settings.get().source).toEqual({ kind: "monitor", index: 0 });
    expect(frontRadio.getAttribute("aria-checked")).toBe("false");
  });

  it("load error with a stored Display 2 keeps it checked, retries via Try again, and focuses the checked radio", async () => {
    const listMonitors = vi
      .fn<() => Promise<MonitorInfo[]>>()
      .mockRejectedValueOnce(new Error("enumeration failed"))
      .mockResolvedValueOnce([
        { index: 0, primary: true, width: 1920, height: 1080 },
        { index: 1, width: 2560, height: 1440 },
      ]);
    const { settings, view, open } = build({ enabled: true, listMonitors });
    const stored = { kind: "monitor", index: 1, label: "Studio Display" } as const;
    await act(async () => settings.setSource(stored));
    await open();

    const fallback = view.getByRole("radio", { name: "Display 2" });
    expect(fallback.getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      fireEvent.click(fallback);
    });
    expect(settings.get().source).toEqual(stored);
    const retry = view.queryByRole("button", { name: "Try again" });
    expect(retry).not.toBeNull();

    retry!.focus();
    await act(async () => {
      fireEvent.click(retry!);
    });
    await settle();

    expect(listMonitors).toHaveBeenCalledTimes(2);
    const loadedDisplay2 = view.getByRole("radio", { name: /Display 2/ });
    expect(loadedDisplay2.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(loadedDisplay2);
  });

  it.each([
    ["denied", true],
    ["unknown", false],
  ] as const)("screen recording %s: shows permission trouble line=%s while keeping the picked source value", async (permission, expectTrouble) => {
    const openScreenSettings = vi.fn();
    const { page, settings, view, open } = build({
      enabled: true,
      listMonitors: TWO,
      screenRecording: async () => permission,
      openScreenSettings,
    });
    await act(async () => settings.setSource({ kind: "front_window" }));
    await open();

    const value = page.el.querySelector(".yui-disclosure-row__value");
    expect(value?.textContent).toBe("Window you're using");
    expect(value?.classList.contains("is-danger")).toBe(expectTrouble);

    const alert = view.queryByRole("alert");
    const link = view.queryByRole("button", { name: "Open screen settings" });
    if (expectTrouble) {
      expect(alert?.textContent).toBe(
        "Screen recording is off for YUI. Turn it on, then quit and reopen YUI.",
      );
      expect(link).not.toBeNull();
      fireEvent.click(link!);
      expect(openScreenSettings).toHaveBeenCalledOnce();
    } else {
      expect(alert).toBeNull();
      expect(link).toBeNull();
    }
  });

  it("keeps one roving Tab stop on the checked radio, or the first radio when none is checked, and arrowing onto a supported radio stores it", async () => {
    const { settings, view, open } = build({ enabled: true, listMonitors: TWO });
    await open();

    const radios = view.getAllByRole("radio");
    // Display 1 is checked initially, so it is the one Tab stop.
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);

    radios[1]!.focus();
    await act(async () => {
      fireEvent.keyDown(radios[1]!, { key: "ArrowDown" });
    });
    expect(document.activeElement).toBe(radios[2]);
    expect(settings.get().source).toEqual({ kind: "monitor", index: 1, label: "Display 2" });
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, 0]);

    // When no listed radio is checked, the first radio becomes the Tab stop.
    await act(async () => settings.setSource({ kind: "monitor", index: 9 }));
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it("re-checks screen recording on entered() and shows the trouble line when permission turns denied", async () => {
    let permission: "granted" | "denied" | "unknown" = "granted";
    const { page, view, open } = build({
      enabled: true,
      listMonitors: TWO,
      screenRecording: async () => permission,
    });
    await open();
    expect(view.queryByRole("alert")).toBeNull();

    permission = "denied";
    await act(async () => page.entered());

    expect(view.getByRole("alert").textContent).toBe(
      "Screen recording is off for YUI. Turn it on, then quit and reopen YUI.",
    );
  });

  it("shows Excluded apps and hides Screen to send when only Let her look at my screen is on", async () => {
    const { page } = build();
    const allowSwitch = page.el.querySelector<HTMLButtonElement>(
      ".yui-screenshot-requests-switch",
    )!;

    await act(async () => {
      fireEvent.click(allowSwitch);
    });

    const summaries = [...page.el.querySelectorAll("summary .yui-row__label")].map(
      (el) => el.textContent,
    );
    expect(summaries).toEqual(["Excluded apps"]);
  });
});

describe("createQuickControls — monitor picker error/empty state", () => {
  let mount: HTMLElement;

  // A timer tick, so the async listMonitors() promise settles before asserting.
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
  });

  // Screenshot attach enabled so open() kicks off loadMonitors immediately.
  async function openQc(extra: Partial<Parameters<typeof createQuickControls>[0]>) {
    const settings = newSettings();
    settings.setEnabled(true);
    const qc = createQuickControls({ ...defaultQcArgs(mount), settings, ...extra });
    await act(async () => {
      qc.open();
      await flush();
    });
    return qc;
  }

  it("renders Window you're using plus one .yui-mon radio per monitor on success, no error/empty row", async () => {
    const qc = await openQc({
      sourceProvider: {
        listMonitors: async () => [
          { index: 0, primary: true, width: 1920, height: 1080 },
          { index: 1, width: 2560, height: 1440 },
        ],
        frontWindowSupported: async () => true,
        screenRecording: async () => "unknown",
      },
    });

    const rows = qc.el.querySelectorAll<HTMLButtonElement>(".yui-mon[role=radio]");
    expect(rows).toHaveLength(3);
    expect(qc.el.querySelector(".yui-mon__error")).toBeNull();
    expect(qc.el.querySelector(".yui-mon__empty")).toBeNull();

    act(() => qc.dispose());
  });

  it("renders an inline error row when listMonitors() rejects", async () => {
    const qc = await openQc({
      sourceProvider: {
        listMonitors: async () => {
          throw new Error("enumeration failed");
        },
        frontWindowSupported: async () => true,
        screenRecording: async () => "unknown",
      },
    });

    const err = qc.el.querySelector<HTMLParagraphElement>(".yui-mon__error");
    expect(err).not.toBeNull();
    expect(err!.getAttribute("role")).toBe("status");
    expect(err!.textContent).toBe("Could not load the display list.");
    expect(qc.el.querySelectorAll(".yui-mon[role=radio]")).toHaveLength(2);

    act(() => qc.dispose());
  });

  it("renders an explicit empty state when listMonitors() resolves to []", async () => {
    const qc = await openQc({
      sourceProvider: {
        listMonitors: async () => [],
        frontWindowSupported: async () => true,
        screenRecording: async () => "unknown",
      },
    });

    const empty = qc.el.querySelector<HTMLParagraphElement>(".yui-mon__empty");
    expect(empty).not.toBeNull();
    expect(empty!.getAttribute("role")).toBe("status");
    expect(empty!.textContent).toBe("No displays found.");
    expect(qc.el.querySelectorAll(".yui-mon[role=radio]")).toHaveLength(2);

    act(() => qc.dispose());
  });

  it("threads localAccessSection from createQuickControls into the Connection tab", async () => {
    const qc = await openQc({
      localAccessSection: () => (
        <details className="yui-caution-row yui-local-access" data-test-local-access="true">
          <summary className="yui-caution-row__head">
            <span className="yui-caution-row__title">Files and commands</span>
          </summary>
        </details>
      ),
    });
    try {
      const injected = qc.el.querySelector<HTMLElement>("[data-test-local-access='true']");
      expect(injected).not.toBeNull();
      expect(
        injected?.previousElementSibling?.querySelector(".yui-screenshot-switch"),
      ).not.toBeNull();
    } finally {
      act(() => qc.dispose());
    }
  });
});
