import { describe, expect, it, vi } from "vitest";
import { createEffectiveHold } from "./effective-hold";

function source<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(next: T) => void>();
  return {
    get: () => value,
    subscribe(cb: (next: T) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: T) {
      value = next;
      for (const cb of listeners) cb(next);
    },
  };
}

function hold() {
  const rest = source(false);
  const away = source({ manual: false, presentation: false });
  const lock = source(false);
  return { rest, away, lock, effective: createEffectiveHold({ rest, away, lock }) };
}

describe("createEffectiveHold", () => {
  it("turns held on for Step aside, presentation or the screen lock alone", () => {
    const h = hold();

    h.away.set({ manual: true, presentation: false });
    expect(h.effective.held()).toBe(true);

    h.away.set({ manual: false, presentation: true });
    expect(h.effective.held()).toBe(true);

    h.away.set({ manual: false, presentation: false });
    h.lock.set(true);
    expect(h.effective.held()).toBe(true);
  });

  it.each([
    ["none", false, false, false, null],
    ["manual Step aside", true, false, false, "stepped_aside"],
    ["presentation", false, true, false, "presenting"],
    ["screen lock", false, false, true, "screen_locked"],
    ["manual over presentation and lock", true, true, true, "stepped_aside"],
  ] as const)("reports the away kind for %s", (_name, manual, presentation, locked, expected) => {
    const h = hold();
    h.away.set({ manual, presentation });
    h.lock.set(locked);

    expect(h.effective.awayKind?.()).toBe(expected);
  });

  it("Rest alone holds her turns but does not suspend her", () => {
    const h = hold();

    h.rest.set(true);

    expect(h.effective.held()).toBe(true);
    expect(h.effective.suspended()).toBe(false);
  });

  it("counts away for Step aside or presentation only", () => {
    const h = hold();

    h.away.set({ manual: true, presentation: false });
    expect(h.effective.away()).toBe(true);

    h.away.set({ manual: false, presentation: true });
    expect(h.effective.away()).toBe(true);

    h.away.set({ manual: false, presentation: false });
    h.rest.set(true);
    h.lock.set(true);
    expect(h.effective.away()).toBe(false);
  });

  it("clears one input without clearing another: lock off under Step aside stays suspended until Step aside ends", () => {
    const h = hold();
    h.away.set({ manual: true, presentation: false });
    h.lock.set(true);

    h.lock.set(false);
    expect(h.effective.suspended()).toBe(true);

    h.away.set({ manual: false, presentation: false });
    expect(h.effective.suspended()).toBe(false);
  });

  it("keeps held on Rest after Step aside clears", () => {
    const h = hold();
    h.rest.set(true);
    h.away.set({ manual: true, presentation: false });

    h.away.set({ manual: false, presentation: false });

    expect(h.effective.held()).toBe(true);
  });

  it("notifies only when one of the three results changes", () => {
    const h = hold();
    const listener = vi.fn();
    h.effective.subscribe(listener);

    h.lock.set(true);
    expect(listener).toHaveBeenCalledTimes(1);

    h.rest.set(true);
    expect(listener).toHaveBeenCalledTimes(1);

    h.rest.set(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
