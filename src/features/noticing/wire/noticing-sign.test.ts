// @vitest-environment jsdom
// The notebook and its menu over the real settings stores and a fake activity record.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ActivityStatus } from "../../../io/activity/activity-client";
import { createFrontmostTracker } from "../../../io/window/frontmost-tracker";
import { createScreenshotSettings } from "../../../settings/capture/screenshot-settings";
import { createDecisionHealthSettings } from "../../../settings/noticing/decision-health-settings";
import { createDecisionKeySettings } from "../../../settings/noticing/decision-key-settings";
import { createNoticingSettings } from "../../../settings/noticing/noticing-settings";
import { createNoticingTimingSettings } from "../../../settings/noticing/noticing-timing-settings";
import { createExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import type { NoticingLastPicture } from "../../../ui/chips/noticing-tell";
import { setLocale } from "../../../ui/i18n";
import { createNoticingSign } from "./noticing-sign";

const NOW = new Date(2026, 11, 23, 15, 0).getTime();
const teardowns: (() => void)[] = [];

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const ACCEPTED = {
  answers: { check: { type: "noul", noul: 0.99 } },
};

function world(
  opts: {
    provider?: "google" | "alibaba";
    titles?: boolean;
    /** Noticing is switched on. */
    on?: boolean;
    /** Whether the activity record opened; false simulates a keychain save refusal. */
    recordOn?: boolean;
    agentConnected?: boolean;
    supported?: boolean;
    everyMessage?: boolean;
    lastPicture?: NoticingLastPicture | null;
    answer?: () => Response | Promise<Response>;
  } = {},
) {
  const keys = createDecisionKeySettings();
  const noticingSettings = createNoticingSettings({ keys });
  const decisionHealthSettings = createDecisionHealthSettings();
  const excludedAppsSettings = createExcludedAppsSettings();
  const screenshotSettings = createScreenshotSettings();
  if (opts.everyMessage) screenshotSettings.setEnabled(true);
  const provider = opts.provider ?? "google";
  noticingSettings.setProvider(provider);
  noticingSettings.setKey(provider, "example-key-0000");
  noticingSettings.setAddress("alibaba", "https://example.maas.aliyuncs.com");
  noticingSettings.setAccepted(provider, true);
  noticingSettings.setEnabled(opts.on ?? true);

  const tracker = createFrontmostTracker();
  tracker.onTick({
    event_name: "os_idle_tick",
    ts: NOW,
    data: { frontmost_app: "Sketchbook", frontmost_title: "Draft" },
  });
  let frontOverride: string | undefined;
  let hasFrontOverride = false;
  const front: { app: string | undefined } = {
    get app() {
      return hasFrontOverride ? frontOverride : tracker.lastApp();
    },
    set app(next: string | undefined) {
      if (next === undefined) {
        hasFrontOverride = true;
        frontOverride = undefined;
      } else {
        hasFrontOverride = false;
        tracker.onTick({
          event_name: "os_idle_tick",
          ts: Date.now(),
          data: { frontmost_app: next, frontmost_title: "Window" },
        });
      }
    },
  };
  const did: string[] = [];
  const requests: { url: string; key: string | null }[] = [];
  const agentListeners = new Set<() => void>();
  let connected = opts.agentConnected ?? true;
  const agent = {
    get: () => connected,
    subscribe(cb: () => void) {
      agentListeners.add(cb);
      return () => {
        agentListeners.delete(cb);
      };
    },
  };
  const setAgentConnected = (next: boolean): void => {
    connected = next;
    for (const cb of agentListeners) cb();
  };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    requests.push({
      url: String(input),
      key: headers.get("x-goog-api-key") ?? headers.get("authorization"),
    });
    return (await opts.answer?.()) ?? Response.json(ACCEPTED);
  }) as typeof globalThis.fetch;
  let settle: ((ok: boolean) => void) | null = null;
  const record = (what: string): Promise<void> => {
    did.push(what);
    return new Promise((resolve, reject) => {
      settle = (ok) => (ok ? resolve() : reject(new Error("a file could not be removed")));
    });
  };
  const shell = { failed: opts.recordOn === false };
  const status = (): ActivityStatus => ({
    on: !shell.failed,
    failed: shell.failed,
    paused: false,
    opened_new: false,
    titles_readable: opts.titles ?? true,
  });
  const statusListeners = new Set<(status: ActivityStatus) => void>();
  const lastPic: { current: NoticingLastPicture | null } = {
    current: opts.lastPicture ?? null,
  };
  const sign = createNoticingSign({
    settings: {
      noticingSettings,
      noticingTimingSettings: createNoticingTimingSettings(),
      decisionHealthSettings,
      excludedAppsSettings,
      decisionKeySettings: keys,
      screenshotSettings,
    },
    activity: {
      onStatus(listener) {
        statusListeners.add(listener);
        void Promise.resolve().then(() => listener(status()));
        return () => void statusListeners.delete(listener);
      },
      deleteSince: (ms) => record(`delete since ${new Date(ms).toTimeString().slice(0, 5)}`),
      deleteAll: () => record("delete all"),
    },
    takesOver: () => noticingSettings.get().enabled && !noticingSettings.get().paused,
    agentConnected: agent,
    getFetch: async () => fetchImpl,
    frontApp: () => front.app,
    subscribeFrontApp: tracker.subscribe,
    frontWindowSupported: async () => opts.supported ?? true,
    lastPicture: () => lastPic.current,
    subscribeLastPicture: () => () => {},
    openSettings: (page, focus) =>
      void did.push(focus ? `settings ${page} ${focus}` : `settings ${page}`),
    openScreenSettings: () => void did.push("screen settings"),
    openUrl: async (url) => void did.push(url),
    register: (dispose) => void teardowns.push(dispose),
  });
  const tell = sign.tell(() => void did.push("open menu"));
  const rows = () =>
    sign.menu.read().rows.map((row) => [row.id, row.label, ...(row.value ? [row.value] : [])]);
  return {
    noticingSettings,
    decisionHealthSettings,
    excludedAppsSettings,
    screenshotSettings,
    keys,
    front,
    lastPic,
    did,
    requests,
    agent,
    setAgentConnected,
    /** The record opened, or could not. */
    recordTold(failed: boolean): void {
      shell.failed = failed;
      for (const listener of statusListeners) listener(status());
    },
    sign,
    tell,
    rows,
    settle: async (ok: boolean) => {
      settle?.(ok);
      await vi.advanceTimersByTimeAsync(0);
    },
    ready: () => vi.advanceTimersByTimeAsync(0),
  };
}

