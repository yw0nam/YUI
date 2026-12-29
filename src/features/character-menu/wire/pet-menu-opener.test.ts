// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CharacterMenu } from "../../../io/bridge/settings-bridge";
import { createPetMenuOpener } from "./pet-menu-opener";

let overlay: HTMLElement;
const teardowns: Array<() => void> = [];

beforeEach(() => {
  document.body.innerHTML = "";
  overlay = document.createElement("div");
  document.body.append(overlay);
});
afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  vi.useRealTimers();
});

const STATE = {
  things: "ready",
  talk: false,
  rest: null,
  clickThrough: false,
  listen: false,
  unified: false,
  bodies: [
    { id: "yui", label: "Yui" },
    { id: "natsume", label: "Natsume" },
  ],
  body: "yui",
  voices: [],
  voice: "",
  pace: "normal" as const,
  waiting: 0,
  lettersUnread: 0,
  attitude: null,
  resistibleActions: [] as string[],
};
const ROWS = {
  label: "Remembering menu",
  rows: [{ id: "pause", icon: "pause", label: "Pause" }],
  announcement: "",
};
const KNOBS = {
  hysteresis_margin_px: 12,
  poll_interval_ms: 50,
  debounce_samples: 2,
  alpha_threshold: 0.1,
};

const OPEN = {
  type: "open",
  id: "main#1",
  kind: "main",
  name: "Yui",
  state: STATE,
  frame: { x: 300, y: 517, width: 400, height: 600 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 },
  head: 150,
  nameTop: 90,
  chest: { x: 200, y: 260 },
  hitTest: KNOBS,
};

type TestState = Omit<typeof STATE, "rest"> & {
  rest: unknown;
  hold?: { phase: string; rect?: { x: number; y: number; width: number; height: number } };
};

function wired() {
  let state: TestState = { ...STATE };
  const restListeners = new Set<() => void>();
  const holdListeners = new Set<() => void>();
  const choiceListeners = new Set<() => void>();
  const emitted: unknown[] = [];
  const focusWindow = vi.fn(async () => {});
  const readIds: string[] = [];
  const onResisted = vi.fn<(id: string, action: string) => void>();
  const onClosed = vi.fn();
  const locomotion = {
    hold: vi.fn(),
    abortTravel: vi.fn(async () => {}),
  };
  const actions = {
    talk: vi.fn(),
    things: vi.fn(),
    rest: vi.fn(),
    stepAside: vi.fn(),
    clickThrough: vi.fn(),
    listen: vi.fn(),
    settings: vi.fn(),
    body: vi.fn<(id: string) => void | Promise<void>>(),
    voice: vi.fn(),
    pace: vi.fn<(pace: string) => void>(),
    threads: vi.fn(),
    letters: vi.fn(),
    unified: vi.fn(),
    reset: vi.fn(),
    turnOff: vi.fn(),
    quit: vi.fn(),
    take: vi.fn(),
    putBack: vi.fn(),
    hover: vi.fn(),
  };
  const picked: string[] = [];
  const life: string[] = [];
  let rowsChanged = (): void => {};
  const rows = {
    read: () => ({ ...ROWS, status: picked.length ? "Paused" : "Remembering" }),
    pick: (id: string) => void picked.push(id),
    subscribe: (cb: () => void) => {
      rowsChanged = cb;
      return () => {};
    },
    anchor: () => ({ head: 29, chest: { x: 200, y: 41 } }),
    opened: () => void life.push("opened"),
    closed: () => void life.push("closed"),
  };
  const opener = createPetMenuOpener({
    label: "main",
    kind: "main",
    name: () => "Yui",
    hitTest: () => KNOBS,
    overlay,
    locomotion,
    readPlacement: async () => ({
      frame: OPEN.frame,
      workArea: OPEN.workArea,
      head: OPEN.head,
      nameTop: OPEN.nameTop,
      chest: OPEN.chest,
    }),
    ports: {
      read: (id?: string) => {
        readIds.push(id ?? "");
        return state as never;
      },
      actions,
    },
    subscribeRest: (cb: () => void) => {
      restListeners.add(cb);
      return () => restListeners.delete(cb);
    },
    subscribeAttitude: () => () => {},
    subscribeThings: () => () => {},
    subscribeLetters: () => () => {},
    subscribeChoices: (cb: () => void) => {
      choiceListeners.add(cb);
      return () => choiceListeners.delete(cb);
    },
    subscribeHold: (cb: () => void) => {
      holdListeners.add(cb);
      return () => holdListeners.delete(cb);
    },
    rows,
    emit: (message) => void emitted.push(message),
    focusWindow,
    onResisted,
    onClosed,
  } as Parameters<typeof createPetMenuOpener>[0]);
  teardowns.push(opener.dispose);
  const rightClick = () => void opener.open();
  const onAbort = () =>
    (locomotion.hold.mock.calls[0]?.[2] as { onAbort: () => void | Promise<void> }).onAbort();
  const setState = (next: TestState) => {
    state = next;
  };
  const restChanged = () => {
    for (const cb of restListeners) cb();
  };
  const holdChanged = () => {
    for (const cb of holdListeners) cb();
  };
  /** A body, voice or base-pace store commits `next`. */
  const choose = (next: Partial<TestState>) => {
    state = { ...state, ...next };
    for (const cb of choiceListeners) cb();
  };
  const dispose = () => opener.dispose();
  return {
    locomotion,
    actions,
    emitted,
    picked,
    life,
    rowsChanged: () => rowsChanged(),
    openRows: () => void opener.open("rows"),
    rightClick,
    onAbort,
    setState,
    restChanged,
    holdChanged,
    holdListenerCount: () => holdListeners.size,
    choose,
    choiceListenerCount: () => choiceListeners.size,
    dispose,
    focusWindow,
    readIds,
    onResisted,
    onClosed,
    deliver: (message: unknown) => opener.receive(message as CharacterMenu),
  };
}

