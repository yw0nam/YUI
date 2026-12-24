// @vitest-environment jsdom
/** reasons-row.test.tsx — Why she speaks up on the Talk first tab: a name and a switch per reason, opened in place to read, edit or delete it. */

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../../../../ui/i18n";
import {
  closePanels,
  openPanel,
  REMEMBER,
  running,
  type Stores,
  WHY,
} from "../noticing/noticing-test-panel";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STUCK = "Where you are stuck";

/** An agent's row that ends on 2026-12-27, a Sunday. */
const agentRow = (stores: Stores): void =>
  stores.speakingReasonsSettings.replaceReasons([
    {
      id: "trip",
      label: "A flight page is open",
      applies: "A page for booking a flight is open.",
      skips: "I already told you once.",
      does: "",
      timing: "now",
      readiness: "low",
      enabled: true,
      until: "2026-12-27",
      once: true,
    },
  ]);

/** Each reason's closed line: its name, its mark, and its switch. */
const lines = (root: HTMLElement): string[] =>
  [...root.querySelectorAll(".yui-disclosure-row")].map((row) =>
    [
      row.querySelector(".yui-row__label")?.textContent,
      row.querySelector(".yui-disclosure-row__value")?.textContent,
      row.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true" ? "on" : "off",
    ]
      .filter(Boolean)
      .join(" | "),
  );

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
});

afterEach(() => {
  closePanels();
  vi.useRealTimers();
});

