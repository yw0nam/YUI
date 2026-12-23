// @vitest-environment jsdom
/** proactive-page.reasons.test.tsx — Why she speaks up: the character's reasons as rows that open in place. */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../../../ui/i18n";
import { closePages, openPage, running, type Stores } from "./noticing-test-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** An agent's row that ends on 2026-12-27, a Sunday. */
const agentRow = (stores: Stores): void =>
  stores.speakingReasonsSettings.replaceReasons([
    {
      id: "trip",
      label: "A flight page is open",
      applies: "A page for booking a flight is open.",
      skips: "",
      timing: "now",
      readiness: "normal",
      enabled: true,
      until: "2026-12-27",
      once: true,
    },
  ]);

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
});

afterEach(() => {
  closePages();
  vi.useRealTimers();
});

describe("Why she speaks up", () => {
  it("opens a reason in place and saves what the user changes", async () => {
    const { reasons, stores } = await openPage({ stores: running });
    const { el, click, type, field } = reasons();
    const names = [...el.querySelectorAll(".yui-cue__name")].map((n) => n.textContent);
    expect(names).toEqual([
      "Looking for it again",
      "Stuck",
      "Missed something",
      "Overdoing it",
      "Something to chat about",
    ]);

    await click("button", "Stuck");
    expect(field("When it applies").value).toContain("The same error comes back");
    type("Name", "Going in circles");
    type("When it doesn't", "I am in a call.");
    await click("radio", "When work breaks off");
    await click("radio", "More");

    expect(stores.speakingReasonsSettings.get().entries[1]).toEqual({
      id: "stuck",
      label: "Going in circles",
      applies: "The same error comes back, or you go back and forth between the same two windows.",
      skips: "I am in a call.",
      timing: "break",
      readiness: "high",
      enabled: true,
    });
  });

  it("adds a reason that turns on once it has a name and says when it applies", async () => {
    const { reasons, stores } = await openPage({ stores: running });
    const { click, type, field, text, toggle } = reasons();
    expect(text()).not.toContain("New reason");

    await click("button", "Add a reason");
    expect(document.activeElement).toBe(field("Name"));
    expect(toggle("New reason")).toEqual({ on: false, disabled: true });
    expect(text()).toContain("Fill in the name and when it applies, and it turns on.");

    type("Name", "Recipes");
    type("When it applies", "I open a recipe page.");
    expect(toggle("Recipes")).toEqual({ on: true, disabled: false });

    type("When it applies", "");
    expect(toggle("Recipes")).toEqual({ on: false, disabled: true });
    expect(stores.speakingReasonsSettings.get().entries.at(-1)).toMatchObject({
      label: "Recipes",
      applies: "",
      enabled: false,
    });
  });

  it("turns a reason that was on back on once it is filled in again, but not one switched off", async () => {
    const { reasons, stores } = await openPage({ stores: running });
    const { click, type, toggle } = reasons();

    await click("button", "Stuck");
    type("When it applies", "");
    expect(toggle("Stuck")).toEqual({ on: false, disabled: true });
    type("When it applies", "The same error comes back.");
    expect(toggle("Stuck")).toEqual({ on: true, disabled: false });
    expect(stores.speakingReasonsSettings.get().entries[1]?.enabled).toBe(true);

    await click("switch", "Stuck");
    type("When it applies", "");
    type("When it applies", "The same error comes back.");
    expect(toggle("Stuck")).toEqual({ on: false, disabled: false });
  });

  it("deletes a reason after a confirm that starts on Cancel, and moves on to the next row", async () => {
    const { reasons, stores } = await openPage({ stores: running });
    const { click, button, text } = reasons();
    expect(text()).toContain("Stuck");

    await click("button", "Delete Stuck");
    expect(document.activeElement).toBe(button("Cancel"));
    await click("button", "Cancel");
    expect(document.activeElement).toBe(button("Delete Stuck"));

    await click("button", "Delete Stuck");
    await click("button", "Delete");
    expect(stores.speakingReasonsSettings.get().entries.map((r) => r.id)).toEqual([
      "again",
      "missed",
      "late",
      "chat",
    ]);
    expect(document.activeElement?.textContent).toContain("Missed something");
  });

  it("marks her own reason with its end, and keeps it when asked", async () => {
    const { reasons, stores } = await openPage({
      stores: (s) => {
        running(s);
        agentRow(s);
      },
    });
    const { el, click, text } = reasons();
    expect(text()).toContain("Written by her, until Sunday, only once");

    fireEvent.click(el.querySelector(".yui-cue__label")!);
    expect(text()).toContain("It goes away after Sunday.");
    await click("button", "Keep it");

    expect(text()).toContain("It stays until you delete it.");
    const [row] = stores.speakingReasonsSettings.get().entries;
    expect([row?.by, row?.until, row?.once]).toEqual(["agent", undefined, undefined]);
  });

  it("shows a limit only when it is reached", async () => {
    const { reasons } = await openPage({
      stores: (s) => {
        running(s);
        for (let i = 0; i < 24; i++) s.speakingReasonsSettings.addReason();
      },
    });
    const { click, type, text, button } = reasons();
    expect(text()).not.toContain("fit here");

    await click("button", "Add a reason");
    expect(text()).toContain("Up to 30 reasons fit here.");
    expect(button("Add a reason")?.disabled).toBe(true);

    type("Name", "a".repeat(79));
    expect(text()).not.toContain("Up to 80 characters fit here.");
    type("Name", "a".repeat(80));
    expect(text()).toContain("Up to 80 characters fit here.");
  });

  it("keeps the quiet switch with the character's reasons, off at first", async () => {
    const { reasons, stores } = await openPage({ stores: running });
    const { el, click, toggle } = reasons();
    expect(el.textContent).toContain("Quiet for a while");
    expect(toggle("Quiet for a while")).toEqual({ on: false, disabled: false });

    await click("switch", "Quiet for a while");
    expect(stores.speakingReasonsSettings.get().quiet).toBe(true);
  });

  it("says why the reasons rest, with the way to change it", async () => {
    const { reasons, noticing, stores } = await openPage({
      stores: (s) => {
        running(s);
        s.noticingSettings.setEnabled(false);
      },
    });
    const { click, text } = reasons();
    expect(text()).toContain("Remembering is off, so she doesn't speak up for these reasons.");
    await click("button", "Turn it on");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Remember open apps and windows",
    );

    await noticing().click("switch", "Remember open apps and windows");
    await noticing().click("button", "Pause");
    expect(text()).toContain("Remembering is paused");
    await click("button", "Resume");
    expect(stores.noticingSettings.get()).toMatchObject({ enabled: true, paused: false });
    expect(text()).toContain("Click a reason to change it.");

    act(() => stores.noticingSettings.setAccepted("google", false));
    expect(text()).toContain("The key isn't checked");
    await click("button", "Check the key");
    expect(document.activeElement).toBe(noticing().field("Google key"));
  });
});
