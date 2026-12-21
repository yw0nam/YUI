// @vitest-environment jsdom
/** motion-page.test.tsx — the Motion page's gain preview, Playful reactions switch, and excluded apps. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../../../../logger";
import { createLipsyncSettings } from "../../../../settings/avatar/lipsync-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { createExcludedAppsSettings } from "../../../../settings/playful/excluded-apps-settings";
import { setLocale } from "../../../../ui/i18n";
import { renderPage } from "../test-helpers";
import { createMotionPage } from "./motion-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
});

function build(windows = false) {
  setLocale("en");
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const onPreviewEnd = vi.fn();
  const page = renderPage(
    createMotionPage({
      windows,
      idleThrottleSettings: createFlagSettings(true),
      stepAsidePresentationsSettings: createFlagSettings(true),
      lipsync: createLipsyncSettings({ storage: { load: () => null, save: () => {} } }),
      playfulReactionsSettings: createFlagSettings(true),
      mouthTapeSettings: createFlagSettings(true),
      excludedAppsSettings: createExcludedAppsSettings(),
      listOpenApps: async () => [],
      onPreview: vi.fn(),
      onPreviewEnd,
      log,
    }),
  );
  pages.push(page);
  const slider = within(page.el).getByRole("slider");
  act(() => slider.focus());
  return { log, onPreviewEnd, slider, el: page.el };
}

it("shows the presentation row only on Windows", () => {
  expect(
    within(build(true).el).queryByRole("switch", { name: "Step aside in presentations" }),
  ).not.toBeNull();
  expect(
    within(build(false).el).queryByRole("switch", { name: "Step aside in presentations" }),
  ).toBeNull();
});

it("keeps a keyboard preview running until blur, which ends it and logs the gain", () => {
  const { log, onPreviewEnd, slider } = build();

  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(onPreviewEnd).not.toHaveBeenCalled();
  expect(log.info).not.toHaveBeenCalled();

  act(() => slider.blur());
  expect(onPreviewEnd).toHaveBeenCalledOnce();
  expect(log.info).toHaveBeenCalledWith("mouth_gain_change", { gain: 2.1 });
});

it("keeps a preview from a change of the slider's input running until blur", () => {
  const { onPreviewEnd, slider } = build();

  fireEvent.change(slider, { target: { value: "3" } });
  expect(onPreviewEnd).not.toHaveBeenCalled();

  act(() => slider.blur());
  expect(onPreviewEnd).toHaveBeenCalledOnce();
});

describe("Playful reactions and excluded apps", () => {
  const EMPTY_HINT =
    "No excluded apps yet. Add any app where she should stay quiet (for example a game or recording tool).";

  function buildPlayful(
    opts: {
      playful?: boolean;
      excluded?: string[];
      listOpenApps?: () => Promise<readonly string[]>;
    } = {},
  ) {
    setLocale("en");
    const playfulReactionsSettings = createFlagSettings(opts.playful ?? true);
    const mouthTapeSettings = createFlagSettings(true);
    const excludedAppsSettings = createExcludedAppsSettings();
    for (const app of opts.excluded ?? []) excludedAppsSettings.add(app);
    const listOpenApps = opts.listOpenApps ?? (async () => []);
    const page = renderPage(
      createMotionPage({
        windows: false,
        idleThrottleSettings: createFlagSettings(true),
        stepAsidePresentationsSettings: createFlagSettings(true),
        lipsync: createLipsyncSettings({ storage: { load: () => null, save: () => {} } }),
        playfulReactionsSettings,
        mouthTapeSettings,
        excludedAppsSettings,
        listOpenApps,
        onPreview: vi.fn(),
        onPreviewEnd: vi.fn(),
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger,
      }),
    );
    pages.push(page);
    return {
      el: page.el,
      playfulReactionsSettings,
      mouthTapeSettings,
      excludedAppsSettings,
      listOpenApps,
    };
  }

  async function settle(): Promise<void> {
    await act(async () => {
      await new Promise<void>((r) => setTimeout(r, 0));
    });
  }

  const removeButton = (el: HTMLElement, app: string) =>
    within(el).queryByRole("button", { name: `Remove ${app} from excluded apps` });

  it("shows Playful reactions ON by default and dims Excluded apps without disabling it when switched off", () => {
    const { el, playfulReactionsSettings } = buildPlayful({ excluded: ["Blender"] });

    expect(within(el).queryByRole("heading", { name: "Playful reactions" })).not.toBeNull();
    const sw = within(el).queryByRole("switch", { name: "Playful reactions" });
    expect(sw).not.toBeNull();
    expect(sw!.getAttribute("aria-checked")).toBe("true");
    const group = el.querySelector<HTMLElement>(".yui-excluded-apps");
    expect(group).not.toBeNull();
    expect(group!.classList.contains("is-dim")).toBe(false);
    expect(group!.querySelector(".yui-row__label")?.textContent).toBe("Excluded apps");

    fireEvent.click(sw!);
    expect(playfulReactionsSettings.get().enabled).toBe(false);
    expect(sw!.getAttribute("aria-checked")).toBe("false");
    expect(group!.classList.contains("is-dim")).toBe(true);

    const input = within(el).queryByRole("textbox", {
      name: "Excluded app name",
    }) as HTMLInputElement | null;
    const remove = removeButton(el, "Blender") as HTMLButtonElement | null;
    const add = within(el).queryByRole("button", { name: "Add" }) as HTMLButtonElement | null;
    expect(input).not.toBeNull();
    expect(remove).not.toBeNull();
    expect(add).not.toBeNull();
    expect(input!.disabled).toBe(false);
    expect(remove!.disabled).toBe(false);
    fireEvent.change(input!, { target: { value: "OBS Studio" } });
    expect(add!.disabled).toBe(false);
  });

  it("shows the Mouth tape switch ON by default, writes its store off on click, and dims its group without disabling it when Playful reactions is off", () => {
    const { el, playfulReactionsSettings, mouthTapeSettings } = buildPlayful();

    const sw = within(el).queryByRole("switch", { name: "Mouth tape" });
    expect(sw).not.toBeNull();
    expect(sw!.getAttribute("aria-checked")).toBe("true");
    const group = el.querySelector<HTMLElement>(".yui-mouth-tape-group");
    expect(group).not.toBeNull();
    expect(group!.classList.contains("is-dim")).toBe(false);

    fireEvent.click(sw!);
    expect(mouthTapeSettings.get().enabled).toBe(false);
    expect(sw!.getAttribute("aria-checked")).toBe("false");

    const playfulSw = within(el).queryByRole("switch", { name: "Playful reactions" });
    expect(playfulSw).not.toBeNull();
    fireEvent.click(playfulSw!);
    expect(playfulReactionsSettings.get().enabled).toBe(false);
    expect(group!.classList.contains("is-dim")).toBe(true);
    expect((sw as HTMLButtonElement).disabled).toBe(false);
  });

  it("adds an excluded app from the manual input, keeps Add disabled while blank and clears the field after submitting", () => {
    const { el, excludedAppsSettings } = buildPlayful();

    const input = within(el).queryByRole("textbox", {
      name: "Excluded app name",
    }) as HTMLInputElement | null;
    expect(input).not.toBeNull();
    const add = within(el).queryByRole("button", { name: "Add" }) as HTMLButtonElement | null;
    expect(add).not.toBeNull();
    expect(add!.disabled).toBe(true);
    expect(within(el).queryByText(EMPTY_HINT)).not.toBeNull();

    fireEvent.change(input!, { target: { value: "  " } });
    expect(add!.disabled).toBe(true);
    fireEvent.change(input!, { target: { value: "  OBS Studio  " } });
    expect(add!.disabled).toBe(false);

    const form = input!.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(excludedAppsSettings.get()).toEqual(["OBS Studio"]);
    expect(el.querySelector(".yui-excluded-apps__name")?.textContent).toBe("OBS Studio");
    expect(input!.value).toBe("");
    expect(add!.disabled).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(within(el).queryByText(EMPTY_HINT)).toBeNull();

    fireEvent.submit(form!);
    expect(excludedAppsSettings.get()).toEqual(["OBS Studio"]);
  });

  it("removes an excluded app and hands focus to the next remove button, the previous one at the end, or the input when empty", () => {
    const { el, excludedAppsSettings } = buildPlayful({
      excluded: ["Blender", "Counter-Strike", "OBS Studio"],
    });
    const names = () =>
      [...el.querySelectorAll(".yui-excluded-apps__name")].map((node) => node.textContent);
    expect(names()).toEqual(["Blender", "Counter-Strike", "OBS Studio"]);

    const first = removeButton(el, "Blender") as HTMLButtonElement | null;
    expect(first).not.toBeNull();
    act(() => first!.focus());
    fireEvent.click(first!);
    expect(excludedAppsSettings.get()).toEqual(["Counter-Strike", "OBS Studio"]);
    expect(names()).toEqual(["Counter-Strike", "OBS Studio"]);
    const next = removeButton(el, "Counter-Strike");
    expect(next).not.toBeNull();
    expect(document.activeElement).toBe(next);

    const last = removeButton(el, "OBS Studio") as HTMLButtonElement | null;
    expect(last).not.toBeNull();
    act(() => last!.focus());
    fireEvent.click(last!);
    expect(excludedAppsSettings.get()).toEqual(["Counter-Strike"]);
    const previous = removeButton(el, "Counter-Strike");
    expect(previous).not.toBeNull();
    expect(document.activeElement).toBe(previous);

    act(() => previous!.focus());
    fireEvent.click(previous!);
    expect(excludedAppsSettings.get()).toEqual([]);
    expect(within(el).queryByText(EMPTY_HINT)).not.toBeNull();
    const input = within(el).queryByRole("textbox", { name: "Excluded app name" });
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("loads open apps as quick-pick chips, adds a clicked app and drops it from the picks", async () => {
    const listOpenApps = vi.fn(async () => ["Xcode", "OBS Studio", "Safari", "Blender"]);
    const { el, excludedAppsSettings } = buildPlayful({
      excluded: ["Blender"],
      listOpenApps,
    });
    await settle();

    expect(listOpenApps).toHaveBeenCalledOnce();
    const input = within(el).queryByRole("textbox", { name: "Excluded app name" });
    expect(input).not.toBeNull();
    const chipNames = () =>
      [...el.querySelectorAll(".yui-excluded-apps__chip")].map((node) => node.textContent);
    expect(chipNames()).toEqual(["Xcode", "OBS Studio", "Safari"]);

    const chip = within(el).queryByRole("button", { name: "OBS Studio" });
    expect(chip).not.toBeNull();
    fireEvent.click(chip!);
    expect(excludedAppsSettings.get()).toEqual(["Blender", "OBS Studio"]);
    expect(within(el).queryByRole("button", { name: "OBS Studio" })).toBeNull();
    expect(chipNames()).toEqual(["Xcode", "Safari"]);
    expect(document.activeElement).toBe(input);
  });

  const loadOutcomes: [string, () => Promise<readonly string[]>, string[]][] = [
    ["lists nothing", async () => [], []],
    [
      "rejects",
      async () => {
        throw new Error("list_windows failed");
      },
      ["list_windows failed"],
    ],
  ];

  it.each(
    loadOutcomes,
  )("hides the open-app quick picks cleanly when the loader %s", async (_, listOpenApps, leaked) => {
    const { el } = buildPlayful({ listOpenApps });
    await settle();

    expect(within(el).queryByRole("textbox", { name: "Excluded app name" })).not.toBeNull();
    expect(el.querySelector(".yui-excluded-apps__chip")).toBeNull();
    expect(el.querySelector(".yui-stack")).toBeNull();
    expect(el.querySelector("[role='alert']")).toBeNull();
    for (const text of leaked) expect(el.textContent).not.toContain(text);
  });

  it("keeps the draft and disables the add controls when the excluded-apps cap is reached", async () => {
    const excluded = Array.from({ length: 64 }, (_, index) => `App ${index}`);
    const { el, excludedAppsSettings } = buildPlayful({
      excluded,
      listOpenApps: async () => ["Safari"],
    });
    await settle();

    const input = within(el).queryByRole("textbox", {
      name: "Excluded app name",
    }) as HTMLInputElement | null;
    expect(input).not.toBeNull();
    const add = within(el).queryByRole("button", { name: "Add" }) as HTMLButtonElement | null;
    expect(add).not.toBeNull();
    const chip = within(el).queryByRole("button", { name: "Safari" }) as HTMLButtonElement | null;
    expect(chip).not.toBeNull();
    expect(chip!.disabled).toBe(true);

    fireEvent.change(input!, { target: { value: "Fresh App" } });
    expect(add!.disabled).toBe(true);
    const form = input!.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(excludedAppsSettings.get()).toHaveLength(64);
    expect(excludedAppsSettings.includes("Fresh App")).toBe(false);
    expect(input!.value).toBe("Fresh App");
    expect(document.activeElement).toBe(input);
  });
});
