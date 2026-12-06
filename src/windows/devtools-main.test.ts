// @vitest-environment jsdom

import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSettingsBridge } from "../io/bridge/settings-bridge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../logger", () => ({
  initLogger: async () => {},
  createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
}));
// WebGL: the preview reports two clips ready instead of loading a VRM.
const { mountMotionPreview } = vi.hoisted(() => ({
  mountMotionPreview:
    vi.fn<
      typeof import("../features/devtools/ui/motion-preview/motion-preview").mountMotionPreview
    >(),
}));
vi.mock("../features/devtools/ui/motion-preview/motion-preview", () => ({ mountMotionPreview }));

type CorsFetchGlobal = { CORSFetch?: { config: (c: { exclude: RegExp[] }) => void } };

beforeEach(() => {
  const clip = { kind: "ambient", loop: true, priority: 10, interrupt_policy: "replace" } as const;
  mountMotionPreview.mockImplementation(async (view) => {
    view.ready({
      renderer: {} as never,
      registry: {
        idle: { ...clip, vrma_path: "/motions/idle.vrma" },
        wave: { ...clip, vrma_path: "/motions/wave.vrma" },
      },
      variantIds: new Set(),
      emotions: {} as never,
    });
    return { dispose: () => {} };
  });
  // The configs never arrive; the window boots without the bundled context window.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("no configs");
    }),
  );
});

afterEach(async () => {
  window.dispatchEvent(new Event("beforeunload"));
  const { setLocale } = await import("../ui/i18n");
  setLocale("en");
  vi.unstubAllGlobals();
  localStorage.clear();
  delete (globalThis as CorsFetchGlobal).CORSFetch;
});

/** Boots a fresh entry module; the locale setter must come from the same module graph. */
async function bootFresh() {
  document.body.innerHTML = '<div id="app"></div>';
  vi.resetModules();
  await import("./devtools-main");
  const { setLocale } = await import("../ui/i18n");
  await vi.waitFor(() => expect(document.querySelector(".devtools-nav")).not.toBeNull());
  return setLocale;
}

it("reloads when the pet window's preset switch arrives over the settings bridge", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const list = [
    { id: "default", name: "default" },
    { id: "aaaa0001", name: "natsume" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  await bootFresh();
  const pet = createSettingsBridge(undefined, { windowKind: "pet" });

  localStorage.setItem("yui.presets", JSON.stringify({ active: "aaaa0001", list }));
  await pet.emitPresetChanged({ active: "aaaa0001" });

  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  pet.dispose();
}, 15_000);

it("shows a context window another window saved, once it regains focus", async () => {
  await bootFresh();
  act(() => fireEvent.click(screen.getByText("Advanced Settings")));

  localStorage.setItem("yui.endpoints", JSON.stringify({ chat_model_context_window: "32000" }));
  act(() => window.dispatchEvent(new Event("focus")));

  expect(screen.getByLabelText<HTMLInputElement>("Context window (tokens)").value).toBe("32000");
});

/** Switches the locale and waits for the translated header. */
async function toJapanese(setLocale: (l: "ja") => void) {
  await act(async () => setLocale("ja"));
  await vi.waitFor(() =>
    expect(document.querySelector(".devtools-header")?.textContent).toBe("開発者ツール"),
  );
}

interface Focused {
  el: HTMLElement;
  /** What the focused control still holds after the change. */
  kept: () => unknown;
}

it.each<[string, () => Promise<Focused>, unknown]>([
  [
    "the focused advanced input and its in-progress text, which still saves on blur",
    async () => {
      act(() => fireEvent.click(screen.getByText("Advanced Settings")));
      const input = screen.getByLabelText<HTMLInputElement>("Context window (tokens)");
      act(() => input.focus());
      fireEvent.input(input, { target: { value: "64000" } });
      return {
        el: input,
        kept: () => {
          const value = input.value;
          act(() => input.blur());
          const stored = JSON.parse(localStorage.getItem("yui.endpoints") ?? "{}");
          return [value, stored.chat_model_context_window];
        },
      };
    },
    ["64000", "64000"],
  ],
  [
    "focus on the active nav button",
    async () => {
      const advanced = screen.getByText("Advanced Settings");
      act(() => advanced.focus());
      return { el: advanced, kept: () => null };
    },
    null,
  ],
  [
    "the focused motion crossfade select, its selection and its one motion load",
    async () => {
      act(() => fireEvent.click(screen.getByText("Motion Preview")));
      await vi.waitFor(() =>
        expect(screen.queryByRole("combobox", { name: "crossfade" })).not.toBeNull(),
      );
      const select = screen.getByRole("combobox", { name: "crossfade" });
      await act(async () => fireEvent.click(select));
      const wave = [...document.querySelectorAll('[role="option"]')].find(
        (o) => o.textContent === "wave" && !o.closest("[hidden]"),
      )!;
      await act(async () => {
        fireEvent.pointerDown(wave);
        fireEvent.click(wave);
      });
      act(() => select.focus());
      return {
        el: select,
        kept: () => [select.textContent, mountMotionPreview.mock.calls.length],
      };
    },
    ["wave", 1],
  ],
])(
  "keeps %s across a locale change",
  async (_, focus, expected) => {
    const setLocale = await bootFresh();
    const { el, kept } = await focus();

    await toJapanese(setLocale);

    expect(document.activeElement).toBe(el);
    expect(kept()).toEqual(expected);
  },
  15_000,
);

it("keeps its own origin off the cors-fetch proxy", async () => {
  const config = vi.fn();
  (globalThis as CorsFetchGlobal).CORSFetch = { config };
  await bootFresh();

  await vi.waitFor(() => expect(config).toHaveBeenCalledOnce());
  const { exclude } = config.mock.calls[0][0];
  expect(exclude).toHaveLength(1);
  expect(exclude[0].test(`${location.origin}/x`)).toBe(true);
});
