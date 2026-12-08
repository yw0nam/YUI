// @vitest-environment jsdom
/**
 * wire-pet-file-drop.test.ts — the character window's native drop: the cue, the held pills, and the
 * send gate that activates them. The client, the composer and the cue are boundary fakes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivateDroppedResult, AttachedFile, DroppedItem } from "../../../contract";
import type { FileDropEvent } from "../../../io/window/file-drop/file-drop";
import { setLocale } from "../../../ui/i18n";
import { wirePetFileDrop } from "./wire-pet-file-drop";

const NOTES: DroppedItem = {
  token: "t1",
  name: "notes.md",
  kind: "file",
  display_path: "~/notes.md",
};
const REPORT: DroppedItem = {
  token: "t2",
  name: "Q4-Report",
  kind: "folder",
  display_path: "~/Q4-Report",
};
const SHOT: DroppedItem = {
  token: "t3",
  name: "shot.png",
  kind: "file",
  display_path: "~/shot.png",
};
const ATTACHED: AttachedFile[] = [{ kind: "file", path: "/Users/me/notes.md" }];

type Gate = () => Promise<
  { ok: true; files: AttachedFile[] } | { ok: false; message: string }
> | null;

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("wirePetFileDrop", () => {
  let emit: (event: FileDropEvent) => void;
  let gate: Gate | null;
  let remove: (token: string) => void;
  let stop: () => void;
  let stopUnified: () => void;
  let reset: (presetId: string) => void;
  let shown: (shown: boolean) => void;
  let shownNow: boolean;
  let takeDropped: ReturnType<typeof vi.fn<(presetId: string) => Promise<DroppedItem[]>>>;
  let activateDropped: ReturnType<
    typeof vi.fn<(presetId: string, tokens: string[]) => Promise<ActivateDroppedResult>>
  >;
  let discardDropped: ReturnType<typeof vi.fn<(tokens: string[]) => Promise<void>>>;
  let setFilePills: ReturnType<typeof vi.fn<(items: DroppedItem[]) => void>>;
  let summonInput: ReturnType<typeof vi.fn<() => void>>;
  let showInputError: ReturnType<
    typeof vi.fn<(message: string, action?: { label: string; onClick(): void }) => void>
  >;
  let setUnifiedEnabled: ReturnType<typeof vi.fn<(enabled: boolean) => void>>;
  let show: ReturnType<typeof vi.fn<() => void>>;
  let hide: ReturnType<typeof vi.fn<() => void>>;
  let dispose: () => void;

  beforeEach(() => {
    setLocale("en");
    emit = () => {};
    gate = null;
    remove = () => {};
    stop = () => {};
    stopUnified = () => {};
    reset = () => {};
    shown = () => {};
    shownNow = false;
    takeDropped = vi.fn(async () => []);
    activateDropped = vi.fn(async () => ({ outcome: "attached" as const, files: [] }));
    discardDropped = vi.fn(async () => {});
    setFilePills = vi.fn();
    summonInput = vi.fn();
    showInputError = vi.fn();
    setUnifiedEnabled = vi.fn();
    show = vi.fn();
    hide = vi.fn();
    const handle = wirePetFileDrop({
      subscribeFileDrop: async (handler) => {
        emit = handler;
        return () => {};
      },
      client: { takeDropped, activateDropped, discardDropped },
      surfaces: {
        summonInput,
        setFilePills,
        onFileRemove(cb) {
          remove = cb;
        },
        showInputError,
        setSubmitGate(next) {
          gate = next;
        },
      },
      presetIdForWindow: () => "default",
      cue: { show, hide, dispose: vi.fn() },
      unifiedShown: {
        get: () => shownNow,
        subscribe(cb) {
          shown = cb;
          return () => {};
        },
      },
      setUnifiedEnabled,
      stopSources: [
        (cb) => {
          stop = cb;
          return () => {};
        },
        (cb) => {
          stopUnified = cb;
          return () => {};
        },
      ],
      onSessionReset(cb) {
        reset = cb;
        return () => {};
      },
    });
    dispose = handle.dispose;
  });

  afterEach(() => {
    dispose();
    setLocale("en");
  });

  it("shows the cue over a drag and attaches the dropped files as pills, opening the composer", async () => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);

    emit({ type: "enter", paths: ["/Users/me/notes.md", "/Users/me/Q4-Report"] });
    expect(show).toHaveBeenCalledOnce();

    emit({ type: "drop", paths: ["/Users/me/notes.md", "/Users/me/Q4-Report"] });
    await flush();

    expect(hide).toHaveBeenCalled();
    expect(takeDropped).toHaveBeenCalledWith("default");
    expect(setFilePills).toHaveBeenLastCalledWith([NOTES, REPORT]);
    expect(summonInput).toHaveBeenCalled();
  });

  it("refuses an over-cap batch whole, keeps the pills it had, and says why", async () => {
    const held = Array.from({ length: 7 }, (_, i) => ({
      token: `held-${i}`,
      name: `f${i}.txt`,
      kind: "file" as const,
      display_path: `~/f${i}.txt`,
    }));
    takeDropped.mockResolvedValueOnce(held);
    emit({ type: "drop", paths: [] });
    await flush();

    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: ["/Users/me/notes.md", "/Users/me/Q4-Report"] });
    await flush();

    expect(discardDropped).toHaveBeenCalledWith(["t1", "t2"]);
    expect(setFilePills).toHaveBeenLastCalledWith(held);
    expect(summonInput).toHaveBeenCalled();
    expect(showInputError).toHaveBeenCalledWith("Added none: 2 dropped (limit 8).", {
      label: "Dismiss",
      onClick: expect.any(Function),
    });
  });

  it("refuses a drop while the unified window shows and offers to turn it off", async () => {
    shownNow = true;
    takeDropped.mockResolvedValueOnce([NOTES]);

    emit({ type: "drop", paths: ["/Users/me/notes.md"] });
    await flush();

    expect(discardDropped).toHaveBeenCalledWith(["t1"]);
    const action = showInputError.mock.calls[0]![1] as { label: string; onClick(): void };
    expect(showInputError).toHaveBeenCalledWith(
      "Files can't be attached while Unified chat is on. Turn it off, then drop again.",
      { label: "Turn off Unified chat", onClick: expect.any(Function) },
    );
    action.onClick();
    expect(setUnifiedEnabled).toHaveBeenCalledWith(false);
  });

  it("discards the token a pill's × removes and redraws the rest", async () => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();

    remove("t1");

    expect(discardDropped).toHaveBeenCalledWith(["t1"]);
    expect(setFilePills).toHaveBeenLastCalledWith([REPORT]);
  });

  it.each([
    ["Stop", () => stop(), true],
    ["the unified window's stop", () => stopUnified(), true],
    ["Start fresh", () => reset("default"), false],
    ["the unified window showing", () => shown(true), true],
  ] as const)("%s clears every pill", async (_, trigger, discards) => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();
    setFilePills.mockClear();
    discardDropped.mockClear();

    trigger();

    expect(setFilePills).toHaveBeenLastCalledWith([]);
    if (discards) expect(discardDropped).toHaveBeenCalledWith(["t1", "t2"]);
    else expect(discardDropped).not.toHaveBeenCalled();
  });

  it("discards a take that resolves after Stop instead of adding it", async () => {
    const pending = deferred<DroppedItem[]>();
    takeDropped.mockReturnValueOnce(pending.promise);
    emit({ type: "drop", paths: [] });

    stop();
    pending.resolve([NOTES, REPORT]);
    await flush();

    expect(discardDropped).toHaveBeenCalledWith(["t1", "t2"]);
    expect(setFilePills).not.toHaveBeenCalledWith([NOTES, REPORT]);
  });

  it("activates the pills in order at send and keeps a pill dropped meanwhile", async () => {
    expect(gate).not.toBeNull();
    expect(gate!()).toBeNull();

    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();

    const activation = deferred<ActivateDroppedResult>();
    activateDropped.mockReturnValueOnce(activation.promise);
    const sending = gate!();
    expect(setFilePills).toHaveBeenLastCalledWith([]);
    expect(activateDropped).toHaveBeenCalledWith("default", ["t1", "t2"]);

    takeDropped.mockResolvedValueOnce([SHOT]);
    emit({ type: "drop", paths: [] });
    await flush();
    expect(setFilePills).toHaveBeenLastCalledWith([SHOT]);

    activation.resolve({ outcome: "attached", files: ATTACHED });
    await expect(sending).resolves.toEqual({ ok: true, files: ATTACHED });
    expect(setFilePills).toHaveBeenLastCalledWith([SHOT]);
  });

  it("keeps a drop whose take resolves after another pill's ×", async () => {
    takeDropped.mockResolvedValueOnce([NOTES]);
    emit({ type: "drop", paths: [] });
    await flush();

    const pending = deferred<DroppedItem[]>();
    takeDropped.mockReturnValueOnce(pending.promise);
    emit({ type: "drop", paths: [] });
    remove("t1");
    pending.resolve([REPORT]);
    await flush();

    expect(discardDropped).toHaveBeenCalledWith(["t1"]);
    expect(discardDropped).not.toHaveBeenCalledWith(["t2"]);
    expect(setFilePills).toHaveBeenLastCalledWith([REPORT]);
  });

  it("reports the tokens Rust no longer holds and brings back only the valid pills", async () => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();
    expect(gate).not.toBeNull();

    const activation = deferred<ActivateDroppedResult>();
    activateDropped.mockReturnValueOnce(activation.promise);
    const sending = gate!();
    expect(setFilePills).toHaveBeenLastCalledWith([]);

    takeDropped.mockResolvedValueOnce([SHOT]);
    emit({ type: "drop", paths: [] });
    await flush();
    activation.resolve({ outcome: "unknown", tokens: ["t1"] });

    await expect(sending).resolves.toEqual({
      ok: false,
      message: "A dropped file is no longer attached. Send again.",
    });
    expect(setFilePills).toHaveBeenLastCalledWith([REPORT, SHOT]);
  });

  it("puts every sent pill back when the activation rejects", async () => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();

    const activation = deferred<ActivateDroppedResult>();
    activateDropped.mockReturnValueOnce(activation.promise);
    const sending = gate!();
    expect(setFilePills).toHaveBeenLastCalledWith([]);

    activation.reject(new Error("boom"));

    await expect(sending).rejects.toThrow("boom");
    expect(setFilePills).toHaveBeenLastCalledWith([NOTES, REPORT]);
  });

  it("drops a send's pills when the app stops while the activation waits", async () => {
    takeDropped.mockResolvedValueOnce([NOTES, REPORT]);
    emit({ type: "drop", paths: [] });
    await flush();

    const activation = deferred<ActivateDroppedResult>();
    activateDropped.mockReturnValueOnce(activation.promise);
    const sending = gate!();
    stop();
    activation.resolve({ outcome: "unknown", tokens: ["t1"] });

    await expect(sending).resolves.toEqual({
      ok: false,
      message: "A dropped file is no longer attached. Send again.",
    });
    expect(setFilePills).toHaveBeenLastCalledWith([]);
    expect(discardDropped).toHaveBeenCalledWith(["t2"]);
  });
});
