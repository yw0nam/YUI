// @vitest-environment jsdom
/** general-groups.test.tsx — the display and the user groups, and the help row: the three segments, the name, the replay. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CARD, type PersonaConfig } from "../../../../config/validators/persona/types";
import type { Logger } from "../../../../logger";
import { createTextSizeSettings } from "../../../../settings/appearance/text-size-settings";
import { createThemeSettings } from "../../../../settings/appearance/theme-settings";
import { createUserNameSettings } from "../../../../settings/identity/user-name-settings";
import { getLocale, subscribe as i18nSubscribe, setLocale, t } from "../../../../ui/i18n";
import { renderPage } from "../test-helpers";
import { DisplayGroup } from "./display-group";
import { HelpRow } from "./help/help-row";
import { YouGroup } from "./you-group";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const persona: PersonaConfig = {
  framing: { en: "f", ja: "f", ko: "f" },
  user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
  cards: { en: EMPTY_CARD, ja: EMPTY_CARD, ko: EMPTY_CARD },
};

const memory = () => ({ load: () => null, save: () => {} });

const pages: { unmount(): void }[] = [];

interface Deps {
  themeSettings: ReturnType<typeof createThemeSettings>;
  textSizeSettings: ReturnType<typeof createTextSizeSettings>;
  userNameSettings: ReturnType<typeof createUserNameSettings>;
  getPersona?: () => PersonaConfig;
}

function build(overrides: Partial<Deps> = {}) {
  const deps: Deps = {
    themeSettings: createThemeSettings({ storage: memory() }),
    textSizeSettings: createTextSizeSettings({ storage: memory() }),
    userNameSettings: createUserNameSettings({ storage: memory() }),
    ...overrides,
  };
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const page = renderPage({
    view: () => (
      <div>
        <DisplayGroup
          themeSettings={deps.themeSettings}
          textSizeSettings={deps.textSizeSettings}
          log={log}
        />
        <YouGroup store={deps.userNameSettings} getPersona={deps.getPersona} />
      </div>
    ),
  });
  pages.push(page);
  return { page, ...deps };
}

beforeEach(() => setLocale("en"));

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("the General tab's groups", () => {
  it("reflects and sets the theme", () => {
    const themeSettings = createThemeSettings({ storage: memory() });
    themeSettings.setTheme("hearth");
    const { page } = build({ themeSettings });
    const button = (theme: string) =>
      within(page.el.querySelector<HTMLElement>(".yui-theme-seg")!).getByRole("radio", {
        name: t(`appearance.${theme}`),
      });

    expect(button("hearth")?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(button("system")!);
    expect(themeSettings.get()).toEqual({ theme: "system" });
    expect(button("system")?.getAttribute("aria-checked")).toBe("true");
    expect(button("hearth")?.getAttribute("aria-checked")).toBe("false");
    act(() => themeSettings.setTheme("dawn"));
    expect(button("dawn")?.getAttribute("aria-checked")).toBe("true");
    act(() => themeSettings.setTheme("system"));
    expect(button("system")?.getAttribute("aria-checked")).toBe("true");
  });

  it("sets the text size from its segment and reflects the store", () => {
    const { page, textSizeSettings } = build();
    const button = (label: string) =>
      [...page.el.querySelectorAll<HTMLButtonElement>(".yui-textsize-seg .yui-seg__btn")].find(
        (b) => b.textContent === label,
      );

    expect(button("100%")?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(button("125%")!);
    expect(textSizeSettings.get()).toEqual({ scale: 1.25 });
    expect(button("125%")?.getAttribute("aria-checked")).toBe("true");
    expect(button("100%")?.getAttribute("aria-checked")).toBe("false");
    act(() => textSizeSettings.setScale(0.9));
    expect(button("90%")?.getAttribute("aria-checked")).toBe("true");
    expect(button("125%")?.getAttribute("aria-checked")).toBe("false");
  });

  it("edits the name, shows the fallback word, and follows the store", () => {
    const { page, userNameSettings } = build({ getPersona: () => persona });
    const input = page.el.querySelector<HTMLInputElement>("#yui-user-name")!;

    expect(input.placeholder).toBe("User");
    fireEvent.input(input, { target: { value: "Ren" } });
    expect(userNameSettings.get().name).toBe("Ren");

    act(() => userNameSettings.setName("Aki"));
    expect(input.value).toBe("Aki");
  });

  it("holds the First conversation row last in Help, and its press replays", () => {
    const onReplay = vi.fn();
    const page = renderPage({ view: () => <HelpRow onGuide={vi.fn()} onReplay={onReplay} /> });
    pages.push(page);

    expect(
      [...page.el.querySelectorAll(".yui-row .yui-row__label")].map((l) => l.textContent),
    ).toEqual(["Controls", "What she can do", "First conversation"]);
    const replay = within(page.el).getByRole("button", { name: "Replay the first conversation" });

    act(() => replay.click());

    expect(onReplay).toHaveBeenCalledTimes(1);
  });

  it("carries no First conversation row without a replay handler", () => {
    const page = renderPage({ view: () => <HelpRow onGuide={vi.fn()} /> });
    pages.push(page);

    expect(page.el.querySelector(".yui-help-replay")).toBeNull();
  });

  describe("language picker", () => {
    it("renders a 3-way language segmented control with display names", () => {
      const { page } = build();
      const seg = page.el.querySelector<HTMLElement>(".yui-lang-seg")!;
      expect(seg).not.toBeNull();
      expect(
        within(seg)
          .getAllByRole("radio")
          .map((radio) => radio.textContent),
      ).toEqual(["日本語", "English", "한국어"]);
    });

    it("reflects the current locale as the checked segment on render", () => {
      setLocale("ko");
      const { page } = build();
      const checked = page.el.querySelector<HTMLButtonElement>(
        ".yui-lang-seg .yui-seg__btn[aria-checked='true']",
      )!;
      expect(checked.textContent).toBe("한국어");
    });

    it("clicking a language segment calls setLocale with that locale", () => {
      const { page } = build();
      expect(getLocale()).toBe("en");
      const koBtn = within(page.el.querySelector<HTMLElement>(".yui-lang-seg")!).getByRole(
        "radio",
        {
          name: "한국어",
        },
      );
      fireEvent.click(koBtn);
      expect(getLocale()).toBe("ko");
    });

    it("arrow keys on the language seg move roving focus only — locale is NOT committed", async () => {
      const { page } = build();

      // Watch whether arrow keys call setLocale (subscription notifies on each setLocale).
      let commits = 0;
      const unsub = i18nSubscribe(() => {
        commits += 1;
      });

      const btns = [...page.el.querySelectorAll<HTMLButtonElement>(".yui-lang-seg .yui-seg__btn")];
      expect(btns[1].getAttribute("aria-checked")).toBe("true"); // en
      btns[1].focus();

      fireEvent.keyDown(btns[1], { key: "ArrowRight" });
      await act(async () => {});

      // No commit: locale and aria-checked stay put, only focus and roving tabindex move to ko.
      expect(commits).toBe(0);
      expect(getLocale()).toBe("en");
      expect(btns[1].getAttribute("aria-checked")).toBe("true");
      expect(btns[2].getAttribute("aria-checked")).toBe("false");
      expect(document.activeElement).toBe(btns[2]);
      expect(btns[2].tabIndex).toBe(0);
      expect(btns[1].tabIndex).toBe(-1);

      // ArrowLeft moves focus back to en button only (still no commit).
      fireEvent.keyDown(btns[2], { key: "ArrowLeft" });
      await act(async () => {});
      expect(commits).toBe(0);
      expect(getLocale()).toBe("en");
      expect(document.activeElement).toBe(btns[1]);
      expect(btns[1].tabIndex).toBe(0);

      unsub();
    });

    it("a click on the focused locale button commits setLocale exactly once", async () => {
      const { page } = build();

      let commits = 0;
      const unsub = i18nSubscribe(() => {
        commits += 1;
      });

      const btns = [...page.el.querySelectorAll<HTMLButtonElement>(".yui-lang-seg .yui-seg__btn")];
      // Move focus to ko using arrow keys (no commit).
      btns[1].focus();
      fireEvent.keyDown(btns[1], { key: "ArrowRight" });
      await act(async () => {});
      expect(commits).toBe(0);
      expect(getLocale()).toBe("en");

      // A click on the focused button selects it (exactly once).
      fireEvent.click(btns[2]);
      expect(commits).toBe(1);
      expect(getLocale()).toBe("ko");
      expect(btns[2].getAttribute("aria-checked")).toBe("true");
      expect(btns[1].getAttribute("aria-checked")).toBe("false");

      unsub();
    });
  });
});
