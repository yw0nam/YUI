/**
 * summon-hotkey.test.ts — global input-summon hotkey register/unregister module.
 *
 * Locks:
 *  - apply(accel): calls register with the configured accelerator.
 *  - fire (state "Pressed"): focusWindow → summonInput order.
 *  - "Released" is ignored.
 *  - re-applying the same accelerator is a no-op (prevents double registration).
 *  - accelerator change: unregister the previous one, then register the new one.
 *  - empty string: unregister the existing binding + no new registration (disabled).
 *  - every registration a previous page left in this process is released once, before the first apply.
 *  - register rejection (invalid accelerator/OS-occupied): stays disabled without throwing (fail-soft).
 *  - transient register rejection (fast restart, the previous process still holds the key): retried until it takes.
 *  - summonInput is still called even if focusWindow fails.
 *  - dispose(): unregisters.
 */

import { describe, expect, it, vi } from "vitest";
import {
  createShortcutRegistry,
  type ShortcutHandler,
  type ShortcutRegistryDeps,
} from "./shortcut-registry";
import { createSummonHotkey, type SummonHotkeyDeps } from "./summon-hotkey";

/** Fake shortcut deps capturing registered handlers so tests can fire the shortcut. */
function fakeDeps() {
  const handlers = new Map<string, ShortcutHandler>();
  const calls: string[] = [];
  const register = vi.fn(async (accelerator: string, handler: ShortcutHandler) => {
    if (handlers.has(accelerator)) throw new Error(`RegisterEventHotKey failed for ${accelerator}`);
    handlers.set(accelerator, handler);
  });
  const unregister = vi.fn(async (accelerator: string) => {
    handlers.delete(accelerator);
  });
  const unregisterAll = vi.fn(async () => {
    handlers.clear();
  });
  const focusWindow = vi.fn(async () => {
    calls.push("focus");
  });
  const summonInput = vi.fn(() => {
    calls.push("summon");
  });
  return {
    register,
    unregister,
    unregisterAll,
    focusWindow,
    summonInput,
    calls,
    trigger(accelerator: string, state = "Pressed") {
      handlers.get(accelerator)?.({ state });
    },
  };
}

type FakeDeps = ReturnType<typeof fakeDeps>;

function createHotkey(
  f: FakeDeps,
  extra: Partial<SummonHotkeyDeps> = {},
): ReturnType<typeof createSummonHotkey> {
  const shortcut: ShortcutRegistryDeps = {
    register: f.register,
    unregister: f.unregister,
    unregisterAll: f.unregisterAll,
  };
  return createSummonHotkey({
    registry: createShortcutRegistry(shortcut),
    focusWindow: f.focusWindow,
    summonInput: f.summonInput,
    ...extra,
  });
}

