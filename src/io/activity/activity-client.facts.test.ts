/** activity-client.facts.test.ts — the facts command through the shell, and zeros without it. */

import type { invoke } from "@tauri-apps/api/core";
import { describe, expect, it } from "vitest";
import { type ActivityClient, createActivityClient } from "./activity-client";

const ZEROS = { worked_minutes: 0, days_seen: 0 };

function build(tauri: boolean, answer: () => Promise<unknown>) {
  const calls: unknown[] = [];
  const client = createActivityClient({
    isTauri: () => tauri,
    invoke: ((command: string, args?: unknown) => {
      calls.push(args === undefined ? [command] : [command, args]);
      return answer();
    }) as typeof invoke,
  });
  const facts = (client as Partial<Pick<ActivityClient, "facts">>).facts;
  return { facts, calls };
}

describe("createActivityClient facts", () => {
  it("asks the shell for the facts of the app and title, and answers zeros outside the desktop app and on an error", async () => {
    const outer = build(false, () => Promise.reject(new Error("no shell")));
    const broken = build(true, () => Promise.reject(new Error("unknown command")));
    const inner = build(true, async () => ({ worked_minutes: 185, days_seen: 6 }));

    expect(await outer.facts?.("Editor", "notes.md")).toEqual(ZEROS);
    expect(outer.calls).toEqual([]);
    expect(await broken.facts?.("Editor", "notes.md")).toEqual(ZEROS);
    expect(broken.calls).toEqual([["activity_facts", { app: "Editor", title: "notes.md" }]]);
    expect(await inner.facts?.("Editor", "notes.md")).toEqual({
      worked_minutes: 185,
      days_seen: 6,
    });
    expect(inner.calls).toEqual([["activity_facts", { app: "Editor", title: "notes.md" }]]);
  });
});
