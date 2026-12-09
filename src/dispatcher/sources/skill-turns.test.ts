/**
 * skill-turns.test.ts — the pet window reads a Skill command's body and submits the turn with it.
 */

import { describe, expect, it, vi } from "vitest";
import { createSkillTurns } from "./skill-turns";

const THREAD = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };

function setup(read: (call: { name: string; pluginId?: string }) => Promise<string>) {
  const submit = vi.fn();
  const turns = createSkillTurns({ submit, read });
  return { submit, turns };
}

describe("createSkillTurns", () => {
  it("reads a plugin skill from its plugin and the built-in by name, then submits each with its body and typed args", async () => {
    const { submit, turns } = setup(async (call) => `${call.pluginId ?? "-"}/${call.name}`);

    turns.submit("@Natsume vault", [], { mention: "character", sendId: "s1" }, [THREAD], {
      name: "daily",
      pluginId: "obsidian-notes",
      args: "vault",
    });
    turns.submit("", [], undefined, [], { name: "add-plugin", args: "" });
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    expect(submit.mock.calls).toEqual([
      [
        "@Natsume vault",
        [],
        { mention: "character", sendId: "s1" },
        [THREAD],
        { name: "obsidian-notes:daily", body: "obsidian-notes/daily", args: "vault" },
        undefined,
      ],
      ["", [], undefined, [], { name: "add-plugin", body: "-/add-plugin", args: "" }, undefined],
    ]);
  });

  it("sends the command line as plain text when the host cannot read the body", async () => {
    const { submit, turns } = setup(async () => {
      throw "unknown plugin skill: daily";
    });

    turns.submit("vault", [], undefined, [THREAD], {
      name: "daily",
      pluginId: "obsidian-notes",
      args: "vault",
    });
    await vi.waitFor(() => expect(submit).toHaveBeenCalled());

    expect(submit.mock.calls).toEqual([
      ["/obsidian-notes:daily vault", [], undefined, [THREAD], undefined, undefined],
    ]);
  });

  it("keeps a routed message's recipient before the plain command line", async () => {
    const { submit, turns } = setup(async () => {
      throw "unknown plugin skill: daily";
    });
    const routed = { mention: "character" as const, sendId: "s1" };

    turns.submit("@Perlica watch the build", [], routed, [], {
      name: "daily",
      pluginId: "obsidian-notes",
      args: "watch the build",
    });
    await vi.waitFor(() => expect(submit).toHaveBeenCalled());

    expect(submit.mock.calls).toEqual([
      ["@Perlica /obsidian-notes:daily watch the build", [], routed, [], undefined, undefined],
    ]);
  });

  it("sends the next turn after a submit that threw", async () => {
    const submit = vi.fn((_text: string, ..._rest: unknown[]) => {
      if (submit.mock.calls.length === 1) throw new Error("bus closed");
    });
    const turns = createSkillTurns({ submit, read: async () => "Add a plugin." });

    turns.submit("first", [], undefined, [], { name: "add-plugin", args: "first" });
    turns.submit("second", [], undefined, [], { name: "add-plugin", args: "second" });
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    expect(submit.mock.calls.map((call) => call[0])).toEqual(["first", "second"]);
  });

  it("holds a message sent while a skill's body is read, so the turns leave in the order sent", async () => {
    let release: (body: string) => void = () => {};
    const { submit, turns } = setup(() => new Promise((resolve) => (release = resolve)));

    turns.submit("vault", [], undefined, [], { name: "add-plugin", args: "vault" });
    turns.submit("and then this", [], undefined, []);
    const before = submit.mock.calls.length;
    release("Add a plugin.");
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    expect([before, submit.mock.calls.map((call) => call[0])]).toEqual([
      0,
      ["vault", "and then this"],
    ]);
  });
});
