import { describe, expect, it, vi } from "vitest";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock(
  "../../../logger",
  () => ({ createLogger: () => log }) satisfies Partial<typeof import("../../../logger")>,
);

import type { RateOutcome } from "../../../settings/relations/relations-store";
import { createRateRelationTool } from "./relation";

const NOW = 1_787_449_000_000;

function setup(
  targets = [{ id: "aaaa0001", name: "perlica" }],
  outcome: RateOutcome = { attitude: "neutral", applied: 2, clamped: false },
) {
  const store = { rate: vi.fn(() => outcome) };
  const list = { targets };
  const relations = { on: true };
  const tool = createRateRelationTool({
    store,
    targets: () => list.targets,
    now: () => NOW,
    enabled: () => relations.on,
  });
  return { tool, store, list, relations };
}

describe("createRateRelationTool — definition", () => {
  it("declares toward as a plain string whose schema never changes with the open presets", () => {
    const { tool, list } = setup([{ id: "aaaa0001", name: "alice" }]);
    const before = JSON.stringify(tool.definition);

    expect(tool.definition.function.parameters.properties.toward).toEqual({
      type: "string",
      description: "user, or a name from the open characters: line.",
    });
    list.targets = [...list.targets, { id: "bbbb0002", name: "bob" }];
    expect(JSON.stringify(tool.definition)).toBe(before);
  });

  it("rates the id of a preset named User when called as User (character)", async () => {
    const { tool, store } = setup([{ id: "cccc0003", name: "User" }]);

    await tool.execute({ toward: "User (character)", delta: 1, why: "x" });
    expect(store.rate).toHaveBeenCalledWith("cccc0003", 1, "x", NOW);
  });

  it("declares the relations switch, read when a call runs", () => {
    const { tool, relations } = setup();

    expect(tool.switch?.id).toBe("relations");
    expect(tool.switch?.on()).toBe(true);
    relations.on = false;
    expect(tool.switch?.on()).toBe(false);
  });
});

describe("createRateRelationTool — execute", () => {
  it("answers error: relations are off and writes nothing while the switch is off", async () => {
    const { tool, store, relations } = setup();
    relations.on = false;

    expect(await tool.execute({ toward: "user", delta: 1, why: "x" })).toBe(
      "error: relations are off",
    );
    expect(store.rate).not.toHaveBeenCalled();
  });

  it.each([
    { args: { toward: "user", delta: 2, why: "x" }, id: "user" },
    { args: { toward: "perlica", delta: -1, why: "x" }, id: "aaaa0001" },
  ])("rates $args.toward under the id $id and answers the attitude", async ({ args, id }) => {
    const { tool, store } = setup();

    expect(await tool.execute(args)).toBe("neutral");
    expect(store.rate).toHaveBeenCalledWith(id, args.delta, "x", NOW);
  });

  it.each([
    { args: { toward: "nobody", delta: 1, why: "x" }, result: "error: unknown target" },
    { args: { toward: "user", delta: 3, why: "x" }, result: "error: invalid field delta" },
    { args: { toward: "user", delta: 1, why: 5 }, result: "error: invalid field why" },
    {
      args: { toward: "user", delta: 1, why: " set by the user " },
      result: "error: reserved reason",
    },
  ])("answers $result and rates nothing", async ({ args, result }) => {
    const { tool, store } = setup();

    expect(await tool.execute(args)).toBe(result);
    expect(store.rate).not.toHaveBeenCalled();
  });

  it("accepts one call per target per turn", async () => {
    const { tool, store } = setup();
    const args = { toward: "user", delta: 1, why: "x" };

    await tool.execute(args, undefined, { turnId: "t1" });
    expect(await tool.execute(args, undefined, { turnId: "t1" })).toBe(
      "ignored: already rated user this turn",
    );
    expect(await tool.execute(args, undefined, { turnId: "t2" })).toBe("neutral");
    expect(store.rate).toHaveBeenCalledTimes(2);
  });

  it("answers clamped with the attitude when the store held the value", async () => {
    const { tool } = setup(undefined, { attitude: "warm", applied: 0, clamped: true });

    expect(await tool.execute({ toward: "user", delta: 2, why: "x" })).toBe("clamped: warm");
  });

  it("logs a lowered rating with a negative delta", async () => {
    const { tool } = setup(undefined, { attitude: "cold", applied: 2, clamped: false });

    await tool.execute({ toward: "user", delta: -2, why: "x" });
    expect(log.info).toHaveBeenCalledWith("relation_rated", {
      target: "user",
      delta: -2,
      attitude: "cold",
      clamped: false,
    });
  });
});