const marked = () => overlay.hasAttribute("data-menu-open");

it("asks nothing more while her menu is pending or shown", async () => {
  const { emitted, rightClick, deliver } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));

  rightClick();
  await Promise.resolve();
  deliver({ type: "shown", id: "main#1" });
  rightClick();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(emitted.filter((m) => (m as { type: string }).type === "open")).toEqual([OPEN]);
});

it("sends a fresh state once the menu reports shown", async () => {
  const { emitted, rightClick, deliver, setState } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  const rest = { kind: "rest", choice: "hour", startedAt: 1, endsAt: 3_600_001 };
  setState({ ...STATE, rest });

  deliver({ type: "shown", id: "main#1" });

  expect(emitted.slice(1)).toEqual([{ type: "state", id: "main#1", state: { ...STATE, rest } }]);
});

it("sends the state on each Rest change while the menu shows, and none before or after", async () => {
  const { emitted, rightClick, deliver, restChanged } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  restChanged();
  const pending = emitted.length;
  deliver({ type: "shown", id: "main#1" });
  const shown = emitted.length;

  restChanged();
  const changed = emitted.length;
  deliver({ type: "closed", id: "main#1", refocus: false });
  restChanged();

  expect([pending, changed - shown, emitted.length - changed]).toEqual([1, 1, 0]);
  expect(emitted.at(-1)).toEqual({ type: "state", id: "main#1", state: STATE });
});

it.each([
  [true, 1],
  [false, 0],
])("marks the overlay while the menu shows, and a closed with refocus %s clears it, lets her go and focuses her window %i times", async (refocus, focuses) => {
  const { locomotion, emitted, rightClick, deliver, focusWindow } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));

  deliver({ type: "shown", id: "main#1" });
  const shown = marked();
  deliver({ type: "closed", id: "main#1", refocus });

  await vi.waitFor(() => expect(focusWindow).toHaveBeenCalledTimes(focuses));
  expect([shown, marked()]).toEqual([true, false]);
  expect(locomotion.hold).toHaveBeenLastCalledWith("menu", false);
});

it("ignores a closed report for another open", async () => {
  const { locomotion, emitted, rightClick, deliver } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });

  deliver({ type: "closed", id: "pet-mio#1", refocus: true });

  expect([marked(), locomotion.hold.mock.calls]).toEqual([
    true,
    [["menu", true, { onAbort: expect.any(Function) }]],
  ]);
});

