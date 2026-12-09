/** screen-lock.test.ts — the lock source's first read and the events heard before it, over fake shell seams. */

import { expect, it, vi } from "vitest";
import type { OsEventPayload } from "../../../io/window/tauri-listen";
import { createScreenLock } from "./screen-lock";

type Handler = (event: { payload: OsEventPayload }) => void;

function setup(read: Promise<boolean>) {
  let handler: Handler | undefined;
  const unlisten = vi.fn();
  const listen = vi.fn(async (_event: string, cb: Handler) => {
    handler = cb;
    return unlisten;
  });
  const invoke = vi.fn((_command: string) => read);
  const lock = createScreenLock({ invoke, listen });
  return {
    lock,
    unlisten,
    handler: () => handler,
    fire: (event_name: string) => handler?.({ payload: { event_name, ts: 0, data: {} } }),
  };
}

/** Lets the source reach its fakes, which answer on a later microtask. */
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

it("starts locked when the shell reports the screen locked before creation", async () => {
  let resolveRead: (locked: boolean) => void = () => {};
  const read = new Promise<boolean>((resolve) => {
    resolveRead = resolve;
  });
  const { lock, handler } = setup(read);
  await flush();
  expect(handler()).toBeTypeOf("function");
  const heard = vi.fn();
  lock.subscribe(heard);

  resolveRead(true);
  await lock.ready;

  expect(lock.get()).toBe(true);
  expect(heard.mock.calls).toEqual([[true]]);
  lock.dispose();
});

it("keeps an unlock heard before the first read over a read that says locked", async () => {
  let resolveRead: (locked: boolean) => void = () => {};
  const read = new Promise<boolean>((resolve) => {
    resolveRead = resolve;
  });
  const { lock, handler, fire } = setup(read);
  await flush();
  expect(handler()).toBeTypeOf("function");
  const heard = vi.fn();
  lock.subscribe(heard);

  fire("os_screen_unlock");
  resolveRead(true);
  await lock.ready;

  expect(lock.get()).toBe(false);
  expect(heard.mock.calls).toEqual([]);
  lock.dispose();
});