/** Waits for the trigger handler's async chain (focus → summon) to drain. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("createSummonHotkey — apply", () => {
  it("apply(accel) calls register with the configured accelerator", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    expect(f.register).toHaveBeenCalledTimes(1);
    expect(f.register.mock.calls[0][0]).toBe("CmdOrCtrl+Shift+Y");
    expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
  });

  it("re-applying the same accelerator is a no-op (prevents double registration)", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    expect(f.register).toHaveBeenCalledTimes(1);
    expect(f.unregister).not.toHaveBeenCalled();
  });

  it("on an accelerator change, unregisters the previous one then registers the new one", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    await hotkey.apply("Alt+Space");
    expect(f.unregister).toHaveBeenCalledWith("CmdOrCtrl+Shift+Y");
    expect(f.register).toHaveBeenLastCalledWith("Alt+Space", expect.any(Function));
    expect(hotkey.current()).toBe("Alt+Space");
  });

  it("an empty string unregisters the existing registration and makes no new one (inactive)", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    await hotkey.apply("");
    expect(f.unregister).toHaveBeenCalledWith("CmdOrCtrl+Shift+Y");
    expect(f.register).toHaveBeenCalledTimes(1);
    expect(hotkey.current()).toBeNull();
  });

  it("an empty string makes no calls when nothing is registered", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("");
    expect(f.register).not.toHaveBeenCalled();
    expect(f.unregister).not.toHaveBeenCalled();
    expect(hotkey.current()).toBeNull();
  });
});

describe("createSummonHotkey — stale registration", () => {
  /** Drives a hotkey promise past the register backoff without waiting in real time. */
  async function settle<T>(promise: Promise<T>): Promise<T> {
    await vi.advanceTimersByTimeAsync(60_000);
    return promise;
  }

  it("registers with the new handler even when the previous page left the same accelerator", async () => {
    const f = fakeDeps();
    const stale = vi.fn();
    await f.register("CmdOrCtrl+Shift+Y", stale);
    f.register.mockClear();
    const onRegisterFailed = vi.fn();
    const hotkey = createHotkey(f, { onRegisterFailed });
    vi.useFakeTimers();
    try {
      await settle(hotkey.apply("CmdOrCtrl+Shift+Y"));
    } finally {
      vi.useRealTimers();
    }
    expect(onRegisterFailed).not.toHaveBeenCalled();
    expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+Y");
    await flush();
    expect(f.focusWindow).toHaveBeenCalled();
    expect(stale).not.toHaveBeenCalled();
  });

  it("unregisters the previous page's leftover registration too when it left a different accelerator", async () => {
    const f = fakeDeps();
    const stale = vi.fn();
    await f.register("Alt+Space", stale);
    const hotkey = createHotkey(f);
    vi.useFakeTimers();
    try {
      await settle(hotkey.apply("CmdOrCtrl+Shift+Y"));
    } finally {
      vi.useRealTimers();
    }
    f.trigger("Alt+Space");
    await flush();
    expect(stale).not.toHaveBeenCalled();
    expect(f.focusWindow).not.toHaveBeenCalled();
    expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
  });

  it("attempts register even when unregisterAll rejects", async () => {
    const f = fakeDeps();
    f.unregisterAll.mockRejectedValueOnce(new Error("not allowed"));
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    expect(f.register).toHaveBeenCalledWith("CmdOrCtrl+Shift+Y", expect.any(Function));
    expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
  });
});

describe("createSummonHotkey — trigger", () => {
  it("on Pressed, calls focusWindow then summonInput in that order", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+Y");
    await flush();
    expect(f.focusWindow).toHaveBeenCalledTimes(1);
    expect(f.summonInput).toHaveBeenCalledTimes(1);
    expect(f.calls).toEqual(["focus", "summon"]);
  });

  it("ignores Released", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+Y", "Released");
    await flush();
    expect(f.focusWindow).not.toHaveBeenCalled();
    expect(f.summonInput).not.toHaveBeenCalled();
  });

  it("still calls summonInput when focusWindow fails", async () => {
    const f = fakeDeps();
    f.focusWindow.mockRejectedValueOnce(new Error("focus denied"));
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+Y");
    await flush();
    expect(f.summonInput).toHaveBeenCalledTimes(1);
  });

  it("lets key-repeat presses arriving mid-cycle pass without summoning twice", async () => {
    const f = fakeDeps();
    // Hold focusWindow open to keep the first cycle in-flight.
    let releaseFocus!: () => void;
    f.focusWindow.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        releaseFocus = resolve;
      }),
    );
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    // First fire is in-flight; the second arrives in the same frame (focus not yet resolved) → must be dropped.
    f.trigger("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+Y");
    releaseFocus();
    await flush();
    expect(f.focusWindow).toHaveBeenCalledTimes(1);
    expect(f.summonInput).toHaveBeenCalledTimes(1);
  });
});