const IDLE_ROWS = [
  ["pause", "Pause"],
  ["picture", "Window picture", "Off · Set up in Settings"],
  ["forget", "Delete memories"],
  ["app", "Exclude this app", "Sketchbook"],
  ["settings", "Settings"],
];

it("tells nothing while noticing is off, and the remembering line with five pills while it is on", async () => {
  const off = world({ on: false });
  expect(off.tell.get()).toBeNull();

  const w = world();
  await w.ready();
  w.sign.menu.opened();

  expect(w.tell.get()).toEqual({
    look: "on",
    text: "Remembering apps and windows",
    danger: false,
    menuOpen: true,
    coversScreen: true,
  });
  expect([w.sign.menu.read().status, w.rows()]).toEqual([
    "Remembering apps and windows",
    IDLE_ROWS,
  ]);
});

it("pauses and resumes through the settings store", async () => {
  const w = world();
  w.sign.menu.opened();
  const redraws = vi.fn();
  w.sign.menu.subscribe(redraws);

  await w.sign.menu.pick("pause");
  expect([
    w.noticingSettings.get().paused,
    w.tell.get()?.look,
    w.sign.menu.read().status,
    w.rows()[0],
    redraws.mock.calls.length > 0,
  ]).toEqual([true, "paused", "Paused", ["pause", "Resume"], true]);

  await w.sign.menu.pick("pause");
  expect(w.noticingSettings.get().paused).toBe(false);
});

