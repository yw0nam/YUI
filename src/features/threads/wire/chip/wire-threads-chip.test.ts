// @vitest-environment jsdom
/** wire-threads-chip.test.ts — main's Threads chip seeds from the window's clients, follows them, opens the Threads window, and hides from its tap until the window's closed report. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalSnapshot, ThreadsSnapshot } from "../../../../contract";
import type { ThreadsClient } from "../../../../io/threads/threads-client";

vi.mock("../../ui/chip/threads-chip.css", () => ({}));
const h = vi.hoisted(() => {
  const windows = new Set<string>();
  return {
    windows,
    invoke: vi.fn(async (command: string, args?: { options?: { label?: string } }) => {
      const label = args?.options?.label;
      if (command === "create_app_window" && label) windows.add(label);
    }),
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: async (label: string) =>
      h.windows.has(label) ? { once: async () => () => {}, destroy: async () => {} } : null,
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    innerPosition: async () => ({ x: 0, y: 0 }),
    innerSize: async () => ({ width: 0, height: 0 }),
    scaleFactor: async () => 1,
  }),
}));

import { createThreadsWindowController } from "../../../../io/window/openers/threads-window";
import { createDelegationChipSettings } from "../../../../settings/panels/delegation-chip-settings";
import { setLocale } from "../../../../ui/i18n";
import { wireThreadsChip } from "./wire-threads-chip";

function fakeClient(
  snapshot: ThreadsSnapshot | null,
): ThreadsClient & { fire(snapshot: ThreadsSnapshot): void } {
  let latest = snapshot;
  const listeners = new Set<(snapshot: ThreadsSnapshot) => void>();
  return {
    snapshot: () => latest,
    threads: () => latest?.threads ?? [],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: async () => {},
    dispose: () => {},
    fire(next) {
      latest = next;
      for (const listener of listeners) listener(next);
    },
  };
}

function snapshotOf(waiting: number): ThreadsSnapshot {
  return {
    revision: 1,
    threads: Array.from({ length: waiting }, (_, i) => ({
      id: `t${i}`,
      source: "codex",
      title: `t${i}`,
      state: "input-required",
      entries: [],
      created_at: 0,
      updated_at: 1,
      entry_count: 0,
    })),
  };
}

function bridge() {
  return {
    emitThreadsOpen: vi.fn(),
    onThreadsReady: (cb: () => void) => {
      ready.add(cb);
      return () => ready.delete(cb);
    },
    onThreadsClosed: (cb: () => void) => {
      closed.add(cb);
      return () => closed.delete(cb);
    },
    onThreadsPresented: () => () => {},
  };
}
const closed = new Set<() => void>();
const ready = new Set<() => void>();

function terminalOf(requests: number): { snapshot(): TerminalSnapshot; subscribe(): () => void } {
  const snapshot: TerminalSnapshot = {
    revision: 1,
    terminals: [],
    requests: Array.from({ length: requests }, (_, i) => ({
      id: `r${i}`,
      terminalId: "t1",
      presetId: "yui",
      kind: "read" as const,
      text: null,
      deadline: 60_000,
    })),
  };
  return { snapshot: () => snapshot, subscribe: () => () => {} };
}

beforeEach(() => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  setLocale("en");
  document.body.innerHTML = "";
  closed.clear();
  ready.clear();
  h.windows.clear();
});

const wirings: (() => void)[] = [];
const wire = (deps: Parameters<typeof wireThreadsChip>[0]): void => {
  wirings.push(wireThreadsChip(deps).dispose);
};

afterEach(() => {
  for (const dispose of wirings.splice(0)) dispose();
});

it("draws no chip without a client", () => {
  wire({
    client: null,
    mount: document.body,
    collapsed: createDelegationChipSettings(),
    threadsWindow: createThreadsWindowController({ bridge: bridge() }),
    terminal: null,
    isDndOn: () => false,
  });
  expect(document.querySelector(".yui-threadchip")).toBeNull();
});

it("seeds the chip from a preloaded client without a new snapshot", () => {
  const client = fakeClient(snapshotOf(2));
  wire({
    client,
    mount: document.body,
    collapsed: createDelegationChipSettings(),
    threadsWindow: createThreadsWindowController({ bridge: bridge() }),
    terminal: null,
    isDndOn: () => false,
  });
  const chip = document.querySelector<HTMLButtonElement>(".yui-threadchip")!;
  expect(chip.hidden).toBe(false);
  expect(chip.querySelector(".yui-floating-chip__count")?.textContent).toBe("2");
});

it("does not wiggle on the first snapshot after a null seed", () => {
  const client = fakeClient(null);
  wire({
    client,
    mount: document.body,
    collapsed: createDelegationChipSettings(),
    threadsWindow: createThreadsWindowController({ bridge: bridge() }),
    terminal: null,
    isDndOn: () => false,
  });
  client.fire(snapshotOf(1));
  const chip = document.querySelector<HTMLButtonElement>(".yui-threadchip")!;
  expect(chip.hidden).toBe(false);
  expect(chip.querySelector(".yui-floating-chip__count")?.textContent).toBe("1");
  expect(chip.classList.contains("is-wiggle")).toBe(false);
});

it("hides the chip from its tap until the Threads window reports closed", () => {
  const client = fakeClient(null);
  wire({
    client,
    mount: document.body,
    collapsed: createDelegationChipSettings(),
    threadsWindow: createThreadsWindowController({ bridge: bridge() }),
    terminal: null,
    isDndOn: () => false,
  });
  client.fire(snapshotOf(1));
  const chip = document.querySelector<HTMLButtonElement>(".yui-threadchip")!;
  expect(chip.hidden).toBe(false);

  chip.click();
  expect(chip.hidden).toBe(true);

  for (const cb of closed) cb();
  expect(chip.hidden).toBe(false);
});

it("counts a waiting access request and opens the Terminal tab while one waits", async () => {
  const b = bridge();
  wire({
    client: fakeClient(snapshotOf(1)),
    mount: document.body,
    collapsed: createDelegationChipSettings(),
    threadsWindow: createThreadsWindowController({ bridge: b }),
    terminal: terminalOf(1),
    isDndOn: () => false,
  });
  const chip = document.querySelector<HTMLButtonElement>(".yui-threadchip")!;
  expect(chip.querySelector(".yui-floating-chip__count")?.textContent).toBe("2");

  chip.click();
  await vi.waitFor(() => expect(ready.size).toBe(1));
  for (const cb of ready) cb();

  await vi.waitFor(() =>
    expect(b.emitThreadsOpen).toHaveBeenCalledWith({
      chip: { x: 0, y: 0, width: 0, height: 0 },
      tab: "terminal",
    }),
  );
});