it("runs a picked action and sends the state it left once the port settles", async () => {
  const { actions, emitted, rightClick, deliver, setState } = wired();
  let swapped: () => void = () => {};
  actions.body.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        swapped = () => {
          setState({ ...STATE, body: "natsume" });
          resolve();
        };
      }),
  );
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });

  deliver({ type: "action", id: "main#1", action: "body", value: "natsume" });
  await Promise.resolve();
  const before = emitted.length;
  swapped();

  await vi.waitFor(() => expect(emitted).toHaveLength(before + 1));
  expect(actions.body).toHaveBeenCalledExactlyOnceWith("natsume");
  expect(emitted.at(-1)).toEqual({
    type: "state",
    id: "main#1",
    state: { ...STATE, body: "natsume" },
  });
});

it("sends a body that commits after its pick has settled, a voice changed elsewhere and a picked pace, once each", async () => {
  const { actions, emitted, rightClick, deliver, choose } = wired();
  // The pace store reports the pick while the pick still runs.
  actions.pace.mockImplementation((pace) => choose({ pace: pace as never }));
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });
  deliver({ type: "action", id: "main#1", action: "body", value: "natsume" });
  await vi.waitFor(() => expect(emitted).toHaveLength(3));

  choose({ body: "natsume" });
  choose({ voice: "v2" });
  deliver({ type: "action", id: "main#1", action: "pace", value: "high" });
  await new Promise((resolve) => setTimeout(resolve, 0));

  const sent = emitted.slice(3) as { type: string; state: typeof STATE }[];
  expect(sent.map((m) => [m.type, m.state.body, m.state.voice, m.state.pace])).toEqual([
    ["state", "natsume", "", "normal"],
    ["state", "natsume", "v2", "normal"],
    ["state", "natsume", "v2", "high"],
  ]);
});

it("sends a body, voice or pace change only while the menu shows, and lets the stores go on dispose", async () => {
  const { emitted, rightClick, deliver, choose, choiceListenerCount, dispose } = wired();
  choose({ voice: "v1" });
  const closed = emitted.length;
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  choose({ voice: "v2" });
  const pending = emitted.length;
  deliver({ type: "shown", id: "main#1" });
  const listening = choiceListenerCount();
  deliver({ type: "closed", id: "main#1", refocus: false });
  const ended = emitted.length;
  choose({ voice: "v3" });
  dispose();

  expect([closed, pending, emitted.length - ended, listening, choiceListenerCount()]).toEqual([
    0, 1, 0, 1, 0,
  ]);
});

it("closes the menu for an agent move, which goes on once the menu reports closed", async () => {
  const { locomotion, emitted, rightClick, deliver, onAbort } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });
  let settled = false;

  const aborting = Promise.resolve(onAbort()).then(() => {
    settled = true;
  });
  await Promise.resolve();
  const before = settled;
  deliver({ type: "closed", id: "main#1", refocus: false });
  await aborting;

  expect([before, emitted.at(-1)]).toEqual([false, { type: "close", id: "main#1" }]);
  expect(locomotion.hold).toHaveBeenLastCalledWith("menu", false);
});

it("sends no open when an agent move takes her during the geometry reads, and the next open goes out", async () => {
  const { locomotion, emitted, rightClick, onAbort } = wired();
  let travelEnded: () => void = () => {};
  locomotion.abortTravel.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        travelEnded = resolve;
      }),
  );
  rightClick();
  await vi.waitFor(() => expect(locomotion.hold).toHaveBeenCalledTimes(1));

  await onAbort();
  travelEnded();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const released = locomotion.hold.mock.calls.at(-1);
  rightClick();

  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  expect([released, emitted]).toEqual([["menu", false], [{ ...OPEN, id: "main#2" }]]);
});

it("lets her go when the menu window does not answer in 2 s, and closes a late shown", async () => {
  vi.useFakeTimers();
  const { locomotion, emitted, rightClick, deliver } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));

  await vi.advanceTimersByTimeAsync(2000);
  const released = locomotion.hold.mock.calls.at(-1);
  deliver({ type: "shown", id: "main#1" });

  expect([released, marked(), emitted]).toEqual([
    ["menu", false],
    false,
    [OPEN, { type: "close", id: "main#1" }],
  ]);
});

