/** snapshot-feed.test.ts — createSnapshotFeed through its public factory with mocked Tauri invoke/listen. */

import { afterEach, expect, it, vi } from "vitest";
import { createSnapshotFeed } from "./snapshot-feed";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tauri-env")>()),
  isTauri: () => true,
}));

interface RawEvent {
  revision: number;
  ids: string[];
}

interface MappedState {
  revision: number;
  on: boolean;
}

afterEach(() => {
  vi.clearAllMocks();
});

it("seeds from the initial command, maps newer events, drops older revisions, and stops on dispose", async () => {
  const events = { emit: (_payload: RawEvent) => {} };
  const unlisten = vi.fn(() => {
    events.emit = () => {};
  });
  mocks.listen.mockImplementation(
    async (_event: string, handler: (e: { payload: RawEvent }) => void) => {
      events.emit = (payload) => handler({ payload });
      return unlisten;
    },
  );
  mocks.invoke.mockResolvedValue({ revision: 4, on: false } satisfies MappedState);

  const feed = createSnapshotFeed<MappedState, RawEvent>(
    "local-access-snapshot",
    "local_access_all_commands",
    (payload) => ({ revision: payload.revision, on: payload.ids.includes("yui") }),
  );
  const seen: MappedState[] = [];
  feed.subscribe((snapshot) => seen.push(snapshot));

  await vi.waitFor(() => expect(feed.snapshot()).toEqual({ revision: 4, on: false }));

  // Older revision is dropped.
  events.emit({ revision: 3, ids: ["yui"] });
  expect(feed.snapshot()).toEqual({ revision: 4, on: false });

  // Newer revision is mapped and published.
  events.emit({ revision: 5, ids: ["yui"] });
  expect(feed.snapshot()).toEqual({ revision: 5, on: true });

  // Dispose stops listening and ignores later events.
  feed.dispose();
  expect(unlisten).toHaveBeenCalledTimes(1);
  events.emit({ revision: 6, ids: [] });
  expect(feed.snapshot()).toEqual({ revision: 5, on: true });
  expect(seen).toEqual([
    { revision: 4, on: false },
    { revision: 5, on: true },
  ]);
});
