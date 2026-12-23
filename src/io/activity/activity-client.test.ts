/** activity-client.test.ts — what the client asks the shell, and what it answers when no record can. */

import type { invoke } from "@tauri-apps/api/core";
import { describe, expect, it } from "vitest";
import { createActivityClient } from "./activity-client";

const OFF = { on: false, paused: false, opened_new: false, titles_readable: true };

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
    const reported = { on: true, paused: false, opened_new: false, titles_readable: false };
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
});
