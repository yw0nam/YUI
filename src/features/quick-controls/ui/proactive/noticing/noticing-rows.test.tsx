// @vitest-environment jsdom
/** noticing-rows.test.tsx — Remembers what I'm doing on the Talk first tab: the setup, the statement, the failures, the deletes, and the row it stands in for. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSettingsStores } from "../../../../../settings/settings-stores";
import { setLocale } from "../../../../../ui/i18n";
import { inView, rowNamed } from "../../tabs/rest-test-helpers";
import {
  ACCEPTED,
  closePanels,
  openPanel,
  REMEMBER,
  running,
  SEES,
  type Stores,
  WHY,
} from "./noticing-test-panel";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADDRESS = "https://ws-example.ap-southeast-1.maas.aliyuncs.com";
const QUIET = "Quiet for a while";
const SCREEN = "On app switches and long stretches";
const LOCK = '"Remembers what I\'m doing" handles this';
const AI = "AI that decides when to speak";
const TALK = "Send recent chat too";
const PICTURE = "Send a picture of the window you're using";
const GOOGLE = "Google · Gemini Decision 2";
const ALIBABA = "Alibaba Cloud · Decision Model";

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

/** The statement in the caution row, one line per term and per item sent. */
function statement(root: HTMLElement): string[] {
  const box = root.querySelector(".yui-caution-row");
  return [...(box?.querySelectorAll("dt, dd") ?? [])].flatMap((el) => {
    const items = [...el.querySelectorAll("li")];
    return items.length > 0
      ? items.map((li) => `- ${li.textContent}`)
      : [(el.textContent ?? "").replace(/\s+/g, " ").trim()];
  });
}

const cautionTitle = (root: HTMLElement): string | undefined =>
  root.querySelector(".yui-caution-row summary")?.textContent?.trim();

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
});

afterEach(() => {
  vi.useRealTimers();
  closePanels();
});

