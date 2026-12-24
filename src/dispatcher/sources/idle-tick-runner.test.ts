/**
 * idle-tick-runner.test.ts — the shared `os_idle_tick` subscription.
 *
 * Locks: tick filtering and presence decoding, re-entrant start() coalescing, and a rejecting
 * async unlisten being logged instead of escaping.
 */

import { describe, expect, it, vi } from "vitest";
import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import { createIdleTickRunner, type IdleTick } from "./idle-tick-runner";

type Handler = (e: { payload: OsEventPayload }) => void;

function tick(os_idle_ms: number | null | undefined, event_name = "os_idle_tick"): OsEventPayload {
  return { event_name, ts: 0, data: { os_idle_ms } };
}

function setup(presentMaxIdleMs?: number) {
  let handler: Handler | undefined;
  const listen: OsEventListen = vi.fn(async (_event, h) => {
    handler = h;
    return () => {};
  });
  const ticks: IdleTick[] = [];
  const log = { debug: vi.fn() };
  const runner = createIdleTickRunner({
    listen,
    log,
    presentMaxIdleMs: presentMaxIdleMs === undefined ? undefined : () => presentMaxIdleMs,
    onTick: (t) => ticks.push(t),
  });
  return { runner, listen, ticks, log, emit: (p: OsEventPayload) => handler?.({ payload: p }) };
}

describe("idle_tick_runner — tick decoding", () => {
  it("delivers only os_idle_tick payloads that carry an idle time", async () => {
    const { runner, ticks, emit } = setup(1000);
    await runner.start();

    emit(tick(500, "frontmost_changed"));
    emit(tick(null));
    emit(tick(undefined));
    emit(tick(500));

    expect(ticks.map((t) => t.idleMs)).toEqual([500]);
  });

  it.each([
    { max: 1000, idle: 1000, present: true },
    { max: 1000, idle: 1001, present: false },
    { max: undefined, idle: 0, present: false },
  ])("present is $present at idle $idle with threshold $max", async ({ max, idle, present }) => {
    const { runner, ticks, emit } = setup(max);
    await runner.start();

    emit(tick(idle));

    expect(ticks.map((t) => ({ idleMs: t.idleMs, present: t.present }))).toEqual([
      { idleMs: idle, present },
    ]);
  });
});

describe("idle_tick_runner — lifecycle", () => {
  it("a start() re-entered from listen coalesces onto the pending subscription", async () => {
    let runner: ReturnType<typeof createIdleTickRunner> | undefined;
    const listen: OsEventListen = vi.fn(async () => {
      void runner?.start();
      return () => {};
    });
    runner = createIdleTickRunner({ listen, log: { debug: vi.fn() }, onTick: () => {} });

    await runner.start();

    expect(listen).toHaveBeenCalledTimes(1);
  });

  it("logs a rejecting async unlisten from stop() and from a cancelled start()", async () => {
    const log = { debug: vi.fn() };
    const failing = () => Promise.reject(new Error("ipc failed"));
    const pendings: ((u: () => Promise<void>) => void)[] = [];
    const listen: OsEventListen = vi.fn(
      () =>
        new Promise<() => void>((resolve) => {
          pendings.push((u) => resolve(u as () => void));
        }),
    );
    const runner = createIdleTickRunner({ listen, log, onTick: () => {} });

    const first = runner.start();
    pendings[0]?.(failing);
    await first;
    runner.stop();

    const second = runner.start();
    runner.stop();
    pendings[1]?.(failing);
    await second;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(log.debug.mock.calls).toEqual([
      ["unlisten_failed", { degrade: true, error: "Error: ipc failed" }],
      ["unlisten_failed", { degrade: true, error: "Error: ipc failed" }],
    ]);
  });

  it("clears the pending start before settling so an immediate retry subscribes again", async () => {
    const listen = vi.fn(async () => {
      throw new Error("no tauri");
    }) as unknown as OsEventListen;
    const runner = createIdleTickRunner({ listen, log: { debug: vi.fn() }, onTick: () => {} });

    await runner.start();
    await runner.start();

    expect(listen).toHaveBeenCalledTimes(2);
  });
});