it.each([
  ["hour", "delete since 14:00", "Deleted the last hour"],
  ["all", "delete all", "Deleted everything"],
])("deletes %s through the activity record and tells it once done", async (pick, asked, done) => {
  const w = world();
  w.sign.menu.opened();

  const running = w.sign.menu.pick(pick);
  void w.sign.menu.pick(pick);
  const busy = w.sign.menu.read();
  expect([w.did, w.rows()[2], busy.rows[2]?.choices, busy.announcement]).toEqual([
    [asked],
    ["forget", "Delete memories", "Deleting…"],
    undefined,
    "",
  ]);

  await w.settle(true);
  await running;
  const after = w.sign.menu.read();
  expect([w.rows()[2], after.rows[2]?.tone, after.announcement]).toEqual([
    ["forget", "Delete memories", done],
    undefined,
    done,
  ]);
});

it("tells that not everything was deleted, logs the span and starts clean at the next open", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const w = world();
  w.sign.menu.opened();
  void w.sign.menu.pick("all");
  await w.settle(false);

  const failed = w.sign.menu.read();
  expect([w.rows()[2], failed.rows[2]?.tone, failed.announcement]).toEqual([
    ["forget", "Delete memories", "Some of it couldn't be deleted"],
    "failed",
    "Some of it couldn't be deleted",
  ]);
  expect(warn.mock.calls).toContainEqual([
    "[YUI][noticing-sign] delete_incomplete",
    { span: "all" },
  ]);

  w.sign.menu.closed();
  w.sign.menu.opened();
  expect([w.rows(), w.sign.menu.read().announcement]).toEqual([IDLE_ROWS, ""]);
});

it("keeps a result that arrived after the menu closed for the next open", async () => {
  const w = world();
  w.sign.menu.opened();
  void w.sign.menu.pick("all");
  w.sign.menu.closed();
  await w.settle(false);

  w.sign.menu.opened();

  expect(w.rows()[2]).toEqual(["forget", "Delete memories", "Some of it couldn't be deleted"]);
});

it("leaves the app out that was in front before the menu opened, and takes it back", async () => {
  const w = world();
  w.sign.menu.opened();
  w.front.app = "Notes";

  await w.sign.menu.pick("app");
  expect([w.excludedAppsSettings.get(), w.rows()[3], w.sign.menu.read().announcement]).toEqual([
    ["Sketchbook"],
    ["app", "Remember this app again", "Sketchbook"],
    "Excluded: Sketchbook",
  ]);

  await w.sign.menu.pick("app");
  expect([w.excludedAppsSettings.get(), w.rows()[3]]).toEqual([[], IDLE_ROWS[3]]);
});

it("offers no app pill when no app was seen in front", () => {
  const w = world();
  w.front.app = undefined;
  w.sign.menu.opened();
  expect(w.rows().map(([id]) => id)).toEqual(["pause", "picture", "forget", "settings"]);
});

const TROUBLES = [
  {
    name: "a refused key",
    set: (w: ReturnType<typeof world>) => w.decisionHealthSettings.set({ kind: "refused" }),
    look: "trouble",
    danger: true,
    text: "The Google key was refused",
    fix: "Change key",
    does: "settings talk noticing_key",
  },
  {
    name: "a key not checked since it changed",
    set: (w: ReturnType<typeof world>) => w.noticingSettings.setAccepted("google", false),
    look: "trouble",
    danger: true,
    text: "This key hasn't been checked",
    fix: "Check the key",
    does: "settings talk noticing_key",
  },
  {
    name: "a used-up day",
    set: (w: ReturnType<typeof world>) =>
      w.decisionHealthSettings.set({
        kind: "used_up",
        resetsAt: new Date(NOW + 3_600_000).toISOString(),
      }),
    look: "trouble",
    danger: false,
    text: "Today's free quota is used up",
    fix: "Change key",
    does: "settings talk noticing_key",
  },
  {
    name: "blocked window titles",
    opts: { titles: false },
    set: () => {},
    look: "trouble",
    danger: true,
    text: "Screen recording is off for YUI",
    fix: "Open screen settings",
    does: "screen settings",
  },
  {
    name: "a used-up plan",
    opts: { provider: "alibaba" as const },
    set: (w: ReturnType<typeof world>) => w.decisionHealthSettings.set({ kind: "used_up" }),
    look: "trouble",
    danger: false,
    text: "This month's quota is used up",
    fix: "Open Alibaba Cloud",
    does: "https://www.alibabacloud.com/help/en/model-studio/get-api-key",
  },
];

