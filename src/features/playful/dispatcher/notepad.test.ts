import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotepadReaction } from "./notepad";

const warn = vi.hoisted(() => vi.fn<(msg: string, ...args: unknown[]) => void>());
vi.mock("../../../logger", () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }),
}));

function setup(opts: { canPerform?: boolean } = {}) {
  const notepad: boolean[] = [];
  const state = { taped: true, canPerform: opts.canPerform ?? true };
  let listener: ((line: { look: "cloud" | "paper" } | null) => void) | null = null;
  let resolvePreload: () => void = () => {};
  let rejectPreload: (error: Error) => void = () => {};
  const preload = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        resolvePreload = resolve;
        rejectPreload = reject;
      }),
  );
  const reaction = createNotepadReaction({
    taped: () => state.taped,
    onLineChange: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
    canPerform: () => state.canPerform,
    preload,
    setNotepad: (on) => notepad.push(on),
  });
  const line = (look: "cloud" | "paper" | null): void => {
    listener?.(look === null ? null : { look });
  };
  const resolve = async (): Promise<void> => {
    resolvePreload();
    await Promise.resolve();
  };
  const reject = async (error: Error): Promise<void> => {
    rejectPreload(error);
    await Promise.resolve();
  };
  return { notepad, reaction, state, line, resolve, reject };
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

  it("holds the Notepad for a paper line she can perform and keeps asking every 250 ms", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    await resolve();
    expect(notepad).toEqual([true]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, true]);
    reaction.dispose();
  });

  it("drops the Notepad when the paper line ends and stops reading", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    await resolve();
    line(null);
    expect(notepad).toEqual([true, false]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
    reaction.dispose();
  });

  it("drops the Notepad when the line changes to the cloud look and asks no more", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    await resolve();
    line("cloud");
    expect(notepad).toEqual([true, false]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
    reaction.dispose();
  });

  it("asks once she can perform while a paper line stays on the bubble", async () => {
    const { notepad, reaction, state, line, resolve } = setup({ canPerform: false });

    line("paper");
    await resolve();
    expect(notepad).toEqual([]);

    state.canPerform = true;
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("asks nothing for a cloud line", async () => {
    const { notepad, reaction, line } = setup();

    line("cloud");
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    reaction.dispose();
  });

  it("asks nothing until the preload resolves, even past 250 ms", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);

    await resolve();
    expect(notepad).toEqual([true]);
    reaction.dispose();
  });

  it("asks nothing when the paper line ends before the preload resolves", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    line(null);
    await resolve();
    expect(notepad).toEqual([]);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    reaction.dispose();
  });

  it("asks nothing and warns once when the preload rejects", async () => {
    const { notepad, reaction, line, reject } = setup();

    line("paper");
    await reject(new Error("offline"));
    expect(notepad).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([]);
    reaction.dispose();
  });

  it("drops the Notepad on dispose and reads no more", async () => {
    const { notepad, reaction, line, resolve } = setup();

    line("paper");
    await resolve();
    reaction.dispose();
    expect(notepad).toEqual([true, false]);

    line("paper");
    await vi.advanceTimersByTimeAsync(250);
    expect(notepad).toEqual([true, false]);
  });
});