describe("Remembers what I'm doing — at rest and set up", () => {
  it("shows two folded rows with a name and a value", async () => {
    const { value } = await openPanel();
    expect([value(SEES), value(WHY)]).toEqual(["Off", "8"]);
  });

  it("offers one button until remembering is first turned on, and one switch from then on", async () => {
    const { sees, stores, requests, value } = await openPanel();
    const row = sees();
    expect(row.hasSwitch(REMEMBER)).toBe(false);
    expect(row.button("Start remembering")?.disabled).toBe(true);

    row.type("Google key", " made-up-key ");
    await row.click("button", "Check");
    expect(requests.map((r) => r.key)).toEqual(["made-up-key"]);
    expect(row.text()).toContain("Key checked");

    await row.click("button", "Start remembering");
    expect(stores.noticingSettings.get().enabled).toBe(true);
    expect(value(SEES)).toBe("On");
    expect(row.button("Start remembering")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(REMEMBER);

    await row.click("switch", REMEMBER);
    expect(value(SEES)).toBe("Off");
    expect(row.toggle(REMEMBER)).toEqual({ on: false, disabled: false });
    expect(row.button("Start remembering")).toBeNull();
  });

  it("pauses and resumes in place, and says that what she remembers stays until its 14 days pass", async () => {
    const { sees, stores, value } = await openPanel({ stores: running });
    const row = sees();
    const keeps = "What's stored so far is deleted after 14 days.";
    expect(row.text()).not.toContain(keeps);

    await row.click("button", "Pause");
    expect(stores.noticingSettings.get().paused).toBe(true);
    expect(value(SEES)).toBe("Paused");
    expect(row.text()).toContain(keeps);

    await row.click("button", "Resume");
    expect(row.text()).not.toContain(keeps);
    await row.click("switch", REMEMBER);
    expect(row.text()).toContain(keeps);
    await row.click("button", "Delete now");
    expect(document.activeElement?.textContent).toBe("Last hour");
  });

  it("sends no key to an address outside Alibaba Cloud and marks the address", async () => {
    const { sees, requests, stores } = await openPanel({
      stores: (s) => s.noticingSettings.setProvider("alibaba"),
    });
    const row = sees();

    row.type("Alibaba Cloud key", "made-up-key");
    row.type("Alibaba Cloud address", "https://example.com");
    await row.click("button", "Check");

    expect(requests).toEqual([]);
    expect(row.text()).toContain("Copy it from Alibaba Cloud.");
    expect(document.activeElement).toBe(row.field("Alibaba Cloud address"));
    expect(stores.noticingSettings.get().address.alibaba).toBe("");
  });

  it("keeps one excluded list, which names the apps on its closed row", async () => {
    const { sees, stores, open, inside, value } = await openPanel({ stores: running });
    const row = sees();
    expect(value("Excluded apps", row.el)).toBe("None");

    const apps = inside(open("Excluded apps", row.el));
    expect(apps.text()).toContain("Never stored or sent");
    expect(apps.text()).toContain("hidden now and deleted after 14 days");
    await apps.click("button", "Slack");

    expect(stores.excludedAppsSettings.get()).toEqual(["Slack"]);
    expect(value("Excluded apps", row.el)).toBe("Slack");
  });
});

describe("Remembers what I'm doing — what is sent", () => {
  it("states the fact in the closed title, with the picked company", async () => {
    const { sees, stores } = await openPanel();
    const row = sees();
    expect(cautionTitle(row.el)).toBe(
      "App names, window titles, and message titles are sent to Google",
    );

    await row.choose(AI, ALIBABA);
    expect(stores.noticingSettings.get().provider).toBe("alibaba");
    expect(cautionTitle(row.el)).toBe(
      "App names, window titles, and message titles are sent to Alibaba Cloud",
    );
    expect(statement(row.el)).toContain("Alibaba Cloud states this isn't used for training.");
  });

  it("lists all that a request, the record and the agent hold", async () => {
    const { sees } = await openPanel({ stores: running });
    expect(statement(sees().el)).toEqual([
      "When",
      "When the window changes, news comes in, you come back, or it's been quiet for a while. Each character on the desktop sends her own.",
      "Sent",
      "- The time, whether you've worked a long time without a break, and whether you've had this window open on several days",
      "- App names and titles of this window, the last few, and similar ones from before",
      "- Titles of new and unanswered messages, where they came from, and how often in the last 7 days",
      "- Her character card, your name if it's in there, and her reasons to speak",
      "Not sent",
      "Your chat, message text, excluded apps",
      "How Google uses it",
      "What you send with a free key may be used to improve its products.",
      "Kept on this computer",
      "Times, app names, window titles, and when you were away. Encrypted, deleted after 14 days. Nothing you type in other apps is stored unless it shows in a window title.",
      "Passed to your agent",
      "What she looks up in this record. When she speaks first, she also gets the app name and title of that window and of similar ones.",
    ]);
  });

  it("names the app alone while she cannot read titles", async () => {
    const { sees } = await openPanel({ stores: running, titlesReadable: false });
    const row = sees();
    const lines = statement(row.el);
    expect(cautionTitle(row.el)).toBe("App names and message titles are sent to Google");
    expect(lines).toContain("- App names of this window and the last few (no titles for now)");
    expect(lines).toContain(
      "Times, app names, and when you were away. Encrypted, deleted after 14 days. What you type in other apps isn't stored.",
    );
    expect(lines.at(-1)).toBe(
      "What she looks up in this record. When she speaks first, she also gets that window's app name.",
    );

    await row.click("switch", TALK);
    expect(cautionTitle(row.el)).toBe(
      "App names, message titles, and recent chat are sent to Google",
    );
  });

  it.each([
    ["before she is set up", undefined],
    ["once she remembers", running],
  ])("offers to send recent chat %s, off at first, and says so when it is sent", async (_name, set) => {
    const { sees, stores } = await openPanel({ stores: set });
    const row = sees();
    expect(row.toggle(TALK)).toEqual({ on: false, disabled: false });
    expect(statement(row.el)).toContain("Your chat, message text, excluded apps");

    await row.click("switch", TALK);
    expect(stores.noticingSettings.get().sendConversation).toBe(true);
    expect(cautionTitle(row.el)).toBe(
      "App names, window titles, message titles, and recent chat are sent to Google",
    );
    const lines = statement(row.el);
    expect(lines).toContain("- Your last 10 chat messages");
    expect(lines).toContain("Message text, excluded apps");
  });

  it("stores the window-picture switch in noticingSettings", async () => {
    const { sees, stores } = await openPanel({ stores: running });
    const row = sees();
    expect(row.hasSwitch(PICTURE)).toBe(true);
    expect(row.toggle(PICTURE)).toEqual({ on: false, disabled: false });

    await row.click("switch", PICTURE);
    expect(stores.noticingSettings.get().sendWindowImage).toBe(true);
    expect(stores.noticingSettings.get().windowImageSetUp).toBe(true);
  });

  it.each([
    [
      "on",
      {
        stores: (s: Stores) => {
          running(s);
          s.noticingSettings.setSendWindowImage(true);
        },
      },
      {
        checked: "true",
        ariaDisabled: null,
        sub: "Goes to Google after 20 seconds on a window. YUI doesn't save it on this computer.",
        title:
          "App names, window titles, and message titles are sent to Google. A window picture goes to Google and your agent.",
        picInStatement: true,
      },
    ],
    [
      "paused",
      {
        stores: (s: Stores) => {
          running(s);
          s.noticingSettings.setSendWindowImage(true);
          s.noticingSettings.setPaused(true);
        },
      },
      {
        checked: "true",
        ariaDisabled: null,
        sub: "Goes to Google after 20 seconds on a window. YUI doesn't save it on this computer.",
        title:
          "App names, window titles, and message titles are sent to Google. A window picture goes to Google and your agent.",
        picInStatement: true,
      },
    ],
    [
      "denied in setup",
      {
        stores: (s: Stores) => {
          s.noticingSettings.setSendWindowImage(true);
        },
        titlesReadable: false,
      },
      {
        checked: "true",
        ariaDisabled: null,
        sub: "Needs screen recording permission",
        title: "App names and message titles are sent to Google",
        picInStatement: false,
      },
    ],
    [
      "not supported with a stored on",
      {
        stores: (s: Stores) => {
          running(s);
          s.noticingSettings.setSendWindowImage(true);
        },
        frontWindowSupported: false,
      },
      {
        checked: "false",
        ariaDisabled: "true",
        sub: "Needs macOS 14 or newer.",
        title: "App names, window titles, and message titles are sent to Google",
        picInStatement: false,
      },
    ],
  ])("updates the Statement and the line under the picture switch when %s", async (_name, opts, expected) => {
    const { sees } = await openPanel(opts);
    const row = sees();
    const sw = within(row.el).getByRole<HTMLButtonElement>("switch", { name: PICTURE });
    const sub = sw.closest(".yui-row")?.querySelector(".yui-row__sub")?.textContent ?? null;
    const lines = statement(row.el);

    expect([
      sw.getAttribute("aria-checked"),
      sw.getAttribute("aria-disabled"),
      sub,
      cautionTitle(row.el),
      lines.includes("- A picture of the window you're using, after 20 seconds on a window"),
      lines.some((line) =>
        line.includes(
          "If she has a reason to speak right then, she may also get a larger copy of that window picture.",
        ),
      ),
    ]).toEqual([
      expected.checked,
      expected.ariaDisabled,
      expected.sub,
      expected.title,
      expected.picInStatement,
      expected.picInStatement,
    ]);
  });

  const PIC_INTERVAL = "Time between pictures of the same window";
  const SETTLE_TIME = "Time on a window before she checks";

  it("stores a changed picture interval, snaps an out-of-range value back with its range, and resets to default", async () => {
    const { sees, stores, open, value, inside } = await openPanel({
      stores: (s) => {
        running(s);
        s.noticingSettings.setSendWindowImage(true);
      },
    });
    const row = sees();
    expect(value("Timing", row.el)).toBe("Default");

    const timing = inside(open("Timing", row.el));
    expect(timing.button("Reset to default")).toBeNull();

    const input = timing.field(PIC_INTERVAL);
    expect(input.value).toBe("3");
    const hintEl = timing.el.querySelector<HTMLElement>(`#${input.id}-hint`);
    expect(hintEl?.getAttribute("role")).toBe("status");
    expect(hintEl?.textContent).toBe("");
    expect(input.getAttribute("aria-describedby")).toBeNull();

    act(() => input.focus());
    fireEvent.change(input, { target: { value: "10" } });
    act(() => input.blur());
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(600_000);
    expect(value("Timing", row.el)).toBe("1 changed");
    expect(timing.button("Reset to default")).not.toBeNull();

    act(() => input.focus());
    fireEvent.change(input, { target: { value: "90" } });
    act(() => input.blur());
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(600_000);
    expect(input.value).toBe("10");
    expect(hintEl?.textContent).toBe("Use 1 to 60 min. Kept 10 min.");
    expect(input.getAttribute("aria-describedby")).toBe(`${input.id}-hint`);

    // A change from an agent or another window drops the stale refusal hint.
    act(() => stores.noticingTimingSettings.set({ picture_interval_ms: 15 * 60_000 }));
    expect(input.value).toBe("15");
    expect(hintEl?.textContent).toBe("");
    expect(input.getAttribute("aria-describedby")).toBeNull();

    await timing.click("button", "Reset to default", 0);
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(0);
    expect(input.value).toBe("3");
    expect(value("Timing", row.el)).toBe("Default");
    expect(timing.button("Reset to default")).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("does not re-announce an old delete result when timing is reset and then edited again", async () => {
    const { sees, open, inside, tab } = await openPanel({
      stores: (s) => {
        running(s);
        s.noticingSettings.setSendWindowImage(true);
      },
    });
    const row = sees();
    const forget = inside(open("Delete memories", row.el));
    await forget.click("button", "Last hour");
    await forget.click("button", "Delete");

    const liveTexts = () =>
      [...tab.querySelectorAll<HTMLElement>(".yui-noticing__live")].map((el) => el.textContent);
    const deleteRegion = [...tab.querySelectorAll<HTMLElement>(".yui-noticing__live")].find(
      (el) => el.textContent === "Deleted the last hour",
    );
    expect(deleteRegion).toBeDefined();

    const timing = inside(open("Timing", row.el));
    const input = timing.field(PIC_INTERVAL);
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "10" } });
    act(() => input.blur());

    await timing.click("button", "Reset to default", 1);
    expect(deleteRegion?.textContent).toBe("Deleted the last hour");
    expect(liveTexts()).toContain("Timing reset to defaults.");

    act(() => input.focus());
    fireEvent.change(input, { target: { value: "12" } });
    act(() => input.blur());
    expect(deleteRegion?.textContent).toBe("Deleted the last hour");
    expect(liveTexts()).not.toContain("Timing reset to defaults.");
  });

  it("disables the picture interval field with its reason while window pictures are off, and hides Timing in setup", async () => {
    const setup = await openPanel();
    expect(rowNamed(setup.sees().el, "Timing")).toBeUndefined();
    closePanels();

    const { sees, open, inside } = await openPanel({ stores: running });
    const timing = inside(open("Timing", sees().el));
    const input = timing.field(PIC_INTERVAL);
    const describedBy = input.getAttribute("aria-describedby");
    const reason = describedBy
      ? describedBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim()
      : "";

    expect(input.disabled).toBe(true);
    expect(reason).toBe("Turn on window pictures to use this.");
    expect(timing.field(SETTLE_TIME).disabled).toBe(false);
  });

  it("shows a changed settle time in seconds in the picture switch line and in the Statement", async () => {
    const { sees, stores, open, inside } = await openPanel({
      stores: (s) => {
        running(s);
        s.noticingSettings.setSendWindowImage(true);
      },
    });
    const row = sees();
    const timing = inside(open("Timing", row.el));
    const settleField = timing.field(SETTLE_TIME);

    act(() => settleField.focus());
    fireEvent.change(settleField, { target: { value: "90" } });
    act(() => settleField.blur());

    expect(stores.noticingTimingSettings.get().settle_ms).toBe(90_000);
    const sw = within(row.el).getByRole<HTMLButtonElement>("switch", { name: PICTURE });
    const sub = sw.closest(".yui-row")?.querySelector(".yui-row__sub")?.textContent ?? null;
    const lines = statement(row.el);

    expect(sub).toBe(
      "Goes to Google after 90 seconds on a window. YUI doesn't save it on this computer.",
    );
    expect(
      lines.some((line) => line.includes("A picture goes after 90 seconds on a window.")),
    ).toBe(true);
    expect(lines).toContain("- A picture of the window you're using, after 90 seconds on a window");
  });
});

