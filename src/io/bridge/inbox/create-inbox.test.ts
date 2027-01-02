/**
 * create-inbox.test.ts — generic inbox lifecycle and degraded paths.
 *
 * Pins:
 *  - payload delivery stops after unsubscribe
 *  - subscribe rejection degrades to a safe unsubscribe
 *  - listen resolution failure degrades to a safe unsubscribe
 *  - cancellation during subscription cleans up the eventual listener
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { OsEventListen } from "../../window/tauri-listen";
import { createInbox } from "./create-inbox";

vi.mock(
  "../../window/tauri-listen",
  () =>
    ({
      resolveTauriListen: vi.fn(async () => {
        throw new Error("resolver unavailable");
      }),
    }) satisfies Partial<typeof import("../../window/tauri-listen")>,
);

const windowState = vi.hoisted(() => ({ label: "main" }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: windowState.label }),
}));
afterEach(() => vi.unstubAllGlobals());

it.each([
  "main",
  "pet-aaaa0001",
])("subscribes only to the current webview target: %s", async (label) => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  windowState.label = label;
  const listen = vi.fn(async () => () => {});
  const off = createInbox<TestPayload>("test-inbox")(vi.fn(), { listen });
  await vi.waitFor(() =>
    expect(listen).toHaveBeenCalledExactlyOnceWith("test-inbox", expect.any(Function), {
      target: { kind: "WebviewWindow", label },
    }),
  );
  off();
});

interface TestPayload {
  value: string;
}

/** Fake `listen` that captures the handler so tests can emit payloads. */
function createFakeListen() {
  let handler: ((e: { payload: unknown }) => void) | undefined;
  const unlisten = vi.fn();
  const listen = vi.fn(async (_event: string, h: (e: { payload: unknown }) => void) => {
    handler = h;
    return unlisten;
  }) as unknown as OsEventListen;
  return {
    listen,
    unlisten,
    emit(payload: TestPayload) {
      handler?.({ payload });
    },
  };
}

describe("createInbox — payload delivery", () => {
  it("delivers payloads until unsubscribed", async () => {
    const fake = createFakeListen();
    const cb = vi.fn();
    const unsubscribe = createInbox<TestPayload>("test_channel")(cb, {
      listen: fake.listen,
    });
    await Promise.resolve();
    await Promise.resolve();

    const payload = { value: "first" };
    fake.emit(payload);
    expect(cb).toHaveBeenCalledOnce();
    expect(cb).toHaveBeenCalledWith(payload);

    unsubscribe();
    fake.emit({ value: "second" });
    expect(cb).toHaveBeenCalledOnce();
  });
});

describe("createInbox — degraded subscriptions", () => {
  it("returns a safe unsubscribe when listen rejects", async () => {
    const listen = vi.fn(async () => {
      throw new Error("subscribe failed");
    }) as unknown as OsEventListen;
    const cb = vi.fn();
    const unsubscribe = createInbox<TestPayload>("test_channel")(cb, { listen });
    await Promise.resolve();
    await Promise.resolve();

    expect(cb).not.toHaveBeenCalled();
    expect(() => unsubscribe()).not.toThrow();
  });

  it("returns a safe unsubscribe when listen resolution rejects", async () => {
    const cb = vi.fn();
    const unsubscribe = createInbox<TestPayload>("test_channel")(cb);
    await Promise.resolve();
    await Promise.resolve();

    expect(cb).not.toHaveBeenCalled();
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe("createInbox — pending subscription cancellation", () => {
  it("unlistens when subscribe resolves after cancellation", async () => {
    let handler: ((e: { payload: unknown }) => void) | undefined;
    let resolveListen: ((unlisten: () => void) => void) | undefined;
    const unlisten = vi.fn();
    const listen = vi.fn((_event: string, h: (e: { payload: unknown }) => void) => {
      handler = h;
      return new Promise<() => void>((resolve) => {
        resolveListen = resolve;
      });
    }) as unknown as OsEventListen;
    const cb = vi.fn();
    const unsubscribe = createInbox<TestPayload>("test_channel")(cb, { listen });

    unsubscribe();
    resolveListen?.(unlisten);
    await Promise.resolve();
    await Promise.resolve();

    expect(unlisten).toHaveBeenCalledOnce();
    handler?.({ payload: { value: "late" } });
    expect(cb).not.toHaveBeenCalled();
  });
});
