// @vitest-environment jsdom
/** noticing-rows.test.tsx — Remembers and speaks first on the Talk first tab: the setup, the statement, the failures, the deletes, and the rows it stands in for. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSettingsStores } from "../../../../../settings/settings-stores";
import { setLocale, t } from "../../../../../ui/i18n";
import {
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
const LOCK = "Remembering does this now";
const AI = "The AI that picks the moment";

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

afterEach(closePanels);

describe("Remembers and speaks first — at rest and set up", () => {
  it("shows two folded rows with a name and a value", async () => {
    const { value } = await openPanel();
    expect([value(SEES), value(WHY)]).toEqual(["Off", "5"]);
  });

  it("offers one button until remembering is first turned on, and one switch from then on", async () => {
    const { sees, stores, requests, value } = await openPanel();
    const row = sees();
    expect(row.hasSwitch(REMEMBER)).toBe(false);
    expect(row.button("Start remembering")?.disabled).toBe(true);

    row.type("Google key", " made-up-key ");
    await row.click("button", "Check");
    expect(requests.map((r) => r.key)).toEqual(["made-up-key"]);
    expect(row.text()).toContain("The key works");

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
    const keeps = "What she already remembers is deleted after 14 days.";
    expect(row.text()).not.toContain(keeps);

    await row.click("button", "Pause");
    expect(stores.noticingSettings.get().paused).toBe(true);
    expect(value(SEES)).toBe("Paused");
    expect(row.text()).toContain(keeps);

    await row.click("button", "Resume");
    expect(row.text()).not.toContain(keeps);
    await row.click("switch", REMEMBER);
    expect(row.text()).toContain(keeps);
    await row.click("button", "Delete it now");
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
    expect(row.text()).toContain("Paste the address as Alibaba Cloud shows it.");
    expect(document.activeElement).toBe(row.field("Alibaba Cloud address"));
    expect(stores.noticingSettings.get().address.alibaba).toBe("");
  });

  it("keeps one excluded list, which names the apps on its closed row", async () => {
    const { sees, stores, open, inside, value } = await openPanel({ stores: running });
    const row = sees();
    expect(value("Excluded apps", row.el)).toBe("None");

    const apps = inside(open("Excluded apps", row.el));
    expect(apps.text()).toContain("Neither remembered nor sent.");
    expect(apps.text()).toContain("hidden at once and deleted after 14 days");
    await apps.click("button", "Slack");

    expect(stores.excludedAppsSettings.get()).toEqual(["Slack"]);
    expect(value("Excluded apps", row.el)).toBe("Slack");
  });
});

describe("Remembers and speaks first — what is sent", () => {
  it("states the fact in the closed title, with the picked company", async () => {
    const { sees, stores } = await openPanel();
    const row = sees();
    expect(cautionTitle(row.el)).toBe("Caution · Some information goes to Google");

    await row.click("radio", "Alibaba Cloud");
    expect(stores.noticingSettings.get().provider).toBe("alibaba");
    expect(cautionTitle(row.el)).toBe("Caution · Some information goes to Alibaba Cloud");
    expect(statement(row.el)).toContain("It says it doesn't use this for training.");
  });

  it("lists all that a request, the record and the agent hold", async () => {
    const { sees } = await openPanel({ stores: running });
    expect(statement(sees().el)).toEqual([
      "When she asks",
      "When your window changes, a Thread has news or you come back, she asks whether it is worth speaking. Each character on the desktop asks on its own.",
      "What is sent",
      "- the date and time now",
      "- the app names and titles of the window in front, recent ones and earlier ones like it, and when they were in front",
      "- the titles of Threads waiting for you",
      "- her reasons, her card with your name in it, and the last lines she started",
      "What is not sent",
      "Apart from the lines she started, your conversation is not sent. Excluded apps are not sent.",
      "At Google",
      "It may use what a free key sends to improve its products.",
      "On this computer",
      "The time, the app name, the window title and when you were away are stored encrypted and deleted after 14 days. She doesn't see what you type into other apps, only what shows in a window's title.",
      "To your agent",
      "What she finds in what she remembers, and when she speaks first, the app name and title of that window and of an earlier one like it.",
    ]);
  });

  it("follows the quiet switch and the titles she cannot read", async () => {
    const { sees } = await openPanel({
      stores: (s) => {
        running(s);
        s.speakingReasonsSettings.setQuiet(true);
      },
      titlesReadable: false,
    });
    const lines = statement(sees().el);
    expect(lines[1]).toBe(
      "When your window changes, a Thread has news or you come back, and when a check-in is due, she asks whether it is worth speaking. Each character on the desktop asks on its own.",
    );
    expect(lines).toContain(
      "- the app names of the window in front and recent ones, and when they were in front (no titles for windows she sees now)",
    );
    expect(lines).toContain(
      "The time, the app name and when you were away are stored encrypted and deleted after 14 days. She doesn't see what you type into other apps.",
    );
    expect(lines.at(-1)).toBe(
      "What she finds in what she remembers, and when she speaks first, the app name of that window.",
    );
  });
});

describe("Remembers and speaks first — when a check fails", () => {
  it.each([
    [
      "a key Google refuses",
      undefined,
      "Google key",
      () => new Response("{}", { status: 401 }),
      "The Google key was refused Make a new key",
      { kind: "refused" },
      false,
    ],
    [
      "a key Alibaba Cloud refuses, or one of another plan",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("{}", { status: 401 }),
      "The Alibaba Cloud key was refused Make a new key",
      { kind: "refused" },
      false,
    ],
    [
      "a key whose free day is used up",
      undefined,
      "Google key",
      () => new Response("requests per day", { status: 429 }),
      "Today's free requests are used up",
      { kind: "used_up", resetsAt: expect.any(String) },
      true,
    ],
    [
      "a key whose plan is used up",
      alibaba,
      "Alibaba Cloud key",
      () => new Response("insufficient_quota", { status: 429 }),
      "This month's plan is used up Open Alibaba Cloud",
      { kind: "used_up", usedUpAt: expect.any(String) },
      true,
    ],
    [
      "no answer",
      undefined,
      "Google key",
      () => new Response("{}", { status: 503 }),
      "Couldn't reach Google just now Check again",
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
        row.click("radio", "Alibaba Cloud"),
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

describe("Remembers and speaks first — when it fails while she remembers", () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();

  it.each([
    [
      "Google refuses the key",
      running,
      { kind: "refused" },
      "The Google key was refused",
      "Change key",
      /Check that you copied all of it\. Until then she doesn't speak about what she notices\. Greetings and messages still work, and she still remembers, on this computer\./,
      "Needs a look",
    ],
    [
      "the free day is used up",
      running,
      { kind: "used_up", resetsAt: soon },
      "Today's free requests are used up",
      "Use another key",
      /They start again at .+ (today|tomorrow)\. Until then/,
      "Needs a look",
    ],
    [
      "the plan is used up",
      onAlibaba,
      { kind: "used_up" },
      "This month's plan is used up",
      null,
      /It starts again with the next month of your subscription\. Until then/,
      "Needs a look",
    ],
    [
      "Google cannot be reached",
      running,
      { kind: "unreachable" },
      "Couldn't reach Google just now",
      "Check again",
      /She asks again at the next change\. She still remembers, on this computer\./,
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
    expect(row.text()).toContain("The key isn't checked yet");
    expect(value(SEES)).toBe("Needs a look");
  });

  it("takes a quota that has opened again for a working key", async () => {
    const { sees, value } = await openPanel({
      stores: (s) => {
        running(s);
        s.decisionHealthSettings.set({ kind: "used_up", resetsAt: "2026-01-01T08:00:00.000Z" });
      },
    });
    expect(value(SEES)).toBe("On");
    expect(sees().text()).not.toContain("used up");
  });

  it("says that window titles are blocked until the permission is given", async () => {
    const { sees, activity, openScreenSettings, settle, value } = await openPanel({
      stores: running,
      titlesReadable: false,
    });
    const row = sees();
    expect(row.text()).toContain("Can't see window titles");
    expect(value(SEES)).toBe("Needs a look");
    await row.click("button", "Open screen settings");
    expect(openScreenSettings).toHaveBeenCalledOnce();

    activity.readable = true;
    fireEvent.focus(window);
    await settle();
    expect(row.text()).not.toContain("Can't see window titles");
    expect(value(SEES)).toBe("On");
  });

  it("says that her agent is not connected, and opens Connection", async () => {
    const { sees, agent, qc, value } = await openPanel({
      stores: running,
      agent: { kind: "failed", code: 4401 },
    });
    const row = sees();
    expect(row.text()).toContain("Your agent isn't connected");
    expect(value(SEES)).toBe("Needs a look");

    await row.click("button", "Connect");
    expect(qc.selectedTab()).toBe("connection");

    agent.emit({ kind: "ready", chat_id: "c", base_url: "http://127.0.0.1:8642" });
    expect(row.text()).not.toContain("Your agent isn't connected");
  });
});

describe("Remembers and speaks first — deleting", () => {
  /** The one region that reads results out, with whether anything hides it. */
  const live = (tab: HTMLElement) => {
    const regions = [...tab.querySelectorAll<HTMLElement>(".yui-noticing__live")];
    expect(regions).toHaveLength(1);
    const [el] = regions;
    return { el: el!, seen: !el!.closest("[hidden], details:not([open])") };
  };

  it.each([
    ["Last hour", "Delete the last hour?", "The last hour is deleted", 3_600_000],
    ["Everything", "Delete everything?", "Everything is deleted", null],
  ])("deletes %s after one more question that starts on Cancel", async (pick, question, done, span) => {
    const { sees, activity, open, inside, value, tab } = await openPanel({ stores: running });
    const row = sees();
    const region = live(tab);
    const forget = inside(open("Delete memories", row.el));

    await forget.click("button", pick);
    expect(forget.text()).toContain(`${question}What was already sent can't be called back.`);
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
    expect(row.text()).toContain("Not everything was deleted");
    expect(live(tab).el.textContent).toBe("Not everything was deleted");
    expect(value("Delete memories", row.el)).toBeNull();

    activity.refuseDelete = false;
    await row.click("button", "Try again");
    expect(document.activeElement).toBe(forget.button("Cancel"));
    await forget.click("button", "Delete");
    expect(activity.deletedSince).toEqual([0]);
    expect(row.text()).not.toContain("Not everything was deleted");
  });
});