describe("Remembers what I'm doing — when a check fails", () => {
  it.each([
    [
      "a key Google refuses",
      undefined,
      "Google key",
      () => new Response("{}", { status: 401 }),
      "The Google key was refused Create a new key",
      { kind: "refused" },
      false,
    ],
    [
      "a key Alibaba Cloud refuses, or one of another plan",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("{}", { status: 401 }),
      "The Alibaba Cloud key was refused Create a new key",
      { kind: "refused" },
      false,
    ],
    [
      "a key whose free day is used up",
      undefined,
      "Google key",
      () => new Response("requests per day", { status: 429 }),
      "Today's free quota is used up",
      { kind: "used_up", resetsAt: expect.any(String) },
      true,
    ],
    [
      "a key whose plan is used up",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("insufficient_quota", { status: 429 }),
      "This month's quota is used up Open Alibaba Cloud",
      { kind: "used_up", usedUpAt: expect.any(String) },
      true,
    ],
    [
      "no answer",
      undefined,
      "Google key",
      () => new Response("{}", { status: 503 }),
      "Couldn't connect to Google Check again",
      { kind: "unreachable" },
      false,
    ],
  ])("says so for %s", async (_name, stores, label, answer, said, health, accepted) => {
    const page = await openPanel({ stores, answer });
    const row = page.sees();

    row.type(label, "made-up-key");
    await row.click("button", "Check");

    expect(row.text()).toContain(said);
    expect(row.button("Start remembering")?.disabled).toBe(!accepted);
    expect(page.stores.decisionHealthSettings.get()).toEqual(health);
  });

  it.each([
    [
      "the key changed in another window",
      async () => createSettingsStores().noticingSettings.setKey("google", "another-made-up-key"),
    ],
    [
      "the company changed",
      async (row: ReturnType<Awaited<ReturnType<typeof openPanel>>["sees"]>) =>
        row.choose(AI, ALIBABA),
    ],
  ])("drops the answer of a check when %s meanwhile", async (_name, change) => {
    let reply = (_: Response): void => {};
    const { sees, stores, settle } = await openPanel({
      answer: () => new Promise<Response>((r) => (reply = r)),
    });
    const row = sees();
    row.type("Google key", "made-up-key");
    await row.click("button", "Check");
    expect(row.text()).toContain("Checking…");

    await change(row);
    reply(new Response("{}", { status: 401 }));
    await settle();

    expect(row.text()).not.toContain("was refused");
    expect(stores.noticingSettings.get().accepted.google).toBe(false);
    expect(stores.decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });
});

describe("Remembers what I'm doing — when it fails while she remembers", () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();

  it.each([
    [
      "Google refuses the key",
      running,
      { kind: "refused" },
      "The Google key was refused",
      "Change key",
      /Make sure you copied the whole key\. Until then she speaks the way she did before you turned this on\. Apps and windows are still recorded\./,
      "Needs attention",
    ],
    [
      "the free day is used up",
      running,
      { kind: "used_up", resetsAt: soon },
      "Today's free quota is used up",
      "Change key",
      /Starts again at .+ (today|tomorrow)\. Until then/,
      "Needs attention",
    ],
    [
      "the plan is used up",
      onAlibaba,
      { kind: "used_up" },
      "This month's quota is used up",
      null,
      /Works again from your next billing date\. Until then/,
      "Needs attention",
    ],
    [
      "Google cannot be reached",
      running,
      { kind: "unreachable" },
      "Couldn't connect to Google",
      "Check again",
      /It'll try again later\. Apps and windows are still recorded\./,
      "On",
    ],
  ] as const)("says so in one line when %s, with the rest behind its question mark", async (_name, set, health, said, fix, rest, state) => {
    const { sees, stores, value } = await openPanel({ stores: set });
    const row = sees();
    expect(row.text()).not.toContain(said);

    act(() => stores.decisionHealthSettings.set(health));

    expect(row.text()).toContain(said);
    if (fix) expect(row.button(fix)).not.toBeNull();
    expect(value(SEES)).toBe(state);
    expect(row.toggle(REMEMBER)).toEqual({ on: true, disabled: false });
    expect(document.body.textContent).not.toMatch(rest);
    await row.click("button", `About ${said}`);
    expect(document.body.textContent).toMatch(rest);
  });

  it("takes Change key to the key field, and says so when the new key is not checked", async () => {
    const { sees, stores, value } = await openPanel({
      stores: (s) => {
        running(s);
        s.decisionHealthSettings.set({ kind: "refused" });
      },
    });
    const row = sees();
    await row.click("button", "Change key");
    expect(document.activeElement).toBe(row.field("Google key"));

    row.type("Google key", "another-made-up-key");
    row.leave();
    expect(stores.decisionKeySettings.get().google).toBe("another-made-up-key");
    expect(row.text()).toContain("This key hasn't been checked");
    expect(value(SEES)).toBe("Needs attention");
  });

  it.each([
    ["the key works", () => Response.json(ACCEPTED), "Key checked", null, "On"],
    [
      "the key is refused",
      () => new Response("{}", { status: 401 }),
      "The Google key was refused",
      "Change key",
      "Needs attention",
    ],
    [
      "there is still no answer",
      () => new Response("{}", { status: 503 }),
      "Couldn't connect to Google",
      "Check again",
      "On",
    ],
  ])("checks the key on Check again and shows that %s", async (_name, reply, said, fix, state) => {
    let answer = (_: Response): void => {};
    const { sees, value, requests, settle } = await openPanel({
      stores: (s) => {
        running(s);
        s.decisionHealthSettings.set({ kind: "unreachable" });
      },
      answer: () => new Promise<Response>((r) => (answer = r)),
    });
    const row = sees();
    /** What is read out in view, outside the closed AI row. */
    const told = () =>
      [...row.el.querySelectorAll('[role="status"], [role="alert"]')]
        .filter(inView)
        .map((el) => el.textContent);

    await row.click("button", "Check again");
    expect(requests).toHaveLength(1);
    expect(told()).toEqual(["Checking…"]);

    answer(reply());
    await settle();
    expect(told()).toEqual([said]);
    if (fix) expect(row.button(fix)).not.toBeNull();
    expect(value(SEES)).toBe(state);
  });

  it.each([
    [
      "a reset time that has passed",
      { kind: "used_up" as const, resetsAt: new Date(2026, 11, 24, 11).toISOString() },
    ],
    [
      "a used-up stamp from yesterday",
      { kind: "used_up" as const, usedUpAt: new Date(2026, 11, 23, 12).toISOString() },
    ],
  ])("takes a quota that has opened again for a working key after %s", async (_name, health) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 24, 12) });
    const { sees, value, stores } = await openPanel({
      stores: (s) => {
        running(s);
        s.screenSettings.setEnabled(true);
        s.decisionHealthSettings.set(health);
      },
    });
    expect(value(SEES)).toBe("On");
    expect(sees().text()).not.toContain("used up");
    expect(value(SCREEN)).toBe(LOCK);
    expect(stores.decisionHealthSettings.get().kind).toBe("used_up");
  });

  it("says that window titles are blocked until the permission is given", async () => {
    const { sees, activity, openScreenSettings, settle, value } = await openPanel({
      stores: running,
      titlesReadable: false,
    });
    const row = sees();
    const blocked = "Screen recording is off for YUI. Turn it on, then quit and reopen YUI.";
    expect(row.text()).toContain(blocked);
    expect(value(SEES)).toBe("Needs attention");
    await row.click("button", "Open screen settings");
    expect(openScreenSettings).toHaveBeenCalledOnce();

    activity.readable = true;
    fireEvent.focus(window);
    await settle();
    expect(row.text()).not.toContain(blocked);
    expect(value(SEES)).toBe("On");
  });

  it("says that her agent is not connected, and opens Connection", async () => {
    const { sees, agent, qc, value } = await openPanel({
      stores: running,
      agent: { kind: "failed", code: 4401 },
    });
    const row = sees();
    expect(row.text()).toContain("Agent not connected");
    expect(value(SEES)).toBe("Needs attention");

    await row.click("button", "Connect");
    expect(qc.selectedTab()).toBe("connection");

    agent.emit({ kind: "ready", chat_id: "c", base_url: "http://127.0.0.1:8642" });
    expect(row.text()).not.toContain("Agent not connected");
  });
});