it.each(
  TROUBLES,
)("tells $name on the notebook and as the menu's first pill, with its fix", async (row) => {
  const w = world(row.opts);
  await w.ready();
  row.set(w);
  w.sign.menu.opened();

  const tell = w.tell.get();
  const { status, rows } = w.sign.menu.read();
  expect([tell?.look, tell?.danger, tell?.text, tell?.action?.label]).toEqual([
    row.look,
    row.danger,
    row.text,
    row.fix,
  ]);
  expect([status, rows.length, rows[0]]).toEqual([
    undefined,
    6,
    {
      id: "fix",
      icon: "note-fail",
      label: row.text,
      value: row.fix,
      tone: "trouble",
      closes: true,
    },
  ]);

  tell?.action?.onClick();
  await w.sign.menu.pick("fix");
  expect(w.did).toEqual([row.does, row.does]);
});

it("opens a used-up Alibaba plan without a reset time on the next local day", async () => {
  const w = world({ provider: "alibaba" });
  await w.ready();
  const yesterday = new Date(NOW);
  yesterday.setDate(yesterday.getDate() - 1);
  w.decisionHealthSettings.set({ kind: "used_up", usedUpAt: yesterday.toISOString() });
  expect(w.tell.get()?.look).toBe("on");

  w.decisionHealthSettings.set({ kind: "used_up" });
  expect(w.tell.get()?.look).toBe("trouble");
  await vi.advanceTimersByTimeAsync(9 * 60 * 60_000);
  expect(w.tell.get()?.look).toBe("on");
});

it("leaves the notebook as it is after no answer, and tells it in the menu alone", async () => {
  const w = world();
  await w.ready();
  w.decisionHealthSettings.set({ kind: "unreachable" });
  w.sign.menu.opened();

  const tell = w.tell.get();
  expect([tell?.look, tell?.text, tell?.action]).toEqual([
    "on",
    "Remembering apps and windows",
    undefined,
  ]);
  expect(w.rows()[0]).toEqual(["fix", "Couldn't connect to Google", "Check again"]);
});

it("drops the used-up notice when the day's requests start again", () => {
  const w = world();
  const redraws = vi.fn();
  w.tell.subscribe(redraws);
  w.decisionHealthSettings.set({
    kind: "used_up",
    resetsAt: new Date(NOW + 3_600_000).toISOString(),
  });
  const during = w.tell.get()?.look;
  redraws.mockClear();

  vi.advanceTimersByTime(3_600_000);

  expect([during, w.tell.get()?.look, redraws.mock.calls.length]).toEqual(["trouble", "on", 1]);
});

it("tells no trouble while paused", () => {
  const w = world();
  w.decisionHealthSettings.set({ kind: "refused" });
  w.noticingSettings.setPaused(true);
  expect([w.tell.get()?.look, w.sign.menu.read().status]).toEqual(["paused", "Paused"]);
});

it("never writes the key or its address into a row", () => {
  const w = world({ provider: "alibaba" });
  w.decisionHealthSettings.set({ kind: "refused" });
  w.sign.menu.opened();
  const shown = JSON.stringify([w.sign.menu.read(), w.tell.get()]);
  expect([
    shown.includes("The Alibaba Cloud key was refused"),
    shown.includes("example-key"),
    shown.includes("maas.aliyuncs.com"),
  ]).toEqual([true, false, false]);
});

it("opens its menu on a press, and starts the column at the notebook", () => {
  const w = world();
  const button = document.createElement("button");
  button.getBoundingClientRect = () => new DOMRect(188, 29, 24, 23);

  w.tell.onPress(button);

  expect([w.did, w.sign.menu.anchor()]).toEqual([
    ["open menu"],
    { head: 29, chest: { x: 200, y: 40.5 } },
  ]);
});

it("opens the page that holds the noticing settings from the Settings pill", async () => {
  const w = world();
  await w.sign.menu.pick("settings");
  expect(w.did).toEqual(["settings talk noticing"]);
});

