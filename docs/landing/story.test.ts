import { expect, it } from "vitest";
import { runStory, type StoryPorts } from "./story";

/** Ports that write what the visitor sees into one list; a held step waits for `visitor`. */
function page(loads: ("ok" | "fails")[] = ["ok"]) {
  const seen: string[] = [];
  const held = new Map<string, () => void>();
  const see = async (what: string) => {
    seen.push(what);
  };
  const hold = (step: string) =>
    new Promise<void>((resolve) => {
      seen.push(`waits: ${step}`);
      held.set(step, resolve);
    });
  const ports: StoryPorts = {
    terminal: {
      wake: () => see("terminal wakes her"),
      progress: () => {},
      ready: () => see("Look down."),
      failed: () => hold("Try again"),
      undrawn: () => see("She could not be drawn."),
    },
    her: {
      load: async () => {
        if (loads.shift() === "fails") throw new Error("offline");
        seen.push("loaded");
      },
      enter: () => see("she climbs up"),
      seated: () => hold("seat"),
      work: () => see("she works"),
      say: (line) => see(`she says ${line}`),
    },
    guide: { show: (hint) => void seen.push(`hint: ${hint}`) },
    ask: { sent: (line) => hold(`send ${line}`) },
    take: { show: () => void seen.push("the way home") },
  };
  const visitor = async (step: string) => {
    held.get(step)?.();
    await settled();
  };
  return { ports, seen, visitor };
}
const settled = () => new Promise((resolve) => setTimeout(resolve));

it("the visitor seats her and presses Send, and then she works, answers and shows the way home", async () => {
  const { ports, seen, visitor } = page();
  void runStory(ports);
  await settled();
  expect(seen.splice(0)).toEqual([
    "terminal wakes her",
    "loaded",
    "Look down.",
    "she climbs up",
    "hint: seat",
    "waits: seat",
  ]);
  await visitor("seat");
  expect(seen.splice(0)).toEqual(["hint: null", "waits: send Run the checkout tests."]);
  await visitor("send Run the checkout tests.");
  expect(seen).toEqual([
    "hint: move",
    "she works",
    "hint: null",
    "she says 1,284 tests passed. Want me to open the PR for review?",
    "the way home",
  ]);
});

it("a load that fails waits for Try again and then goes on", async () => {
  const { ports, seen, visitor } = page(["fails", "ok"]);
  void runStory(ports);
  await settled();
  expect(seen.splice(0)).toEqual(["terminal wakes her", "waits: Try again"]);
  await visitor("Try again");
  expect(seen.slice(0, 3)).toEqual(["loaded", "Look down.", "she climbs up"]);
});
