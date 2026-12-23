// @vitest-environment jsdom
/** proactive-page.noticing.test.tsx — What she notices: the statement, the key and its failures, the switch, and the last hour. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSettingsStores } from "../../../../settings/settings-stores";
import { setLocale } from "../../../../ui/i18n";
import { pickOption } from "../test-helpers";
import { closePages, openPage, running, type Stores } from "./noticing-test-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REMEMBER = "Remember open apps and windows";
const ADDRESS = "https://ws-example.ap-southeast-1.maas.aliyuncs.com";

const alibaba = (stores: Stores): void => {
  stores.noticingSettings.setProvider("alibaba");
  stores.noticingSettings.setAddress("alibaba", ADDRESS);
};
const onAlibaba = (stores: Stores): void => {
  alibaba(stores);
  stores.noticingSettings.setKey("alibaba", "made-up-key");
  stores.noticingSettings.setAccepted("alibaba", true);
  stores.noticingSettings.setEnabled(true);
};

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
});

afterEach(() => {
  closePages();
  vi.useRealTimers();
});

describe("What she notices — the statement", () => {
  it("names the company and follows it and the conversation switch", async () => {
    const { noticing, stores } = await openPage();
    const { el, text, list, click } = noticing();

    expect(text()).toContain("For that she sends Google:");
    expect(text()).toContain("Google may use what a free key sends");
    expect(text()).toContain("What you two say is not sent.");
    expect(list()).toEqual([
      "the app names and titles of the window in front, recent ones and earlier ones like it",
      "the titles of open Threads",
      "her reasons, her card and the last lines she started",
    ]);

    await click("switch", "Send recent conversation too");
    expect(stores.noticingSettings.get().sendConversation).toBe(true);
    expect(list()).toHaveLength(4);
    expect(list()[3]).toBe("what you and she said lately");
    expect(text()).not.toContain("What you two say is not sent.");

    await pickOption(
      within(el).getByRole("combobox", { name: "Who helps her decide" }),
      "Alibaba Cloud",
    );
    expect(stores.noticingSettings.get().provider).toBe("alibaba");
    expect(text()).toContain("For that she sends Alibaba Cloud:");
    expect(text()).toContain("doesn't use this for training");
    expect(text()).not.toContain("Google may use");
  });

  it("offers no conversation switch and lists only windows, Threads and her card", async () => {
    const { noticing } = await openPage();
    const { el, text, list } = noticing();

    expect(within(el).queryByRole("switch", { name: "Send recent conversation too" })).toBeNull();
    expect(text()).not.toContain("What you two say is not sent.");
    expect(list()).toEqual([
      "the app names and titles of the window in front, recent ones and earlier ones like it",
      "the titles of open Threads",
      "her reasons, her card and the last lines she started",
    ]);
  });
});

describe("What she notices — the key", () => {
  it("unlocks the switch once Google accepts the key, and the switch turns remembering on", async () => {
    const { noticing, stores, requests } = await openPage();
    const { click, type, text, toggle } = noticing();

    expect(toggle(REMEMBER)).toEqual({ on: false, disabled: true });
    expect(text()).toContain("Check a key first, then turn this on.");

    type("Google key", " made-up-key ");
    await click("button", "Check");

    expect(requests.map((r) => r.key)).toEqual(["made-up-key"]);
    expect(stores.decisionKeySettings.get().google).toBe("made-up-key");
    expect(text()).toContain("The key works. You can turn on remembering now.");
    expect(toggle(REMEMBER)).toEqual({ on: false, disabled: false });

    await click("switch", REMEMBER);
    expect(stores.noticingSettings.get().enabled).toBe(true);
    expect(text()).toContain("Remembering the time, the app name and the window title.");
  });

  it.each([
    [
      "a key Google refuses",
      undefined,
      "Google key",
      () => new Response("{}", { status: 401 }),
      /Google didn't accept this key\. Check that you copied all of it, or make a new one\. Make a new key/,
      { kind: "refused" },
      false,
    ],
    [
      "a key Alibaba Cloud refuses, or one of another plan",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("{}", { status: 401 }),
      /Alibaba Cloud didn't accept this key\. Check the key, and that the address and the key come from the same plan\./,
      { kind: "refused" },
      false,
    ],
    [
      "a key whose free day is used up",
      undefined,
      "Google key",
      () => new Response("requests per day", { status: 429 }),
      /Today's free requests are used up\. They start again at .+ (today|tomorrow)\. Use another key/,
      { kind: "used_up", resetsAt: expect.any(String) },
      true,
    ],
    [
      "a key whose plan is used up",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("insufficient_quota", { status: 429 }),
      /This month's Alibaba Cloud plan is used up\. It starts again with the next month of your subscription\. Open Alibaba Cloud/,
      { kind: "used_up" },
      true,
    ],
    [
      "no answer",
      undefined,
      "Google key",
      () => new Response("{}", { status: 503 }),
      /Couldn't reach Google\. Check your internet connection and check the key again\./,
      { kind: "unreachable" },
      false,
    ],
  ])("says what to do about %s", async (_name, stores, label, answer, said, health, accepted) => {
    const page = await openPage({ stores, answer });
    const { click, type, text, toggle } = page.noticing();

    type(label, "made-up-key");
    await click("button", "Check");

    expect(text()).toMatch(said);
    expect(toggle(REMEMBER)).toEqual({ on: false, disabled: !accepted });
    expect(page.stores.decisionHealthSettings.get()).toEqual(health);
  });

  it("sends no key to an address outside Alibaba Cloud and marks the address", async () => {
    const { noticing, requests, stores } = await openPage({
      stores: (s) => s.noticingSettings.setProvider("alibaba"),
    });
    const { click, type, text, field } = noticing();

    type("Alibaba Cloud key", "made-up-key");
    type("Alibaba Cloud address", "https://example.com");
    await click("button", "Check");

    expect(requests).toEqual([]);
    expect(text()).toContain("Paste the address as Alibaba Cloud shows it.");
    expect(document.activeElement).toBe(field("Alibaba Cloud address"));
    expect(stores.noticingSettings.get().address.alibaba).toBe("");
  });

  it("asks for a check again after the key changes while she remembers", async () => {
    const { noticing, stores } = await openPage({ stores: running });
    const { type, leave, text, toggle } = noticing();
    expect(text()).toContain("The key works.");

    type("Google key", "another-made-up-key");
    leave();

    expect(stores.decisionKeySettings.get().google).toBe("another-made-up-key");
    expect(text()).toContain("Until a key is checked here, she doesn't speak up first.");
    expect(toggle(REMEMBER)).toEqual({ on: true, disabled: false });
  });

  it("drops the answer of a check whose key changed in another window meanwhile", async () => {
    let reply = (_: Response): void => {};
    const { noticing, stores, settle } = await openPage({
      answer: () => new Promise<Response>((r) => (reply = r)) as unknown as Response,
    });
    const { click, type, text } = noticing();
    type("Google key", "made-up-key");
    await click("button", "Check");
    expect(text()).toContain("Checking the key…");

    createSettingsStores().noticingSettings.setKey("google", "another-made-up-key");
    reply(new Response("{}", { status: 401 }));
    await settle();

    expect(text()).not.toContain("Checking the key…");
    expect(text()).not.toContain("didn't accept");
    expect(stores.noticingSettings.get().accepted.google).toBe(false);
    expect(stores.decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });

  it("drops the answer of a check whose company changed meanwhile", async () => {
    let reply = (_: Response): void => {};
    const { noticing, stores, settle } = await openPage({
      answer: () => new Promise<Response>((r) => (reply = r)) as unknown as Response,
    });
    const { el, click, type, text } = noticing();
    type("Google key", "made-up-key");
    await click("button", "Check");
    expect(text()).toContain("Checking the key…");

    await pickOption(
      within(el).getByRole("combobox", { name: "Who helps her decide" }),
      "Alibaba Cloud",
    );
    reply(new Response("{}", { status: 401 }));
    await settle();

    expect(text()).not.toContain("Checking the key…");
    expect(text()).not.toContain("didn't accept");
    expect(stores.decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });
});

describe("What she notices — when it fails while she remembers", () => {
  it.each([
    ["Google refuses the key", running, { kind: "refused" }, /Google stopped accepting this key/],
    [
      "the free day is used up",
      running,
      { kind: "used_up", resetsAt: new Date(Date.now() + 3_600_000).toISOString() },
      /She speaks up first again at .+ (today|tomorrow)\./,
    ],
    ["Google cannot be reached", running, { kind: "unreachable" }, /Couldn't reach Google/],
    [
      "Alibaba Cloud refuses the key",
      onAlibaba,
      { kind: "refused" },
      /Alibaba Cloud doesn't accept this key.+come from the same plan\./,
    ],
    [
      "the plan is used up",
      onAlibaba,
      { kind: "used_up" },
      /when the next month of your subscription starts/,
    ],
  ] as const)("says so when %s, and she goes on remembering", async (_name, set, health, said) => {
    const { noticing, stores } = await openPage({ stores: set });
    const { text, toggle } = noticing();
    expect(text()).toContain("The key works.");

    act(() => stores.decisionHealthSettings.set(health));

    expect(text()).toMatch(said);
    expect(text()).toContain("She still remembers, on this computer.");
    expect(toggle(REMEMBER)).toEqual({ on: true, disabled: false });
  });

  it("takes a quota that has opened again for a working key", async () => {
    const { noticing } = await openPage({
      stores: (s) => {
        running(s);
        s.decisionHealthSettings.set({ kind: "used_up", resetsAt: "2026-01-01T08:00:00.000Z" });
      },
    });

    expect(noticing().text()).toContain("The key works.");
  });
});

describe("What she notices — remembering", () => {
  it("pauses and resumes from the switch row", async () => {
    const { noticing, stores } = await openPage({ stores: running });
    const { click, text } = noticing();

    await click("button", "Pause");
    expect(stores.noticingSettings.get().paused).toBe(true);
    expect(text()).toContain("Paused. She remembers nothing new until you resume.");
    expect(text()).not.toContain("You can turn on remembering now.");

    await click("button", "Resume");
    expect(stores.noticingSettings.get().paused).toBe(false);
  });

  it("says what app names alone allow without the Screen Recording permission, until it is given", async () => {
    const { noticing, activity, openScreenSettings, settle } = await openPage({
      stores: running,
      titlesReadable: false,
    });
    const { click, text, list, toggle } = noticing();

    expect(text()).toContain("She can't see window titles now.");
    expect(text()).toContain("Remembering the time and the app name.");
    expect(list()[0]).toBe(
      "the app names of the window in front, recent ones and earlier ones like it, with no titles for now",
    );
    expect(toggle(REMEMBER)).toEqual({ on: true, disabled: false });
    await click("button", "Open screen settings");
    expect(openScreenSettings).toHaveBeenCalledOnce();

    activity.readable = true;
    fireEvent.focus(window);
    await settle();
    expect(text()).not.toContain("She can't see window titles now.");
  });

  it("deletes the last hour after a confirm that starts on Cancel", async () => {
    const { noticing, activity } = await openPage({ stores: running });
    const { click, text, button } = noticing();

    await click("button", "Delete the last hour");
    expect(text()).toContain("Titles already sent can't be called back.");
    expect(document.activeElement).toBe(button("Cancel"));

    const before = Date.now();
    await click("button", "Delete");
    expect(text()).toContain("The last hour is deleted.");
    expect(activity.deletedSince).toHaveLength(1);
    expect(before - activity.deletedSince[0]!).toBeGreaterThan(3_599_000);
    expect(before - activity.deletedSince[0]!).toBeLessThanOrEqual(3_600_000);
  });

  it("keeps one live region mounted while it deletes and for its result", async () => {
    const { noticing } = await openPage({ stores: running });
    const { el, click } = noticing();
    const status = within(el)
      .getByText("Forgets the apps and window titles of the past 60 minutes.")
      .closest('[role="status"]');
    expect(status).not.toBeNull();

    await click("button", "Delete the last hour");
    expect(status!.isConnected).toBe(true);
    await click("button", "Delete");
    expect(status!.isConnected).toBe(true);
    expect(status!.textContent).toBe("The last hour is deleted.");
  });

  it("keeps Cancel disabled while the delete runs", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { noticing, activity, settle } = await openPage({ stores: running, deleteGate: gate });
    const { click, text, button } = noticing();

    await click("button", "Delete the last hour");
    await click("button", "Delete");
    expect(button("Delete")?.disabled).toBe(true);
    expect(button("Cancel")?.disabled).toBe(true);

    release();
    await settle();
    expect(text()).toContain("The last hour is deleted.");
    expect(activity.deletedSince).toHaveLength(1);
  });

  it("says that not everything was deleted when the record refuses", async () => {
    const { noticing, activity } = await openPage({ stores: running });
    const { click, text } = noticing();
    activity.refuseDelete = true;

    await click("button", "Delete the last hour");
    await click("button", "Delete");

    expect(text()).toContain("Not everything was deleted. Try again.");
    expect(text()).not.toContain("The last hour is deleted.");
  });

  it("adds an open app to the one excluded list", async () => {
    const { noticing, stores } = await openPage();
    const { click, text } = noticing();
    expect(text()).toContain("Take apps out before you turn remembering on.");

    await click("button", "Slack");

    expect(stores.excludedAppsSettings.get()).toEqual(["Slack"]);
  });
});