it("tells her agent is not connected on the notebook and menu, with Connect opening Connection", async () => {
  const w = world({ agentConnected: false });
  await w.ready();
  w.sign.menu.opened();

  const tell = w.tell.get();
  expect([tell?.look, tell?.danger, tell?.text, tell?.action?.label]).toEqual([
    "trouble",
    true,
    "Agent not connected",
    "Connect",
  ]);
  expect(w.rows()[0]).toEqual(["fix", "Agent not connected", "Connect"]);

  await w.sign.menu.pick("fix");
  expect(w.did).toEqual(["settings connection"]);

  w.setAgentConnected(true);
  expect(w.tell.get()?.look).toBe("on");
});

it("tells that she can't store what she remembers when the record did not open, and drops it once it does", async () => {
  const w = world({ recordOn: false });
  await w.ready();
  w.sign.menu.opened();

  const tell = w.tell.get();
  expect([tell?.look, tell?.danger, tell?.text, tell?.action]).toEqual([
    "trouble",
    true,
    "Can't store what she remembers",
    undefined,
  ]);
  expect(w.rows()[0]).toEqual([
    "fix",
    "Can't store what she remembers",
    "Turn remembering off and on again.",
  ]);

  w.recordTold(false);
  expect([w.tell.get()?.look, w.tell.get()?.text]).toEqual(["on", "Remembering apps and windows"]);
  w.recordTold(true);
  expect([w.tell.get()?.look, w.tell.get()?.text]).toEqual([
    "trouble",
    "Can't store what she remembers",
  ]);
});

it.each<[string, () => Response, string[], "on" | "trouble", string | undefined, string[]]>([
  [
    "succeeds",
    () => Response.json(ACCEPTED),
    [],
    "on",
    "Remembering apps and windows",
    ["pause", "Pause"],
  ],
  [
    "fails because the key was refused",
    () => new Response("{}", { status: 401 }),
    ["settings talk noticing_key"],
    "trouble",
    undefined,
    ["fix", "The Google key was refused", "Change key"],
  ],
  [
    "still cannot be reached",
    () => new Response("{}", { status: 503 }),
    [],
    "on",
    undefined,
    ["fix", "Couldn't connect to Google", "Check again"],
  ],
])("runs the key check on Check again and shows the outcome in the menu: %s", async (_name, answer, did, look, status, firstRow) => {
  const w = world({ answer });
  await w.ready();
  w.decisionHealthSettings.set({ kind: "unreachable" });
  w.sign.menu.opened();
  expect(w.rows()[0]).toEqual(["fix", "Couldn't connect to Google", "Check again"]);

  await w.sign.menu.pick("fix");

  const tell = w.tell.get();
  expect(w.requests).toHaveLength(1);
  expect([w.did, tell?.look, tell?.menuOpen, w.sign.menu.read().status, w.rows()[0]]).toEqual([
    did,
    look,
    true,
    status,
    firstRow,
  ]);
});

it.each([
  [
    "not set up",
    {},
    () => {},
    { value: "Off · Set up in Settings", checked: undefined, closes: true, look: "on" },
  ],
  [
    "off",
    {},
    (w: ReturnType<typeof world>) => {
      w.noticingSettings.setSendWindowImage(true);
      w.noticingSettings.setSendWindowImage(false);
    },
    { value: "Off", checked: false, closes: undefined, look: "on" },
  ],
  [
    "on",
    {},
    (w: ReturnType<typeof world>) => w.noticingSettings.setSendWindowImage(true),
    { value: "On", checked: true, closes: undefined, look: "pic" },
  ],
  [
    "paused",
    {},
    (w: ReturnType<typeof world>) => {
      w.noticingSettings.setSendWindowImage(true);
      w.noticingSettings.setPaused(true);
    },
    { value: "Paused", checked: "mixed", closes: undefined, look: "paused" },
  ],
  [
    "excluded app",
    {},
    (w: ReturnType<typeof world>) => {
      w.noticingSettings.setSendWindowImage(true);
      w.excludedAppsSettings.add("Sketchbook");
    },
    { value: "Not for Sketchbook", checked: "mixed", closes: undefined, look: "on" },
  ],
  [
    "blocked",
    { titles: false },
    (w: ReturnType<typeof world>) => w.noticingSettings.setSendWindowImage(true),
    { value: "Needs permission", checked: "mixed", closes: undefined, look: "trouble" },
  ],
  [
    "not supported",
    { supported: false },
    (w: ReturnType<typeof world>) => w.noticingSettings.setSendWindowImage(true),
    null,
  ],
] as const)("shows the Window picture pill by state: %s", async (_name, opts, setup, expected) => {
  const w = world(opts);
  setup(w);
  await w.ready();
  w.sign.menu.opened();

  const pill = w.sign.menu.read().rows.find((row) => row.id === "picture");
  if (expected === null) {
    expect([pill, w.tell.get()?.look]).toEqual([undefined, "on"]);
    return;
  }
  expect([pill?.label, pill?.value, pill?.checked, pill?.closes, w.tell.get()?.look]).toEqual([
    "Window picture",
    expected.value,
    expected.checked,
    expected.closes,
    expected.look,
  ]);
});

