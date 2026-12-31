// @vitest-environment jsdom
/** decision-health-settings.test.ts — the last answer's kind, kept across windows. */

import { beforeEach, describe, expect, it } from "vitest";
import { createSettingsStores } from "../settings-stores";

beforeEach(() => {
  localStorage.clear();
});

describe("decisionHealthSettings", () => {
  it("starts at ok and shows another window a used-up quota with its reset time", () => {
    const { decisionHealthSettings } = createSettingsStores();
    expect(decisionHealthSettings.get()).toEqual({ kind: "ok" });

    const usedUp = { kind: "used_up", resetsAt: "2026-12-24T08:00:00.000Z" } as const;
    decisionHealthSettings.set(usedUp);

    expect(createSettingsStores().decisionHealthSettings.get()).toEqual(usedUp);
  });

  it("stamps a used-up quota with no reset time and keeps its time across a restart", () => {
    const at = new Date(2026, 11, 23, 15, 0, 0).getTime();
    const first = createSettingsStores({ now: () => at }).decisionHealthSettings;
    first.set({ kind: "used_up" });

    expect(first.get()).toEqual({
      kind: "used_up",
      usedUpAt: new Date(at).toISOString(),
    });
    expect(createSettingsStores({ now: () => at + 60_000 }).decisionHealthSettings.get()).toEqual({
      kind: "used_up",
      usedUpAt: new Date(at).toISOString(),
    });
  });

  it.each([
    ["an unknown kind", { kind: "broken" }],
    ["a reset time that is no date", { kind: "used_up", resetsAt: "soon" }],
  ])("falls back to ok on a stored value with %s", (_name, stored) => {
    localStorage.setItem("yui.decision-health", JSON.stringify(stored));

    expect(createSettingsStores().decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });
});
