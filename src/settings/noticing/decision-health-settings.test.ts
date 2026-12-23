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

  it.each([
    ["an unknown kind", { kind: "broken" }],
    ["a reset time that is no date", { kind: "used_up", resetsAt: "soon" }],
  ])("falls back to ok on a stored value with %s", (_name, stored) => {
    localStorage.setItem("yui.decision-health", JSON.stringify(stored));

    expect(createSettingsStores().decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });
});
