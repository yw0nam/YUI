// @vitest-environment jsdom
/** excluded-apps-list.test.tsx — the excluded-apps list itself: manual add, remove focus handoff, open-app picks and the cap. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { createExcludedAppsSettings } from "../../../../../settings/playful/excluded-apps-settings";
import { ExcludedAppsList } from "./excluded-apps-list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function build(
  opts: {
    excluded?: string[];
    listOpenApps?: () => Promise<readonly string[]>;
    dimmed?: boolean;
  } = {},
) {
  const settings = createExcludedAppsSettings();
  for (const app of opts.excluded ?? []) settings.add(app);
  const excludedApps = {
    get: settings.get,
    add: settings.add,
    remove: settings.remove,
    includes: settings.includes,
    isFull: settings.isFull,
    subscribe: (cb: () => void) => settings.subscribe(() => cb()),
  };
  const listOpenApps = opts.listOpenApps ?? (async () => []);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      <ExcludedAppsList
        excludedApps={excludedApps}
        listOpenApps={listOpenApps}
        revision={0}
        dimmed={opts.dimmed ?? false}
      />,
    ),
  );
  return {
    el: host,
    settings,
    listOpenApps,
  };
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
}

const removeButton = (el: HTMLElement, app: string) =>
  within(el).queryByRole("button", { name: `Remove ${app} from excluded apps` });

it("dims the list while kept editable when Playful reactions is off", () => {
  const { el } = build({ excluded: ["Blender"], dimmed: true });

  const list = el.querySelector<HTMLElement>(".yui-excluded-apps");
  expect(list?.classList.contains("is-dim")).toBe(true);
  expect(list?.querySelector(".yui-row__label")?.textContent).toBe("Excluded apps");
  const input = within(el).queryByRole("textbox", {
    name: "Excluded app name",
  }) as HTMLInputElement | null;
  const remove = removeButton(el, "Blender") as HTMLButtonElement | null;
  expect(input).not.toBeNull();
  expect(remove).not.toBeNull();
  expect(input!.disabled).toBe(false);
  expect(remove!.disabled).toBe(false);
});

it("adds an excluded app from the manual input, keeps Add disabled while blank and clears the field after submitting", () => {
  const { el, settings } = build();

  const input = within(el).queryByRole("textbox", {
    name: "Excluded app name",
  }) as HTMLInputElement | null;
  expect(input).not.toBeNull();
  const add = within(el).queryByRole("button", { name: "Add" }) as HTMLButtonElement | null;
  expect(add).not.toBeNull();
  expect(add!.disabled).toBe(true);
  expect(el.querySelector(".yui-excluded-apps__name")).toBeNull();

  fireEvent.change(input!, { target: { value: "  " } });
  expect(add!.disabled).toBe(true);
  fireEvent.change(input!, { target: { value: "  OBS Studio  " } });
  expect(add!.disabled).toBe(false);

  const form = input!.closest("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form!);
  expect(settings.get()).toEqual(["OBS Studio"]);
  expect(el.querySelector(".yui-excluded-apps__name")?.textContent).toBe("OBS Studio");
  expect(input!.value).toBe("");
  expect(add!.disabled).toBe(true);
  expect(document.activeElement).toBe(input);

  fireEvent.submit(form!);
  expect(settings.get()).toEqual(["OBS Studio"]);
});

it("removes an excluded app and hands focus to the next remove button, the previous one at the end, or the input when empty", () => {
  const { el, settings } = build({
    excluded: ["Blender", "Counter-Strike", "OBS Studio"],
  });
  const names = () =>
    [...el.querySelectorAll(".yui-excluded-apps__name")].map((node) => node.textContent);
  expect(names()).toEqual(["Blender", "Counter-Strike", "OBS Studio"]);

  const first = removeButton(el, "Blender") as HTMLButtonElement | null;
  expect(first).not.toBeNull();
  act(() => first!.focus());
  fireEvent.click(first!);
  expect(settings.get()).toEqual(["Counter-Strike", "OBS Studio"]);
  expect(names()).toEqual(["Counter-Strike", "OBS Studio"]);
  const next = removeButton(el, "Counter-Strike");
  expect(next).not.toBeNull();
  expect(document.activeElement).toBe(next);

  const last = removeButton(el, "OBS Studio") as HTMLButtonElement | null;
  expect(last).not.toBeNull();
  act(() => last!.focus());
  fireEvent.click(last!);
  expect(settings.get()).toEqual(["Counter-Strike"]);
  const previous = removeButton(el, "Counter-Strike");
  expect(previous).not.toBeNull();
  expect(document.activeElement).toBe(previous);

  act(() => previous!.focus());
  fireEvent.click(previous!);
  expect(settings.get()).toEqual([]);
  expect(el.querySelector(".yui-excluded-apps__name")).toBeNull();
  const input = within(el).queryByRole("textbox", { name: "Excluded app name" });
  expect(input).not.toBeNull();
  expect(document.activeElement).toBe(input);
});

it("loads open apps as quick-pick chips, adds a clicked app and drops it from the picks", async () => {
  const listOpenApps = vi.fn(async () => ["Xcode", "OBS Studio", "Safari", "Blender"]);
  const { el, settings } = build({ excluded: ["Blender"], listOpenApps });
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
  expect(settings.get()).toEqual(["Blender", "OBS Studio"]);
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
  const { el } = build({ listOpenApps });
  await settle();

  expect(within(el).queryByRole("textbox", { name: "Excluded app name" })).not.toBeNull();
  expect(el.querySelector(".yui-excluded-apps__chip")).toBeNull();
  expect(el.querySelector(".yui-stack")).toBeNull();
  expect(el.querySelector("[role='alert']")).toBeNull();
  for (const text of leaked) expect(el.textContent).not.toContain(text);
});

it("keeps the draft and disables the add controls when the excluded-apps cap is reached", async () => {
  const excluded = Array.from({ length: 64 }, (_, index) => `App ${index}`);
  const { el, settings } = build({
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
  expect(settings.get()).toHaveLength(64);
  expect(settings.includes("Fresh App")).toBe(false);
  expect(input!.value).toBe("Fresh App");
  expect(document.activeElement).toBe(input);
});
