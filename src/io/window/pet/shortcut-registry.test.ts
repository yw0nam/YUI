import { describe, expect, it, vi } from "vitest";
import { createShortcutRegistry, retryOnReject, type ShortcutEvent } from "./shortcut-registry";

function fakeRegistryDeps() {
  const handlers = new Map<string, (event: ShortcutEvent) => void>();
  const calls: string[] = [];
  const deps = {
    register: vi.fn(async (accelerator: string, handler: (event: ShortcutEvent) => void) => {
      if (handlers.has(accelerator)) throw new Error(`already registered ${accelerator}`);
      handlers.set(accelerator, handler);
      calls.push(`register:${accelerator}`);
    }),
    unregister: vi.fn(async (accelerator: string) => {
      handlers.delete(accelerator);
      calls.push(`unregister:${accelerator}`);
    }),
    unregisterAll: vi.fn(async () => {
      handlers.clear();
      calls.push("unregisterAll");
    }),
  };
  return {
    deps,
    calls,
    registered: (accelerator: string) => handlers.has(accelerator),
    trigger(accelerator: string, state: "Pressed" | "Released") {
      handlers.get(accelerator)?.({ state });
    },
  };
}

describe("createShortcutRegistry", () => {
  it("clears leftover registrations once, then shares the process across every binding", async () => {
    const f = fakeRegistryDeps();
    const registry = createShortcutRegistry(f.deps);
    const summon = registry.bind(vi.fn());
    const talk = registry.bind(vi.fn());

    await summon.apply("CmdOrCtrl+Shift+Y");
    await talk.apply("CmdOrCtrl+Shift+P");

    expect(f.deps.unregisterAll).toHaveBeenCalledTimes(1);
    expect(summon.current()).toBe("CmdOrCtrl+Shift+Y");
    expect(talk.current()).toBe("CmdOrCtrl+Shift+P");
    expect(f.registered("CmdOrCtrl+Shift+Y")).toBe(true);
    expect(f.registered("CmdOrCtrl+Shift+P")).toBe(true);
    expect(f.calls).toEqual([
      "unregisterAll",
      "register:CmdOrCtrl+Shift+Y",
      "register:CmdOrCtrl+Shift+P",
    ]);
  });

  it("delivers both Pressed and Released to the binding's handler", async () => {
    const f = fakeRegistryDeps();
    const registry = createShortcutRegistry(f.deps);
    const events: string[] = [];
    const binding = registry.bind((event) => events.push(event.state));

    await binding.apply("CmdOrCtrl+Shift+P");
    f.trigger("CmdOrCtrl+Shift+P", "Pressed");
    f.trigger("CmdOrCtrl+Shift+P", "Released");

    expect(events).toEqual(["Pressed", "Released"]);
  });
});

describe("retryOnReject", () => {
  it("stops attempting once a try succeeds", async () => {
    const op = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    await retryOnReject(op, 5, 0);
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("rejects with the last rejection reason after exhausting every attempt", async () => {
    const op = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("still held"));
    await expect(retryOnReject(op, 3, 0)).rejects.toThrow("still held");
    expect(op).toHaveBeenCalledTimes(3);
  });
});