it("passes the open's session id to the ports on open and on each state refresh", async () => {
  const { emitted, rightClick, deliver, readIds } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });

  expect(readIds).toEqual(["main#1", "main#1"]);
});

it("marks a resisted pick on the pet and sends the state the gate leaves", async () => {
  const { emitted, rightClick, deliver, setState, onResisted } = wired();
  setState({ ...STATE, resistibleActions: ["rest"] });
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });
  onResisted.mockImplementation(() => setState({ ...STATE }));

  deliver({ type: "resisted", id: "main#1", action: "rest" });

  expect(onResisted).toHaveBeenCalledExactlyOnceWith("main#1", "rest");
  expect(emitted.at(-1)).toEqual({ type: "state", id: "main#1", state: { ...STATE } });
});

it("runs a take action and sends the state back, then redraws a shown menu on each hold change", async () => {
  const { actions, emitted, rightClick, deliver, setState, holdChanged } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });
  const carry = { phase: "carry", rect: { x: 10, y: 20, width: 30, height: 40 } };
  setState({ ...STATE, hold: carry });

  deliver({ type: "action", id: "main#1", action: "take", value: "left" });

  await vi.waitFor(() => expect(actions.take).toHaveBeenCalledExactlyOnceWith("left"));
  expect(emitted.at(-1)).toEqual({
    type: "state",
    id: "main#1",
    state: { ...STATE, hold: carry },
  });
  const before = emitted.length;
  const held = { phase: "held", rect: { x: 11, y: 21, width: 31, height: 41 } };
  setState({ ...STATE, hold: held });
  holdChanged();
  expect(emitted.slice(before)).toEqual([
    { type: "state", id: "main#1", state: { ...STATE, hold: held } },
  ]);
});

it("sends the state on each hold change while the menu shows, and unsubscribes on dispose", async () => {
  const { emitted, rightClick, deliver, holdChanged, holdListenerCount, dispose } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  holdChanged();
  const pending = emitted.length;
  deliver({ type: "shown", id: "main#1" });
  const shown = emitted.length;

  holdChanged();
  const changed = emitted.length;
  deliver({ type: "closed", id: "main#1", refocus: false });
  holdChanged();
  dispose();

  expect([pending, changed - shown, emitted.length - changed, holdListenerCount()]).toEqual([
    1, 1, 0, 0,
  ]);
});

it("calls the close hook when the menu reports closed", async () => {
  const { emitted, rightClick, deliver, onClosed } = wired();
  rightClick();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });

  deliver({ type: "closed", id: "main#1", refocus: false });

  expect(onClosed).toHaveBeenCalledOnce();
});

it("opens the menu of rows from its own anchor, and tells it when it opens and closes", async () => {
  const { emitted, openRows, deliver, life } = wired();
  openRows();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));

  expect(emitted[0]).toEqual({
    ...OPEN,
    state: { ...ROWS, status: "Remembering" },
    head: 29,
    chest: { x: 200, y: 41 },
  });
  deliver({ type: "shown", id: "main#1" });
  deliver({ type: "closed", id: "main#1", refocus: true });
  expect(life).toEqual(["opened", "closed"]);
});

it("runs a row's pick, also one sent after the menu closed, and sends the rows on each change", async () => {
  const { emitted, openRows, deliver, picked, rowsChanged } = wired();
  openRows();
  await vi.waitFor(() => expect(emitted).toHaveLength(1));
  deliver({ type: "shown", id: "main#1" });

  deliver({ type: "action", id: "main#1", action: "row", value: "pause" });
  await vi.waitFor(() =>
    expect(emitted.at(-1)).toEqual({
      type: "state",
      id: "main#1",
      state: { ...ROWS, status: "Paused" },
    }),
  );
  const before = emitted.length;
  rowsChanged();
  deliver({ type: "closed", id: "main#1", refocus: true });
  deliver({ type: "action", id: "main#1", action: "row", value: "settings" });

  expect([picked, emitted.length - before]).toEqual([["pause", "settings"], 1]);
});
