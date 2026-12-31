import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrayLabels } from "../../io/window/tray-labels";
import { setLocale } from "../../ui/i18n";
import { wireTrayLabels } from "./wire-tray-labels";

const EN: TrayLabels = {
  step_aside: "Step aside",
  resume: "Resume",
  dnd: "Rest",
  click_through: "Click-through",
  tooltip_stepped_aside: "YUI · Stepped aside (click to Resume)",
  settings: "Settings…",
  terminal: "Terminal",
  quit: "Quit YUI",
};

const KO: TrayLabels = {
  step_aside: "자리 비우기",
  resume: "복귀",
  dnd: "쉬기",
  click_through: "마우스 투과",
  tooltip_stepped_aside: "YUI · 자리 비우기 중 (클릭해서 복귀)",
  settings: "설정…",
  terminal: "터미널",
  quit: "YUI 종료",
};

function setup(initial: TrayLabels = EN) {
  let current = initial;
  const listeners = new Set<() => void>();
  const unsubSpies: Array<ReturnType<typeof vi.fn<() => void>>> = [];
  const subscribeLocale = (cb: () => void) => {
    listeners.add(cb);
    const spy = vi.fn(() => {
      listeners.delete(cb);
    });
    unsubSpies.push(spy);
    return spy;
  };
  const setLabels = vi.fn(async (_labels: TrayLabels) => {});
  const log = { warn: vi.fn() };
  const dispose = wireTrayLabels({
    getLabels: () => current,
    subscribeLocale,
    setLabels,
    log,
  });
  return {
    setLabels,
    log,
    unsubSpies,
    dispose,
    switchTo(next: TrayLabels) {
      current = next;
      for (const cb of listeners) cb();
    },
  };
}

describe("wireTrayLabels", () => {
  afterEach(() => setLocale("en"));

  it.each([
    ["en", "Rest"],
    ["ko", "쉬기"],
    ["ja", "休む"],
  ] as const)("names the tray's Rest check as the Character menu names Rest (%s)", (locale, name) => {
    setLocale(locale);
    const setLabels = vi.fn(async (_labels: TrayLabels) => {});

    wireTrayLabels({ subscribeLocale: () => () => {}, setLabels, log: { warn: vi.fn() } });

    expect(setLabels.mock.calls[0]![0].dnd).toBe(name);
  });

  it("sends the tray labels immediately on boot", () => {
    const { setLabels } = setup(EN);

    expect(setLabels).toHaveBeenCalledExactlyOnceWith(EN);
  });

  it("re-sends the tray labels whenever the locale changes", () => {
    const { setLabels, switchTo } = setup(EN);

    switchTo(KO);

    expect(setLabels.mock.calls).toEqual([[EN], [KO]]);
  });

  it("logs a warning and does not throw when setLabels rejects", async () => {
    const setLabels = vi.fn(async () => {
      throw new Error("tray not ready");
    });
    const log = { warn: vi.fn() };

    wireTrayLabels({
      getLabels: () => EN,
      subscribeLocale: () => () => {},
      setLabels,
      log,
    });
    await vi.waitFor(() =>
      expect(log.warn).toHaveBeenCalledWith("tray_labels_set_failed", {
        error: "Error: tray not ready",
      }),
    );
  });

  it("unsubscribes cleanly when dispose is called", () => {
    const { setLabels, switchTo, unsubSpies, dispose } = setup(EN);

    dispose();
    switchTo(KO);

    expect(unsubSpies).toHaveLength(1);
    expect(unsubSpies[0]).toHaveBeenCalledOnce();
    expect(setLabels).toHaveBeenCalledTimes(1);
  });
});
