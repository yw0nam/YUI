// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDisposers } from "../../../../app/disposers";
import { wireThreadsWindow } from "./wire-threads-window";

const mocks = vi.hoisted(() => ({
  emitted: [] as string[],
  listen: vi.fn(async () => () => {}),
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: async (name: string) => {
    mocks.emitted.push(name);
  },
  listen: mocks.listen,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => {
    throw new Error("no snapshot yet");
  }),
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ listen: mocks.listen }),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setTheme: vi.fn(async () => {}),
    hide: vi.fn(async () => {}),
    show: vi.fn(async () => {}),
    setFocus: vi.fn(async () => {}),
    onMoved: vi.fn(async () => () => {}),
  }),
  availableMonitors: vi.fn(async () => []),
  primaryMonitor: vi.fn(async () => null),
}));
vi.mock("@tauri-apps/api/dpi", () => ({ LogicalSize: class {}, LogicalPosition: class {} }));
vi.mock("../../../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../tauri-env")>()),
  isTauri: () => true,
}));
vi.mock(
  "../../../../logger",
  () =>
    ({
      createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    }) satisfies Partial<typeof import("../../../../logger")>,
);

let lifecycle = createDisposers();

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  lifecycle.dispose();
  lifecycle = createDisposers();
  mocks.emitted.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

it.each([
  ["reload", ["threads-closed", "threads-ready"]],
  ["navigate", ["threads-ready"]],
])("a %s load emits the Threads events in order", async (type, expected) => {
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    { type },
  ] as unknown as PerformanceEntryList);

  await wireThreadsWindow({ app: document.createElement("div"), lifecycle });

  await vi.waitFor(() =>
    expect(
      mocks.emitted
        .filter((name) => name.startsWith("yui://threads-"))
        .map((name) => name.slice("yui://".length)),
    ).toEqual(expected),
  );
});