describe("createSummonHotkey — fail-soft", () => {
  /** Drives a hotkey promise past the register backoff without waiting in real time. */
  async function settle<T>(promise: Promise<T>): Promise<T> {
    await vi.advanceTimersByTimeAsync(60_000);
    return promise;
  }

  it("registers via retry even while the OS still holds the key for the previous process", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeDeps();
      const failing = f.register.getMockImplementation();
      f.register
        .mockRejectedValueOnce(new Error("RegisterEventHotKey failed for KeyY"))
        .mockRejectedValueOnce(new Error("RegisterEventHotKey failed for KeyY"))
        .mockImplementation(failing!);
      const hotkey = createHotkey(f);
      await settle(hotkey.apply("CmdOrCtrl+Shift+Y"));
      expect(f.register).toHaveBeenCalledTimes(3);
      expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a rejected register (invalid accelerator) keeps it inactive without throwing", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeDeps();
      f.register.mockRejectedValue(new Error("invalid accelerator"));
      const hotkey = createHotkey(f);
      await expect(settle(hotkey.apply("NotAKey+++"))).resolves.toBeUndefined();
      expect(hotkey.current()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("recovers on the next apply (valid accelerator) after a rejected register", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeDeps();
      const working = f.register.getMockImplementation();
      f.register.mockRejectedValue(new Error("invalid accelerator"));
      const hotkey = createHotkey(f);
      await settle(hotkey.apply("NotAKey+++"));
      f.register.mockImplementation(working!);
      await settle(hotkey.apply("CmdOrCtrl+Shift+Y"));
      expect(hotkey.current()).toBe("CmdOrCtrl+Shift+Y");
    } finally {
      vi.useRealTimers();
    }
  });

  it("apply keeps going even when unregister rejects (attempts the new registration)", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    f.unregister.mockRejectedValueOnce(new Error("gone"));
    await hotkey.apply("Alt+Space");
    expect(hotkey.current()).toBe("Alt+Space");
  });
});

describe("createSummonHotkey — dispose", () => {
  it("dispose() releases the current registration", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    await hotkey.dispose();
    expect(f.unregister).toHaveBeenCalledWith("CmdOrCtrl+Shift+Y");
    expect(hotkey.current()).toBeNull();
  });

  it("dispose() without a registration completes without any calls", async () => {
    const f = fakeDeps();
    const hotkey = createHotkey(f);
    await hotkey.dispose();
    expect(f.unregister).not.toHaveBeenCalled();
  });
});

describe("createSummonHotkey — shared registry", () => {
  it("binds two summon hotkeys on one registry without the second wiping the first", async () => {
    const f = fakeDeps();
    const registry = createShortcutRegistry({
      register: f.register,
      unregister: f.unregister,
      unregisterAll: f.unregisterAll,
    });
    const firstFocus = vi.fn(async () => {});
    const firstSummon = vi.fn();
    const secondFocus = vi.fn(async () => {});
    const secondSummon = vi.fn();
    const first = createSummonHotkey({
      registry,
      focusWindow: firstFocus,
      summonInput: firstSummon,
    });
    const second = createSummonHotkey({
      registry,
      focusWindow: secondFocus,
      summonInput: secondSummon,
    });

    await first.apply("CmdOrCtrl+Shift+Y");
    await second.apply("CmdOrCtrl+Shift+P");

    expect(f.unregisterAll).toHaveBeenCalledTimes(1);
    expect(first.current()).toBe("CmdOrCtrl+Shift+Y");
    expect(second.current()).toBe("CmdOrCtrl+Shift+P");
    f.trigger("CmdOrCtrl+Shift+Y");
    f.trigger("CmdOrCtrl+Shift+P");
    await flush();
    expect(firstFocus).toHaveBeenCalledOnce();
    expect(firstSummon).toHaveBeenCalledOnce();
    expect(secondFocus).toHaveBeenCalledOnce();
    expect(secondSummon).toHaveBeenCalledOnce();
  });
});

describe("createSummonHotkey — onRegisterFailed", () => {
  /** Drives a hotkey promise past the register backoff without waiting in real time. */
  async function settle<T>(promise: Promise<T>): Promise<T> {
    await vi.advanceTimersByTimeAsync(60_000);
    return promise;
  }

  it("calls onRegisterFailed(accelerator) when registration exhausts every retry", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeDeps();
      const onRegisterFailed = vi.fn();
      f.register.mockRejectedValue(new Error("held by another app"));
      const hotkey = createHotkey(f, { onRegisterFailed });
      await settle(hotkey.apply("CmdOrCtrl+Shift+Y"));
      expect(onRegisterFailed).toHaveBeenCalledWith("CmdOrCtrl+Shift+Y");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not call it when registration succeeds", async () => {
    const f = fakeDeps();
    const onRegisterFailed = vi.fn();
    const hotkey = createHotkey(f, { onRegisterFailed });
    await hotkey.apply("CmdOrCtrl+Shift+Y");
    expect(onRegisterFailed).not.toHaveBeenCalled();
  });
});
