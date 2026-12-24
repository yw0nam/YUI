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

const STUCK = "Stuck";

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
      "Looking for something again | on",
      "Stuck | on",
      "Missed message | on",
      "Doing it by hand, again | on",
      "About to slip up | on",
      "Having a hard time | on",
      "Working too long | on",
      "Fun to enjoy together | on",
    ]);

    await row.click("switch", STUCK);
    expect(stores.speakingReasonsSettings.get().entries[1]?.enabled).toBe(false);
    expect(value(WHY)).toBe("7");
  });

  it("opens what a reason says, and edits it one click further", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const reason = inside(open(STUCK, why().el));
    expect(reason.text()).toContain("WhenI'm still on something I said won't work");
    expect(reason.text()).toContain("Except whenI said it's solved");
    expect(reason.text()).toContain("Do thisLook for a fix");
    expect(reason.text()).toContain("TimingAs usual");
    expect(reason.el.querySelector("textarea")).toBeNull();

    await reason.click("button", "Edit");
    expect(document.activeElement).toBe(reason.field("Name"));
    reason.type("Name", "Going in circles");
    reason.type("Except when", "I am in a call.");
    reason.type("Do this", "Look it up.");
    await reason.click("radio", "On a break");
    await reason.click("radio", "Often");
    await reason.click("button", "Done");

    expect(reason.text()).toContain("TimingOn a break · Often");
    expect(document.activeElement).toBe(reason.button("Edit"));
    expect(stores.speakingReasonsSettings.get().entries[1]).toEqual({
      id: "stuck",
      label: "Going in circles",
      applies:
        "I'm still on something I said won't work or I can't figure out, or I keep searching for the same problem",
      skips: "I am in a call.",
      does: "Look it up.",
      timing: "break",
      readiness: "high",
      enabled: true,
    });
  });

  it("lets the user make a reason urgent, and says what that means only then", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const reason = inside(open(STUCK, why().el));
    const hint = "Only for urgent things. She stays quiet during Focus and do not disturb.";

    await reason.click("button", "Edit");
    expect(reason.text()).not.toContain(hint);
    await reason.click("radio", "Right away");

    expect(reason.text()).toContain(hint);
    expect(stores.speakingReasonsSettings.get().entries[1]?.timing).toBe("urgent");
  });

  it.each([
    ["tomorrow", "2026-12-24", "Back tomorrow", true],
    ["a later day", "2026-12-27", "Back on Sunday", false],
  ])("says that a reason Back on %s, and turns it back on when asked", async (_day, rest_until, said, today) => {
    const { why, open, inside, stores } = await openPanel({
      stores: (s) => {
        running(s);
        s.speakingReasonsSettings.updateReason("stuck", { rest_until });
      },
    });
    const row = why();
    expect(lines(row.el)[1]).toBe(`Stuck | ${said} | on`);

    const reason = inside(open(STUCK, row.el));
    const sentence = "You said it's fine, so she won't bring this up today.";
    expect(reason.text().includes(sentence)).toBe(today);

    await row.click("switch", STUCK);
    expect(lines(row.el)[1]).toBe("Stuck | off");
    await row.click("switch", STUCK);
    await reason.click("button", "Turn back on");

    expect(lines(row.el)[1]).toBe("Stuck | on");
    expect(stores.speakingReasonsSettings.get().entries[1]?.rest_until).toBeUndefined();
    expect(document.activeElement?.textContent).toContain(STUCK);
  });

  it("adds a reason that turns on once it has a name and says when it applies", async () => {
    const { why, open, inside, stores } = await openPanel({ stores: running });
    const row = why();
    expect(row.text()).not.toContain("New reason");

    await row.click("button", "Add a reason");
    const fresh = inside(open("New reason", row.el));
    expect(document.activeElement).toBe(fresh.field("Name"));
    expect(row.toggle("New reason")).toEqual({ on: false, disabled: true });
    expect(fresh.text()).toContain("Add a name and a situation to turn it on");

    fresh.type("Name", "Recipes");
    fresh.type("When", "I open a recipe page.");
    expect(row.toggle("Recipes")).toEqual({ on: true, disabled: false });
    expect(stores.speakingReasonsSettings.get().entries.at(-1)).toMatchObject({
      label: "Recipes",
      applies: "I open a recipe page.",
      timing: "break",
      readiness: "normal",
      enabled: true,
    });
  });

  it("turns a reason that was on back on once it is filled in again, but not one switched off", async () => {
    const { why, open, inside } = await openPanel({ stores: running });
    const row = why();
    const reason = inside(open(STUCK, row.el));

    await reason.click("button", "Edit");
    reason.type("When", "");
    expect(row.toggle(STUCK)).toEqual({ on: false, disabled: true });
    reason.type("When", "The same error comes back.");
    expect(row.toggle(STUCK)).toEqual({ on: true, disabled: false });

    await row.click("switch", STUCK);
    reason.type("When", "");
    reason.type("When", "The same error comes back.");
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
    expect(stores.speakingReasonsSettings.get().entries).toHaveLength(8);
    await reason.click("button", "Cancel");
    expect(document.activeElement).toBe(reason.button("Delete"));

    await reason.click("button", "Delete");
    await reason.click("button", "Delete");
    expect(stores.speakingReasonsSettings.get().entries.map((r) => r.id)).toEqual([
      "again",
      "missed",
      "repeat",
      "danger",
      "heart",
      "late",
      "share",
    ]);
    expect(document.activeElement?.textContent).toContain("Missed message");
  });

  it("marks her own reason, tells its end in place, and keeps it when asked", async () => {
    const { why, open, inside, stores } = await openPanel({
      stores: (s) => {
        running(s);
        agentRow(s);
      },
    });
    const row = why();
    expect(lines(row.el)).toEqual(["A flight page is open | Added by Mio | on"]);

    const trip = inside(open("A flight page is open", row.el));
    expect(trip.text()).toContain("As usual · Sometimes · Until Sunday · Only once");
    await trip.click("button", "Keep it");

    expect(trip.text()).not.toContain("Until Sunday");
    const [entry] = stores.speakingReasonsSettings.get().entries;
    expect([entry?.by, entry?.until, entry?.once]).toEqual(["agent", undefined, undefined]);
  });

  it("names the most reasons only when the list is full, in a live region that was already in the page", async () => {
    const { why } = await openPanel({
      stores: (s) => {
        running(s);
        for (let i = 0; i < 21; i++) s.speakingReasonsSettings.addReason();
      },
    });
    const row = why();
    expect(row.text()).not.toContain("You can have up to");
    const regions = () => [...row.el.querySelectorAll('[role="status"]')];
    const before = regions();

    await row.click("button", "Add a reason");
    const limit = regions().find((el) =>
      el.textContent?.includes("You can have up to 30 reasons."),
    );
    expect(limit).toBeDefined();
    expect(before).toContain(limit);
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
    expect(row.text()).toContain("Turn on remembering to use these.");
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
    expect(row.text()).toContain("Can't reach the AI right now.");
  });
});
