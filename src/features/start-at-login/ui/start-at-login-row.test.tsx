// @vitest-environment jsdom
/** start-at-login-row.test.tsx — the Start at login row through createStartAtLoginRow over a fake login item. */

import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Os } from "../../../tauri-env";
import { setLocale } from "../../../ui/i18n";
import type { LoginItem, LoginItemState } from "../io/login-item";
import { createStartAtLoginRow } from "./start-at-login-row";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => setLocale("en"));

afterEach(() => {
  act(() => cleanup());
  document.body.innerHTML = "";
});

/** Mounts the row over a system that reports `reported`; `answer` decides what a set comes to. */
async function mountRow(
  reported: LoginItemState,
  { os = "macos", answer }: { os?: Os; answer?: () => Promise<LoginItemState> } = {},
) {
  const system = { reported, read: async (): Promise<LoginItemState> => system.reported };
  const sets: boolean[] = [];
  const openSettings = vi.fn();
  const loginItem: LoginItem = {
    read: () => system.read(),
    set: (on) => {
      sets.push(on);
      return answer ? answer() : Promise.resolve(system.reported);
    },
    openSettings,
  };
  const row = createStartAtLoginRow({ loginItem, os });
  const { container } = render(row());
  await act(async () => {});
  return {
    system,
    sets,
    openSettings,
    container,
    text: () => container.textContent,
    /** The switch as the user finds it, or null with no switch on the page. */
    toggle: () => {
      const el = within(container).queryByRole<HTMLButtonElement>("switch");
      return el && { on: el.getAttribute("aria-checked") === "true", disabled: el.disabled };
    },
    flip: () => act(async () => void fireEvent.click(within(container).getByRole("switch"))),
    focusWindow: () => act(async () => void fireEvent.focus(window)),
    clickLink: (name: string) => fireEvent.click(within(container).getByRole("button", { name })),
  };
}

describe("createStartAtLoginRow", () => {
  it.each<
    [LoginItemState, Os, { toggle: { on: boolean; disabled: boolean } | null; text: string }]
  >([
    [
      "on",
      "macos",
      {
        toggle: { on: true, disabled: false },
        text: "Start at loginStarts YUI when you log in to this computer.",
      },
    ],
    [
      "off",
      "macos",
      {
        toggle: { on: false, disabled: false },
        text: "Start at loginStarts YUI when you log in to this computer.",
      },
    ],
    [
      "blocked",
      "macos",
      {
        toggle: { on: false, disabled: false },
        text: "Start at loginStarts YUI when you log in to this computer.Turned off in System Settings. Open Login Items",
      },
    ],
    [
      "blocked",
      "windows",
      {
        toggle: { on: false, disabled: false },
        text: "Start at sign-inStarts YUI when you sign in to this computer.Turned off in Windows settings. Open Startup settings",
      },
    ],
    [
      "unsupported",
      "macos",
      {
        toggle: { on: false, disabled: true },
        text: "Start at loginStarts YUI when you log in to this computer.Needs macOS 13 or later.",
      },
    ],
    ["unavailable", "macos", { toggle: null, text: "" }],
  ])("shows what the system reports: %s on %s", async (reported, os, shown) => {
    const row = await mountRow(reported, { os });

    expect({ toggle: row.toggle(), text: row.text() }).toEqual(shown);
  });

  it("says the system refused a turn-on, with the way to its settings, until the next read", async () => {
    const row = await mountRow("off", { answer: () => Promise.reject(new Error("refused")) });

    expect(row.toggle()).toEqual({ on: false, disabled: false });
    await row.flip();
    expect(row.toggle()).toEqual({ on: false, disabled: false });
    expect(row.text()).toBe(
      "Start at loginStarts YUI when you log in to this computer.YUI could not be added to the login items. Try the switch again.Open Login Items",
    );
    expect(
      row.container.querySelector('.yui-check__err [data-icon="warn"]')?.getAttribute("width"),
    ).toBe("18");
    row.clickLink("Open Login Items");
    expect(row.openSettings).toHaveBeenCalledOnce();

    await row.focusWindow();
    expect(row.text()).toBe("Start at loginStarts YUI when you log in to this computer.");
  });

  it("says the system refused a turn-off, and stays on, until the next read", async () => {
    const row = await mountRow("on", { answer: () => Promise.reject(new Error("refused")) });

    expect(row.toggle()).toEqual({ on: true, disabled: false });
    await row.flip();
    expect(row.sets).toEqual([false]);
    expect(row.toggle()).toEqual({ on: true, disabled: false });
    expect(row.text()).toBe(
      "Start at loginStarts YUI when you log in to this computer.YUI could not be removed from the login items. Try the switch again.Open Login Items",
    );

    await row.focusWindow();
    expect(row.text()).toBe("Start at loginStarts YUI when you log in to this computer.");
  });

  it("finds a change made in the system when the window takes focus", async () => {
    const row = await mountRow("on");

    expect(row.toggle()).toEqual({ on: true, disabled: false });
    row.system.reported = "blocked";
    await row.focusWindow();
    expect(row.toggle()).toEqual({ on: false, disabled: false });
    row.clickLink("Open Login Items");
    expect(row.openSettings).toHaveBeenCalledOnce();
  });

  it("holds the switch still while a set is pending, then follows its answer", async () => {
    let settle = (_state: LoginItemState): void => {};
    const answer = new Promise<LoginItemState>((resolve) => {
      settle = resolve;
    });
    const row = await mountRow("off", { answer: () => answer });

    expect(row.toggle()).toEqual({ on: false, disabled: false });
    await row.flip();
    expect(row.toggle()).toEqual({ on: false, disabled: true });
    await row.flip();
    await row.focusWindow();
    expect(row.toggle()).toEqual({ on: false, disabled: true });
    expect(row.sets).toEqual([true]);

    await act(async () => settle("on"));
    expect(row.toggle()).toEqual({ on: true, disabled: false });
  });

  it("keeps a set's answer over a read that began before it and ends after", async () => {
    let settle = (_state: LoginItemState): void => {};
    const answer = new Promise<LoginItemState>((resolve) => {
      settle = resolve;
    });
    let finishRead = (_state: LoginItemState): void => {};
    const row = await mountRow("off", { answer: () => answer });
    row.system.read = () =>
      new Promise((resolve) => {
        finishRead = resolve;
      });

    await row.flip();
    await row.focusWindow();
    await act(async () => settle("on"));
    await act(async () => finishRead("off"));
    expect(row.toggle()).toEqual({ on: true, disabled: false });
  });
});