describe("Remembers and speaks first — the rows it stands in for", () => {
  it("takes over check-ins and screen changes only while it can ask, and keeps their switches", async () => {
    const { tab, inside, value, stores, open } = await openPanel({
      stores: (s) => {
        running(s);
        s.screenSettings.setEnabled(true);
      },
    });
    const all = inside(tab);
    expect([value(QUIET), value(SCREEN)]).toEqual([LOCK, LOCK]);
    expect(all.toggle(QUIET)).toEqual({ on: false, disabled: true });
    expect(all.toggle(SCREEN)).toEqual({ on: false, disabled: true });
    expect(open(QUIET)).not.toBeNull();

    act(() => stores.decisionHealthSettings.set({ kind: "refused" }));
    expect([value(QUIET), value(SCREEN)]).toEqual(["5 · 10 · 30 min", null]);
    expect(all.toggle(QUIET)).toEqual({ on: true, disabled: false });
    expect(all.toggle(SCREEN)).toEqual({ on: true, disabled: false });
  });

  it("holds the switch for looking when it has been quiet inside Quiet for a while", async () => {
    const { open, inside, stores } = await openPanel({ stores: running });
    const quiet = inside(open(QUIET));
    const name = "Check in when it has been quiet";
    expect(quiet.toggle(name)).toEqual({ on: false, disabled: false });

    await quiet.click("switch", name);
    expect(stores.speakingReasonsSettings.get().quiet).toBe(true);
  });
});

