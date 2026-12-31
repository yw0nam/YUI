import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectiveHold } from "../dispatcher/effective-hold";
import { createSuspension } from "./suspension";

/** The effective hold's three results over mutable inputs, notifying on each input change. */
function fakeHold(initial: { manual?: boolean; presentation?: boolean; locked?: boolean }) {
  const state = {
    manual: initial.manual === true,
    presentation: initial.presentation === true,
    locked: initial.locked === true,
  };
  const listeners = new Set<() => void>();
  const away = (): boolean => state.manual || state.presentation;
  const suspended = (): boolean => away() || state.locked;
  const hold: EffectiveHold = {
    held: suspended,
    suspended,
    away,
    awayKind: () =>
      state.manual
        ? "stepped_aside"
        : state.presentation
          ? "presenting"
          : state.locked
            ? "screen_locked"
            : null,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    hold,
    set(next: Partial<typeof state>) {
      Object.assign(state, next);
      for (const cb of listeners) cb();
    },
  };
}

function setup(initial: { manual?: boolean; presentation?: boolean; locked?: boolean } = {}) {
  const calls: string[] = [];
  const hold = fakeHold(initial);
  const suspension = createSuspension({
    hold: hold.hold,
    frameLoop: {
      suspend: () => calls.push("suspend"),
      resume: () => calls.push("resume"),
    },
    locomotion: {
      hold: (holder, on) => calls.push(`hold ${holder} ${on}`),
    },
    cutTurn: () => calls.push("cut"),
    stage: {
      leave: () => calls.push("leave"),
      arrive: () => calls.push("arrive"),
    },
  });
  return { calls, hold, suspension };
}

describe("createSuspension", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a Step aside stops the turn, holds locomotion, leaves, then suspends at 140 ms", () => {
    const s = setup();

    s.hold.set({ manual: true });
    expect(s.calls).toEqual(["cut", "hold step-aside true", "leave"]);

    vi.advanceTimersByTime(139);
    expect(s.calls).toEqual(["cut", "hold step-aside true", "leave"]);

    vi.advanceTimersByTime(1);
    expect(s.calls).toEqual(["cut", "hold step-aside true", "leave", "suspend"]);
    s.suspension.dispose();
  });

  it("a pet window born suspended takes the hold and suspends at once, without a fade or a cut", () => {
    const s = setup({ manual: true });

    expect(s.calls).toEqual(["hold step-aside true", "suspend"]);

    s.hold.set({ manual: false });
    expect(s.calls).toEqual(["hold step-aside true", "suspend", "resume", "hold step-aside false"]);
    s.suspension.dispose();
  });

  it("a screen lock suspends at once and does not leave", () => {
    const s = setup();

    s.hold.set({ locked: true });

    expect(s.calls).toEqual(["cut", "hold step-aside true", "suspend"]);
    s.suspension.dispose();
  });

  it("Resume resumes, releases locomotion and arrives", () => {
    const s = setup();
    s.hold.set({ manual: true });
    vi.advanceTimersByTime(140);
    s.calls.length = 0;

    s.hold.set({ manual: false });

    expect(s.calls).toEqual(["resume", "hold step-aside false", "arrive"]);
    s.suspension.dispose();
  });

  it("a lock that outlasts Step aside keeps her suspended and does not arrive until unlock", () => {
    const s = setup();
    s.hold.set({ manual: true });
    vi.advanceTimersByTime(140);

    s.hold.set({ locked: true });
    s.hold.set({ manual: false });
    expect(s.calls).toEqual(["cut", "hold step-aside true", "leave", "suspend"]);

    s.hold.set({ locked: false });
    expect(s.calls).toEqual([
      "cut",
      "hold step-aside true",
      "leave",
      "suspend",
      "resume",
      "hold step-aside false",
      "arrive",
    ]);
    s.suspension.dispose();
  });
});
