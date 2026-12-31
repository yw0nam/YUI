import { describe, expect, it } from "vitest";

async function loadFanout() {
  const mod = await import("./composing-fanout").catch(() => null);
  expect(mod).not.toBeNull();
  return (mod as typeof import("./composing-fanout")).createComposingFanout;
}

describe("createComposingFanout", () => {
  it("sends false to a preset leaving and true to one joining when the target changes", async () => {
    const createComposingFanout = await loadFanout();
    const sent: Array<[string, boolean]> = [];
    const fanout = createComposingFanout((preset, composing) => sent.push([preset, composing]));

    fanout.set(true, ["a"]);
    fanout.set(true, ["a", "b"]);
    fanout.set(true, ["b"]);
    fanout.set(false, ["b"]);

    expect(sent).toEqual([
      ["a", true],
      ["b", true],
      ["a", false],
      ["b", false],
    ]);
  });

  it("clears every target on false", async () => {
    const createComposingFanout = await loadFanout();
    const sent: Array<[string, boolean]> = [];
    const fanout = createComposingFanout((preset, composing) => sent.push([preset, composing]));

    fanout.set(true, ["a", "b"]);
    fanout.set(false, []);

    expect(sent).toEqual([
      ["a", true],
      ["b", true],
      ["a", false],
      ["b", false],
    ]);
  });
});