describe("Remembers what I'm doing — deleting", () => {
  /** The delete live region (alongside the separate timing-reset one), with whether anything hides it. */
  const live = (tab: HTMLElement) => {
    const regions = [...tab.querySelectorAll<HTMLElement>(".yui-noticing__live")];
    expect(regions).toHaveLength(2);
    const [el] = regions;
    return { el: el!, seen: !el!.closest("[hidden], details:not([open])") };
  };

  it.each([
    ["Last hour", "Delete the last hour?", "Deleted the last hour", 3_600_000],
    ["Everything", "Delete all memories?", "Deleted everything", null],
  ])("deletes %s after one more question that starts on Cancel", async (pick, question, done, span) => {
    const { sees, activity, open, inside, value, tab } = await openPanel({ stores: running });
    const row = sees();
    const region = live(tab);
    const forget = inside(open("Delete memories", row.el));

    await forget.click("button", pick);
    expect(forget.text()).toContain(`${question}What was already sent can't be deleted.`);
    expect(document.activeElement).toBe(forget.button("Cancel"));
    expect(
      within(forget.el)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Cancel", "Delete"]);

    const before = Date.now();
    await forget.click("button", "Delete");
    expect(activity.deletedSince).toHaveLength(1);
    const since = activity.deletedSince[0]!;
    if (span === null) expect(since).toBe(0);
    else expect(Math.abs(before - span - since)).toBeLessThan(1000);
    expect(value("Delete memories", row.el)).toBe(done);
    expect(region.el.textContent).toBe(done);
    expect(live(tab)).toEqual({ el: region.el, seen: true });
  });

  it("deletes nothing on a double-click, and nothing on Escape, which leaves the window open", async () => {
    const { sees, activity, open, inside, closeWindow } = await openPanel({ stores: running });
    const forget = inside(open("Delete memories", sees().el));

    await forget.click("button", "Everything");
    await forget.click("button", "Delete", 2);
    expect(activity.deletedSince).toEqual([]);
    expect(forget.button("Cancel")).not.toBeNull();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(forget.button("Cancel")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Everything");
    expect(closeWindow).not.toHaveBeenCalled();
    expect(activity.deletedSince).toEqual([]);
  });

  it("locks both answers while it deletes", async () => {
    let release = (): void => {};
    const { sees, activity, open, inside, settle } = await openPanel({
      stores: running,
      deleteGate: new Promise<void>((r) => (release = r)),
    });
    const forget = inside(open("Delete memories", sees().el));

    await forget.click("button", "Last hour");
    await forget.click("button", "Delete");
    expect(forget.button("Deleting…")?.disabled).toBe(true);
    expect(forget.button("Cancel")?.disabled).toBe(true);

    release();
    await settle();
    expect(activity.deletedSince).toHaveLength(1);
  });

  it("says that not everything was deleted, and tries again", async () => {
    const { sees, activity, open, inside, tab, value } = await openPanel({ stores: running });
    const row = sees();
    const forget = inside(open("Delete memories", row.el));
    activity.refuseDelete = true;

    await forget.click("button", "Everything");
    await forget.click("button", "Delete");
    expect(row.text()).toContain("Some of it couldn't be deleted");
    expect(live(tab).el.textContent).toBe("Some of it couldn't be deleted");
    const announced = [
      ...tab.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]'),
    ].filter((el) => (el.textContent ?? "").includes("Some of it couldn't be deleted"));
    expect(announced).toHaveLength(1);
    expect(value("Delete memories", row.el)).toBeNull();

    activity.refuseDelete = false;
    await row.click("button", "Try again");
    expect(document.activeElement).toBe(forget.button("Cancel"));
    await forget.click("button", "Delete");
    expect(activity.deletedSince).toEqual([0]);
    expect(row.text()).not.toContain("Some of it couldn't be deleted");
  });
});

describe("Remembers what I'm doing — the row it stands in for", () => {
  it("locks screen changes only while noticing can take over through its agent, reasons and health, and leaves Quiet for a while its own switch", async () => {
    const { tab, inside, value, stores, agent } = await openPanel({
      stores: (s) => {
        running(s);
        s.screenSettings.setEnabled(true);
      },
    });
    const all = inside(tab);
    expect([value(QUIET), all.toggle(QUIET)]).toEqual([
      "5 · 10 · 30 min",
      { on: true, disabled: false },
    ]);
    expect([value(SCREEN), all.toggle(SCREEN)]).toEqual([LOCK, { on: false, disabled: true }]);

    agent.emit({ kind: "disconnected" });
    expect([value(SCREEN), all.toggle(SCREEN)]).toEqual([null, { on: true, disabled: false }]);

    agent.emit({ kind: "ready", chat_id: "c", base_url: "http://127.0.0.1:8642" });
    expect(value(SCREEN)).toBe(LOCK);

    act(() => {
      for (const row of stores.speakingReasonsSettings.get().entries) {
        if (row.enabled) stores.speakingReasonsSettings.updateReason(row.id, { enabled: false });
      }
    });
    expect([value(SCREEN), all.toggle(SCREEN)]).toEqual([null, { on: true, disabled: false }]);

    act(() => stores.speakingReasonsSettings.updateReason("danger", { enabled: true }));
    expect(value(SCREEN)).toBe(LOCK);

    act(() => stores.speakingReasonsSettings.updateReason("danger", { rest_until: "2099-12-31" }));
    expect(value(SCREEN)).toBeNull();

    act(() => stores.speakingReasonsSettings.updateReason("danger", { rest_until: null }));
    expect(value(SCREEN)).toBe(LOCK);

    await all.click("switch", QUIET);
    expect(stores.proactiveSettings.get().enabled).toBe(false);
    expect(value(SCREEN)).toBe(LOCK);

    act(() => stores.decisionHealthSettings.set({ kind: "refused" }));
    expect(value(SCREEN)).toBeNull();
    expect(all.toggle(SCREEN)).toEqual({ on: true, disabled: false });
  });
});

describe("Remembers what I'm doing — a request that lands on it", () => {
  it.each([
    ["the key while it is not set up", undefined, "noticing", "Google key"],
    ["the switch once it is", running, "noticing", REMEMBER],
    ["the key when the key is asked for", running, "noticing_key", "Google key"],
    ["the picture switch when the picture is asked for", running, "noticing_picture", PICTURE],
  ] as const)("opens the row on %s", async (_name, stores, focus, target) => {
    const { tab } = await openPanel({
      stores,
      request: { page: "talk", focus: focus as "chat_key" },
    });
    const at = document.activeElement as HTMLInputElement;
    expect(at.getAttribute("aria-label") ?? at.labels?.[0]?.textContent).toBe(target);
    expect(tab.contains(at)).toBe(true);
    expect(at.closest("details:not([open])")).toBeNull();
  });
});

it("names each AI by its company and model, in the dropdown and on the row that holds it", async () => {
  const { sees, value, open, inside } = await openPanel({ stores: onAlibaba });
  const row = sees();
  expect(value(AI, row.el)).toBe(ALIBABA);

  const ai = inside(open(AI, row.el));
  expect(await ai.choices(AI)).toEqual([ALIBABA, [GOOGLE, ALIBABA]]);
  await ai.choose(AI, GOOGLE);
  expect(value(AI, row.el)).toBe(GOOGLE);
});

describe("Remembers what I'm doing — the record, the clock and the live regions", () => {
  it("shows that the record did not open as a trouble, not as remembering", async () => {
    const { sees, value } = await openPanel({ stores: running, recordOpen: false });
    const row = sees();

    expect(value(SEES)).toBe("Needs attention");
    expect(row.text()).toContain("Can't store what she remembers");
    await row.click("button", "About Can't store what she remembers");
    expect(document.body.textContent).toContain("Turn remembering off and on again.");
    expect(row.text()).not.toContain("Remembering Pause");
  });

  it("shows the agent trouble before a closed record when both are wrong", async () => {
    const { sees, value } = await openPanel({
      stores: running,
      recordOpen: false,
      agent: { kind: "disconnected" },
    });
    expect(value(SEES)).toBe("Needs attention");
    expect(sees().text()).toContain("Agent not connected");
    expect(sees().text()).not.toContain("Can't store what she remembers");
  });

  it("reads as on once the switch turns, and as trouble once the record says it could not open", async () => {
    const { sees, value, activity } = await openPanel({
      stores: (s) => {
        running(s);
        s.noticingSettings.setEnabled(false);
      },
    });
    const row = sees();
    act(() => fireEvent.click(row.el.querySelector(".yui-noticing-switch")!));
    expect(value(SEES)).toBe("On");

    act(() => activity.report(true));
    expect(value(SEES)).toBe("Needs attention");
    expect(row.text()).toContain("Can't store what she remembers");
  });

  type ReasonEditor = ReturnType<Awaited<ReturnType<typeof openPanel>>["inside"]>;
  it.each<[string, string, (reason: ReasonEditor) => unknown]>([
    [
      "the urgent hint",
      "Only for urgent things. She stays quiet during Rest and Focus.",
      (reason) => reason.click("radio", "Right away"),
    ],
    [
      "the length limit",
      "Up to 80 characters fit here.",
      (reason) => reason.type("Name", "a".repeat(80)),
    ],
    [
      "what is still missing",
      "Add a name and when it applies to turn it on",
      (reason) => reason.type("Name", ""),
    ],
  ])("puts %s of the reason editor in a live region that was already in the page", async (_name, message, bringUp) => {
    const { why, inside, open } = await openPanel({ stores: running });
    const reason = inside(open("Stuck", why().el));
    await reason.click("button", "Edit");

    const regions = (): HTMLElement[] => [
      ...reason.el.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]'),
    ];
    const before = regions();
    expect(before.some((el) => (el.textContent ?? "").includes(message))).toBe(false);

    await bringUp(reason);
    const holder = regions().find((el) => (el.textContent ?? "").includes(message));
    expect(holder).toBeDefined();
    expect(before).toContain(holder);
  });
});
