import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotepadReaction } from "./notepad";

const warn = vi.hoisted(() => vi.fn<(msg: string, ...args: unknown[]) => void>());
vi.mock("../../../logger", () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }),
}));

type Deferred = { resolve: () => void; reject: (error: Error) => void };

function setup(opts: { standing?: boolean; bodyFree?: boolean; held?: boolean } = {}) {
  const notepad: boolean[] = [];
  const state = {
    taped: true,
    standing: opts.standing ?? true,
    bodyFree: opts.bodyFree ?? true,
    held: opts.held ?? false,
  };
  let listener: ((line: { look: "cloud" | "paper" } | null) => void) | null = null;
  const preloadCalls: string[] = [];
  const deferred: Deferred[] = [];
  const preloadMotion = vi.fn((id: string) => {
    preloadCalls.push(id);
    return new Promise<void>((resolve, reject) => {
      deferred.push({ resolve, reject });
    });
  });
  const reaction = createNotepadReaction({
    availability: {
      isStanding: () => state.standing,
      isInTurnBodyFree: () => state.bodyFree,
    },
    renderer: {
      preloadMotion,
      setNotepad: (on) => notepad.push(on),
      isNotepadHeld: () => state.held,
      isMouthTaped: () => state.taped,
    },
    onLineChange: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  });
  const line = (look: "cloud" | "paper" | null): void => {
    listener?.(look === null ? null : { look });
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const resolveFirst = async (count = 3): Promise<void> => {
    for (const d of deferred.splice(0, count)) d.resolve();
    await flush();
  };
  const rejectFirst = async (error: Error, count = 3): Promise<void> => {
    for (const d of deferred.splice(0, count)) d.reject(error);
    await flush();
  };
  return {
    notepad,
    reaction,
    state,
    line,
    preloadCalls,
    preloadMotion,
    resolveFirst,
    rejectFirst,
  };
}

describe("createNotepadReaction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    warn.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("bubbleLook is paper while the Mouth tape is on her mouth and cloud otherwise", () => {
    const { reaction, state } = setup();

    expect(reaction.bubbleLook()).toBe("paper");
    state.taped = false;
    expect(reaction.bubbleLook()).toBe("cloud");
    reaction.dispose();
  });

  it("holding reports notepad while the renderer holds it and null otherwise", () => {
    const { reaction, state } = setup();

    expect(reaction.holding()).toBeNull();
    state.held = true;
    expect(reaction.holding()).toBe("notepad");
    state.held = false;
    expect(reaction.holding()).toBeNull();
    reaction.dispose();
  });

  it("preloads exactly note_raise, note_hold and note_lower before asking", async () => {
    const { notepad, reaction, line, preloadCalls, resolveFirst } = setup();

    line("paper");
    expect(preloadCalls).toEqual(["note_raise", "note_hold", "note_lower"]);
    await resolveFirst();
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("holds the Notepad for a paper line she can perform and keeps asking every 250 ms", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    await resolveFirst();
    expect(notepad).toEqual([true]);

    await vi.advanceTimersByTimeAsync(250);
    await resolveFirst();
    expect(notepad).toEqual([true, true]);
    reaction.dispose();
  });

  it("asks for the clips again on each read and waits for a pending preload before asking", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    await resolveFirst();
    expect(notepad).toEqual([true]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true]);
    await resolveFirst();
    expect(notepad).toEqual([true, true]);
    reaction.dispose();
  });

  it.each<[string, "cloud" | null]>([
    ["ends", null],
    ["changes to the cloud look", "cloud"],
  ])("puts the Notepad away when the paper line %s and stops reading", async (_label, next) => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    await resolveFirst();
    line(next);
    expect(notepad).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
    reaction.dispose();
  });

  it.each<[string, { standing?: boolean; bodyFree?: boolean }]>([
    ["standing is false", { standing: false }],
    ["her body is not free", { bodyFree: false }],
  ])("asks nothing while she cannot perform with %s, and asks once she can", async (_label, opts) => {
    const { notepad, reaction, state, line, resolveFirst } = setup(opts);

    line("paper");
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);

    state.standing = true;
    state.bodyFree = true;
    await vi.advanceTimersByTimeAsync(250);
    await resolveFirst();
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("asks nothing for a cloud line", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("cloud");
    await resolveFirst();
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    reaction.dispose();
  });

  it("asks nothing until the preload resolves, even past 250 ms", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);

    await resolveFirst();
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("asks nothing when the paper line ends before the preload resolves", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    line(null);
    await resolveFirst();
    expect(notepad).toEqual([]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    reaction.dispose();
  });

  it("asks nothing when the tape leaves while the clips load", async () => {
    const h = setup();
    h.line("paper");

    h.state.taped = false;
    await h.resolveFirst();

    expect(h.notepad).toEqual([]);
    h.reaction.dispose();
  });

  it("ignores a stale preload rejection after the line ends and the next paper line starts", async () => {
    const { notepad, reaction, line, rejectFirst, resolveFirst } = setup();

    line("paper");
    line(null);
    line("paper");
    await rejectFirst(new Error("offline"));
    expect(warn).not.toHaveBeenCalled();
    await resolveFirst();
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("asks nothing and warns once when the preload rejects", async () => {
    const { notepad, reaction, line, rejectFirst, preloadCalls } = setup();

    line("paper");
    await rejectFirst(new Error("offline"));
    expect(notepad).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("preload_failed", { error: "Error: offline" });
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    expect(preloadCalls).toEqual(["note_raise", "note_hold", "note_lower"]);
    reaction.dispose();
  });

  it("puts the Notepad away when the tape leaves and takes it up again while the line stays", async () => {
    const { notepad, reaction, state, line, resolveFirst } = setup();

    line("paper");
    await resolveFirst();
    expect(notepad).toEqual([true]);

    state.taped = false;
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);

    state.taped = true;
    await vi.advanceTimersByTimeAsync(250);
    await resolveFirst();
    expect(notepad).toEqual([true, false, true]);
    reaction.dispose();
  });

  it("drops the Notepad on dispose and clears its timer", async () => {
    const { notepad, reaction, line, resolveFirst } = setup();

    line("paper");
    await resolveFirst();
    reaction.dispose();
    expect(notepad).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
  });
});
