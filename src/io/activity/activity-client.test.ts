/** activity-client.test.ts — what the client asks the shell, and what it answers when no record can. */

import type { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { createActivityClient } from "./activity-client";

const OFF = { on: false, failed: false, paused: false, opened_new: false, titles_readable: true };

/** A client over a fake shell; `calls` holds each command with its arguments. */
function build(tauri: boolean, answer: () => Promise<unknown>) {
  const calls: unknown[] = [];
  const client = createActivityClient({
    isTauri: () => tauri,
    invoke: ((command: string, args?: unknown) => {
      calls.push(args === undefined ? [command] : [command, args]);
      return answer();
    }) as typeof invoke,
  });
  return { client, calls };
}

describe("createActivityClient", () => {
  it("answers off with readable titles outside the desktop app, and asks no shell", async () => {
    const { client, calls } = build(false, () => Promise.reject(new Error("no shell")));

    expect(await client.status()).toEqual(OFF);
    await client.deleteSince(1_000);
    expect(calls).toEqual([]);
  });

  it("passes on the shell's status", async () => {
    const reported = {
      on: true,
      failed: false,
      paused: false,
      opened_new: false,
      titles_readable: false,
    };
    const { client, calls } = build(true, async () => reported);

    expect(await client.status()).toEqual(reported);
    expect(calls).toEqual([["activity_status"]]);
  });

  it("answers off with readable titles when the shell cannot tell", async () => {
    const { client } = build(true, () => Promise.reject(new Error("unknown command")));

    expect(await client.status()).toEqual(OFF);
  });

  it("asks for a delete from the given time and rejects when the record could not delete it all", async () => {
    const { client, calls } = build(true, () => Promise.reject("activity delete incomplete"));

    await expect(client.deleteSince(1_000)).rejects.toBe("activity delete incomplete");
    expect(calls).toEqual([["activity_delete_since", { ms: 1_000 }]]);
  });

  it("deletes every entry by asking from zero, and does nothing outside the desktop app", async () => {
    const inner = build(true, async () => undefined);
    await inner.client.deleteAll();
    expect(inner.calls).toEqual([["activity_delete_since", { ms: 0 }]]);

    const outer = build(false, () => Promise.reject(new Error("no shell")));
    await outer.client.deleteAll();
    expect(outer.calls).toEqual([]);
  });

  it("configures the record through the shell and answers off outside the desktop app", async () => {
    const reported = {
      on: true,
      failed: false,
      paused: false,
      opened_new: false,
      titles_readable: true,
    };
    const input = { enabled: true, paused: false, excluded: ["Slack"] };
    const outer = build(false, () => Promise.reject(new Error("no shell")));
    const inner = build(true, async () => reported);

    expect(await outer.client.configure(input)).toEqual(OFF);
    expect(await inner.client.configure(input)).toEqual(reported);
    expect(outer.calls).toEqual([]);
    expect(inner.calls).toEqual([["activity_configure", input]]);
  });

  it("reads recent and similar entries through the shell, and none outside the desktop app", async () => {
    const entries = [
      { ts: 10, type: "app_change" as const, app: "Safari", title: "Error 500" },
      { ts: 20, type: "gap" as const, app: null, title: null },
    ];
    const outer = build(false, () => Promise.reject(new Error("no shell")));
    const recent = build(true, async () => entries);
    const similar = build(true, async () => entries);

    expect(await outer.client.recent(30)).toEqual([]);
    expect(await outer.client.similar("Error 500")).toEqual([]);
    expect(outer.calls).toEqual([]);
    expect(await recent.client.recent(30)).toEqual(entries);
    expect(await similar.client.similar("Error 500")).toEqual(entries);
    expect(recent.calls).toEqual([["activity_recent", { minutes: 30 }]]);
    expect(similar.calls).toEqual([["activity_similar", { title: "Error 500" }]]);
  });

  it("asks the shell for the facts of the app and title, and answers zeros outside the desktop app and on an error", async () => {
    const outer = build(false, () => Promise.reject(new Error("no shell")));
    const broken = build(true, () => Promise.reject(new Error("unknown command")));
    const inner = build(true, async () => ({ worked_minutes: 185, days_seen: 6 }));

    expect(await outer.client.facts("Editor", "notes.md")).toEqual({
      worked_minutes: 0,
      days_seen: 0,
    });
    expect(outer.calls).toEqual([]);
    expect(await broken.client.facts("Editor", "notes.md")).toEqual({
      worked_minutes: 0,
      days_seen: 0,
    });
    expect(broken.calls).toEqual([["activity_facts", { app: "Editor", title: "notes.md" }]]);
    expect(await inner.client.facts("Editor", "notes.md")).toEqual({
      worked_minutes: 185,
      days_seen: 6,
    });
    expect(inner.calls).toEqual([["activity_facts", { app: "Editor", title: "notes.md" }]]);
  });

  it("listens for the delete event only in the desktop app and unsubscribes", async () => {
    let handler: ((e: { payload: unknown }) => void) | undefined;
    const unlisten = vi.fn();
    const listen = vi.fn(async (_event: string, h: (e: { payload: unknown }) => void) => {
      handler = h;
      return unlisten;
    });
    const calls: unknown[] = [];
    const client = createActivityClient({
      isTauri: () => true,
      invoke: ((...args: unknown[]) => {
        calls.push(args);
        return Promise.resolve();
      }) as typeof invoke,
      listen: listen as never,
    });
    const listener = vi.fn();

    const off = client.onDeleted(listener);
    await Promise.resolve();
    expect(listen).toHaveBeenCalledWith("activity-deleted", expect.any(Function));
    handler!({ payload: undefined });
    expect(listener).toHaveBeenCalledOnce();
    off();
    expect(unlisten).toHaveBeenCalledOnce();

    const outer = createActivityClient({
      isTauri: () => false,
      invoke: (() => Promise.resolve()) as unknown as typeof invoke,
      listen,
    });
    const offOuter = outer.onDeleted(listener);
    offOuter();
    expect(listen).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  it("tells the status once it listens, then each one the shell reports", async () => {
    const first = {
      on: false,
      failed: false,
      paused: false,
      opened_new: false,
      titles_readable: true,
    };
    const second = { ...first, on: true };
    let report: ((e: { payload: unknown }) => void) | undefined;
    const client = createActivityClient({
      isTauri: () => true,
      invoke: (async () => first) as unknown as typeof invoke,
      listen: (async (event: string, h: (e: { payload: unknown }) => void) => {
        if (event === "activity-status") report = h;
        return () => {};
      }) as never,
    });
    const seen: unknown[] = [];

    const off = client.onStatus((status) => seen.push(status));
    await vi.waitFor(() => expect(seen).toEqual([first]));
    report!({ payload: second });
    off();
    report!({ payload: first });

    expect(seen).toEqual([first, second]);
  });
});