describe("Remembers and speaks first — a request that lands on it", () => {
  it.each([
    ["the key while it is not set up", undefined, "noticing", "Google key"],
    ["the switch once it is", running, "noticing", REMEMBER],
    ["the key when the key is asked for", running, "noticing_key", "Google key"],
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

it("names the row that opens the AI settings, once she remembers", async () => {
  const { sees, value } = await openPanel({ stores: onAlibaba });
  expect(value(AI, sees().el)).toBe("Alibaba Cloud");
});

describe("Remembers and speaks first — the record, the clock and the live regions", () => {
  it("shows that the record did not open as a trouble, not as remembering", async () => {
    const { sees, value } = await openPanel({ stores: running, recordOpen: false });
    const row = sees();

    expect(value(SEES)).toBe("Needs a look");
    expect(row.text()).toContain("Can't store what she remembers");
  });

  it("lets a used-up quota without a reset time open again on the next local day", async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const { sees, value, stores } = await openPanel({
      stores: (s) => {
        running(s);
        s.screenSettings.setEnabled(true);
        s.decisionHealthSettings.set({ kind: "used_up", usedUpAt: yesterday.toISOString() });
      },
    });

    expect(value(SEES)).toBe("On");
    expect(sees().text()).not.toContain("used up");
    expect(value("Quiet for a while")).toBe("Remembering does this now");
    expect(stores.decisionHealthSettings.get().kind).toBe("used_up");
  });

  it("announces a failed delete once", async () => {
    const { sees, activity, open, inside, tab } = await openPanel({ stores: running });
    const forget = inside(open("Delete memories", sees().el));
    activity.refuseDelete = true;

    await forget.click("button", "Everything");
    await forget.click("button", "Delete");

    const announced = [
      ...tab.querySelectorAll<HTMLElement>('[role="status"], [role="alert"]'),
    ].filter((el) => (el.textContent ?? "").includes("Not everything was deleted"));
    expect(announced).toHaveLength(1);
  });

  it("keeps the reasons and editor live regions mounted while they hold no text", async () => {
    const { why, inside, open } = await openPanel({ stores: running });
    const row = why();
    expect(row.el.querySelectorAll('[role="status"]').length).toBeGreaterThan(0);

    const reason = inside(open("Where you are stuck", row.el));
    await reason.click("button", "Edit");
    expect(reason.el.querySelectorAll('[role="status"]').length).toBeGreaterThanOrEqual(2);
  });

  it("words the excluded note, the question and the quiet row in ko and ja", () => {
    setLocale("ko");
    expect(t("noticing.excluded_note")).toContain("그 앱의 지난 기억은 바로 숨기고");
    expect(t("noticing.ask")).toBe("열어 둔 창을 기억할까요?");
    expect(t("speaks_when_quiet.label")).toBe("조용할 때도 살펴보기");

    setLocale("ja");
    expect(t("noticing.excluded_note")).toContain("そのアプリについて覚えたことはすぐに隠し");
    expect(t("speaks_when_quiet.label")).toBe("静かなときも確かめる");
  });
});
