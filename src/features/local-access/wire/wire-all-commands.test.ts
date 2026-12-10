/** wire-all-commands.test.ts — createAllCommandsWire through its public factory with mocked Tauri invoke/listen. */

import { afterEach, expect, it, vi } from "vitest";
import type { AllCommandsState, LocalAccessSnapshot } from "../../../contract";
import { createPetLocalAccessClient } from "../io/local-access-client";
import { createAllCommandsWire } from "./wire-all-commands";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));
vi.mock("../../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../tauri-env")>()),
  isTauri: () => true,
}));

const SNAPSHOT = (
  revision: number,
  allCommands: LocalAccessSnapshot["all_commands"],
): LocalAccessSnapshot => ({
  revision,
  folders: [],
  commands: [],
  all_commands: allCommands,
});

afterEach(() => {
  vi.clearAllMocks();
});

it("seeds on from local_access_all_commands, follows local-access-snapshot for its preset, drops older revisions, and stops on dispose", async () => {
  const events = { emit: (_payload: LocalAccessSnapshot) => {} };
  const unlisten = vi.fn(() => {
    events.emit = () => {};
  });
  mocks.listen.mockImplementation(
    async (_event: string, handler: (e: { payload: LocalAccessSnapshot }) => void) => {
      events.emit = (payload) => handler({ payload });
      return unlisten;
    },
  );
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "local_access_all_commands") {
      return { revision: 2, on: true } satisfies AllCommandsState;
    }
    return undefined;
  });

  const wire = createAllCommandsWire("yui");
  const seen: boolean[] = [];
  wire.subscribe(() => seen.push(wire.on()));

  wire.start(createPetLocalAccessClient());
  await vi.waitFor(() => expect(wire.on()).toBe(true));

  // Older revision is dropped.
  events.emit(SNAPSHOT(1, []));
  expect(wire.on()).toBe(true);

  // Snapshot without this preset's row turns it off.
  events.emit(SNAPSHOT(3, [{ id: "aa-mina", preset_id: "mina" }]));
  expect(wire.on()).toBe(false);

  // Snapshot with this preset's row turns it on.
  events.emit(SNAPSHOT(4, [{ id: "aa-yui", preset_id: "yui" }]));
  expect(wire.on()).toBe(true);

  await wire.turnOff();
  expect(mocks.invoke).toHaveBeenCalledWith("local_access_all_commands_off", undefined);

  // Dispose stops updates.
  wire.dispose();
  expect(unlisten).toHaveBeenCalledTimes(1);
  events.emit(SNAPSHOT(5, []));
  expect(wire.on()).toBe(true);
  expect(seen).toEqual([true, false, true]);
});