it("opens Settings at the picture switch on first press, then toggles in place and names live every-message share", async () => {
  const w = world({
    everyMessage: true,
    lastPicture: { app: "VS Code", at: NOW - 120_000 },
  });
  await w.ready();
  w.sign.menu.opened();

  await w.sign.menu.pick("picture");
  expect([w.did, w.noticingSettings.get().sendWindowImage]).toEqual([
    ["settings talk noticing_picture"],
    false,
  ]);

  w.noticingSettings.setSendWindowImage(true);
  const activeMenu = w.sign.menu.read();
  expect([activeMenu.status, activeMenu.substatus]).toEqual([
    "Remembering apps and windows · with window pictures",
    "Last picture: VS Code, 2 min. ago",
  ]);

  await w.sign.menu.pick("picture");
  expect([
    w.noticingSettings.get().sendWindowImage,
    w.sign.menu.read().status,
    w.sign.menu.read().announcement,
  ]).toEqual([
    false,
    "Window pictures off · Your screen still goes with each message",
    "Window pictures off · Your screen still goes with each message",
  ]);

  await w.sign.menu.pick("picture");
  expect([w.noticingSettings.get().sendWindowImage, w.sign.menu.read().announcement]).toEqual([
    true,
    "Window pictures on",
  ]);
});

it("ages 'Last picture' every minute only while the menu stays open", async () => {
  const w = world({ lastPicture: { app: "VS Code", at: NOW } });
  await w.ready();
  const redraws = vi.fn();
  w.sign.menu.subscribe(redraws);
  w.sign.menu.opened();
  expect(w.sign.menu.read().substatus).toBe("Last picture: VS Code, just now");
  redraws.mockClear();

  vi.advanceTimersByTime(60_000);
  expect([redraws.mock.calls.length, w.sign.menu.read().substatus]).toEqual([
    1,
    "Last picture: VS Code, 1 min. ago",
  ]);

  w.sign.menu.closed();
  redraws.mockClear();
  vi.advanceTimersByTime(60_000);
  expect(redraws.mock.calls.length).toBe(0);
});

it("keeps the every-message share status line even when a trouble row is shown", async () => {
  const w = world({ everyMessage: true });
  await w.ready();
  w.decisionHealthSettings.set({ kind: "refused" });
  w.sign.menu.opened();

  const { status, rows } = w.sign.menu.read();
  expect([rows[0]?.id, status]).toEqual([
    "fix",
    "Window pictures off · Your screen still goes with each message",
  ]);
});

it("leaves the note-pic look when an excluded app comes to the front through frontmost-tracker", async () => {
  const w = world();
  await w.ready();
  w.noticingSettings.setSendWindowImage(true);
  w.excludedAppsSettings.add("1Password");
  const redraws = vi.fn();
  w.tell.subscribe(redraws);
  expect(w.tell.get()?.look).toBe("pic");

  w.front.app = "1Password";
  expect([redraws.mock.calls.length, w.tell.get()?.look]).toEqual([1, "on"]);

  w.front.app = "Sketchbook";
  expect([redraws.mock.calls.length, w.tell.get()?.look]).toEqual([2, "pic"]);
});