describe("Why she speaks up", () => {
  it("shows a name and a switch per reason, and counts those that are on", async () => {
    const { why, value, stores } = await openPanel({ stores: running });
    const row = why();
    expect(lines(row.el)).toEqual([
      "What you were looking for | on",
      "Where you are stuck | on",
      "Something you missed | on",
      "Time for a rest | on",
      "Something to chat about | on",
    ]);

    await row.click("switch", STUCK);
    expect(stores.speakingReasonsSettings.get().entries[1]?.enabled).toBe(false);
    expect(value(WHY)).toBe("4");
  });

  it("opens what a reason says, and edits it one click further", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const reason = inside(open(STUCK, why().el));
    expect(reason.text()).toContain("When it appliesThe same error comes back");
    expect(reason.text()).toContain("When it doesn'tYou are in a call");
    expect(reason.text()).toContain("When she says itAt once");
    expect(reason.el.querySelector("textarea")).toBeNull();

    await reason.click("button", "Edit");
    expect(document.activeElement).toBe(reason.field("Name"));
    reason.type("Name", "Going in circles");
    reason.type("When it doesn't", "I am in a call.");
    await reason.click("radio", "When you pause your work");
    await reason.click("radio", "More often");
    await reason.click("button", "Done");

    expect(reason.text()).toContain("When she says itWhen you pause your work · More often");
    expect(document.activeElement).toBe(reason.button("Edit"));
    expect(stores.speakingReasonsSettings.get().entries[1]).toEqual({
      id: "stuck",
      label: "Going in circles",
      applies: "The same error comes back, or you go back and forth between the same two windows.",
      skips: "I am in a call.",
      does: "",
      timing: "break",
      readiness: "high",
      enabled: true,
    });
  });

  it("adds a reason that turns on once it has a name and says when it applies", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const row = why();
    expect(row.text()).not.toContain("New reason");

    await row.click("button", "Add a reason");
    const fresh = inside(open("New reason", row.el));
    expect(document.activeElement).toBe(fresh.field("Name"));
    expect(row.toggle("New reason")).toEqual({ on: false, disabled: true });
    expect(fresh.text()).toContain("Fill in the name and when it applies to turn it on");

    fresh.type("Name", "Recipes");
    fresh.type("When it applies", "I open a recipe page.");
    expect(row.toggle("Recipes")).toEqual({ on: true, disabled: false });
    expect(stores.speakingReasonsSettings.get().entries.at(-1)).toMatchObject({
      label: "Recipes",
      applies: "I open a recipe page.",
      enabled: true,
    });
  });

  it("turns a reason that was on back on once it is filled in again, but not one switched off", async () => {
    const { why, open, inside } = await openPanel({ stores: running });
    const row = why();
    const reason = inside(open(STUCK, row.el));

    await reason.click("button", "Edit");
    reason.type("When it applies", "");
    expect(row.toggle(STUCK)).toEqual({ on: false, disabled: true });
    reason.type("When it applies", "The same error comes back.");
    expect(row.toggle(STUCK)).toEqual({ on: true, disabled: false });

    await row.click("switch", STUCK);
    reason.type("When it applies", "");
    reason.type("When it applies", "The same error comes back.");
    expect(row.toggle(STUCK)).toEqual({ on: false, disabled: false });
  });

  it("deletes a reason after one more question that starts on Cancel, and never on a double-click", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const row = why();
    const reason = inside(open(STUCK, row.el));

    await reason.click("button", "Delete");
    expect(reason.text()).toContain("Delete this reason?");
    expect(document.activeElement).toBe(reason.button("Cancel"));
    await reason.click("button", "Delete", 2);
    expect(stores.speakingReasonsSettings.get().entries).toHaveLength(5);
    await reason.click("button", "Cancel");
    expect(document.activeElement).toBe(reason.button("Delete"));

    await reason.click("button", "Delete");
    await reason.click("button", "Delete");
    expect(stores.speakingReasonsSettings.get().entries.map((r) => r.id)).toEqual([
      "again",
      "missed",
      "late",
      "chat",
    ]);
    expect(document.activeElement?.textContent).toContain("Something you missed");
  });

  it("marks her own reason, tells its end in place, and keeps it when asked", async () => {
    const { why, open, inside, stores } = await openPanel({
      stores: (s) => {
        running(s);
        agentRow(s);
      },
    });
    const row = why();
    expect(lines(row.el)).toEqual(["A flight page is open | Mio added this | on"]);

    const trip = inside(open("A flight page is open", row.el));
    expect(trip.text()).toContain("At once · Less often · Until Sunday · Only once");
    await trip.click("button", "Keep it");

    expect(trip.text()).not.toContain("Until Sunday");
    const [entry] = stores.speakingReasonsSettings.get().entries;
    expect([entry?.by, entry?.until, entry?.once]).toEqual(["agent", undefined, undefined]);
  });

  it("names the most reasons only when the list is full", async () => {
    const { why } = await openPanel({
      stores: (s) => {
        running(s);
        for (let i = 0; i < 24; i++) s.speakingReasonsSettings.addReason();
      },
    });
    const row = why();
    expect(row.text()).not.toContain("fit here");

    await row.click("button", "Add a reason");
    expect(row.text()).toContain("Up to 30 reasons fit here.");
    expect(row.button("Add a reason")?.disabled).toBe(true);
  });

  it("names the longest name only when it is reached", async () => {
    const { why, open, inside } = await openPanel({ stores: running });
    const reason = inside(open(STUCK, why().el));
    await reason.click("button", "Edit");
    reason.type("Name", "a".repeat(79));
    expect(reason.text()).not.toContain("Up to 80 characters fit here.");
    reason.type("Name", "a".repeat(80));
    expect(reason.text()).toContain("Up to 80 characters fit here.");
  });

  it("says why the reasons rest, with the way to change it", async () => {
    const { why, stores } = await openPanel({
      stores: (s) => {
        running(s);
        s.noticingSettings.setEnabled(false);
      },
    });
    const row = why();
    expect(row.text()).toContain("These start once remembering is on.");
    await row.click("button", "Turn it on");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(REMEMBER);
    expect(document.activeElement?.closest("details:not([open])")).toBeNull();

    act(() => {
      stores.noticingSettings.setEnabled(true);
      stores.noticingSettings.setPaused(true);
    });
    expect(row.text()).toContain("Remembering is paused.");
    await row.click("button", "Resume");
    expect(stores.noticingSettings.get()).toMatchObject({ enabled: true, paused: false });
    expect(row.text()).not.toContain("Remembering is paused.");

    act(() => stores.decisionHealthSettings.set({ kind: "refused" }));
    expect(row.text()).toContain("The AI can't be asked right now.");
  });
});
