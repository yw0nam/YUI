import { expect, it } from "vitest";
import { runStory, type StoryPorts } from "./story";

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** Ports that write what the visitor sees into one list; a held step waits for `visitor`. */
function page(
  opts: { loads?: ("ok" | "fails")[]; her?: false; pick?: "play" | "quit" | "none" } = {},
) {
  const seen: string[] = [];
  const held = new Map<string, () => void>();
  let first: ((pick: "play" | "quit" | "none") => void) | null = null;
  let finishQuiet: (() => void) | null = null;
  const hold = (step: string) =>
    new Promise<void>((resolve) => {
      seen.push(`waits: ${step}`);
      held.set(step, resolve);
    });
  const loads = [...(opts.loads ?? ["ok"])];
  const ports: StoryPorts = {
    terminal: {
      ask: () => {
        seen.push("terminal asks");
        return Promise.resolve();
      },
      progress: () => {},
      answered: () => {
        seen.push("the answer stands");
        return Promise.resolve();
      },
      failed: () => hold("Try again"),
      undrawn: () => void seen.push("she could not be drawn"),
    },
    her:
      opts.her === false
        ? null
        : {
            load: async () => {
              if (loads.shift() === "fails") throw new Error("offline");
              seen.push("loaded");
            },
            enter: async () => {
              seen.push("she enters");
            },
            climb: async () => {
              seen.push("she climbs");
            },
            comeDown: async () => {
              seen.push("she comes down");
            },
            act: (cue) => void seen.push(`act ${cue}`),
          },
    say: async (id, onPhrase) => {
      seen.push(`says ${id}`);
      onPhrase?.(0);
      if (id === "arrive") onPhrase?.(3);
      if (id === "oh") onPhrase?.(1);
      if (id === "found") onPhrase?.(1);
      if (id === "leaving") onPhrase?.(1);
      if (id === "quiet") {
        await new Promise<void>((resolve) => {
          seen.push("waits: quiet line");
          finishQuiet = () => {
            resolve();
            onPhrase?.(3);
          };
        });
      }
    },
    askSent: () => hold("send"),
    search: {
      toList: async () => {
        seen.push("the agent searches to the list");
      },
      openFilm: () => void seen.push("the film page opens"),
      toCopy: async (onSlow) => {
        onSlow();
        seen.push("the free copy opens");
      },
      pressPlay: async () => {
        seen.push("the agent presses Play");
      },
      showFilm: () => void seen.push("the film plays"),
    },
    choice: {
      first: () => {
        seen.push("the choice lights Play");
        return new Promise((resolve) => {
          first = resolve;
        });
      },
      play: () => hold("play"),
    },
    quit: {
      take: async () => {
        seen.push("she takes Quit");
      },
      lookUp: () => void seen.push("she looks up"),
      giveBack: async () => {
        seen.push("she gives the button back");
      },
    },
    showTake: () => void seen.push("the card stands"),
  };
  const visitor = async (step: string) => {
    held.get(step)?.();
    await settled();
  };
  const pick = async (choice: "play" | "quit" | "none") => {
    first?.(choice);
    await settled();
  };
  return {
    ports,
    seen,
    visitor,
    pick,
    finishQuiet: async () => {
      finishQuiet?.();
      await settled();
    },
  };
}

const toChoice = [
  "terminal asks",
  "loaded",
  "the answer stands",
  "she enters",
  "act arrived",
  "says arrive",
  "act settled",
  "waits: send",
];

const told = [
  "act searching",
  "she climbs",
  "the agent searches to the list",
  "says oh",
  "the film page opens",
  "act surprised",
  "act puzzled",
  "the free copy opens",
  "act solved",
  "says found",
  "act telling",
  "she comes down",
  "act pointing",
  "says watch",
  "the choice lights Play",
  "act offering",
];

it("a press on Play plays the film, she climbs and watches, and the card stands", async () => {
  const { ports, seen, visitor, pick } = page();
  void runStory(ports);
  await settled();
  expect(seen.splice(0)).toEqual(toChoice);

  await visitor("send");
  expect(seen.splice(0)).toEqual(told);

  await pick("play");
  expect(seen).toEqual([
    "the film plays",
    "act null",
    "she climbs",
    "act watching",
    "the card stands",
  ]);
});

it("a press on Quit gives her the button, the card stands, and Play after it gives the button back", async () => {
  const { ports, seen, visitor, pick } = page();
  void runStory(ports);
  await settled();
  seen.splice(0);

  await visitor("send");
  seen.splice(0);
  await pick("quit");
  expect(seen).toEqual([
    "act null",
    "she takes Quit",
    "says leaving",
    "she looks up",
    "the card stands",
    "waits: play",
  ]);

  await visitor("play");
  expect(seen.slice(6)).toEqual([
    "she gives the button back",
    "the film plays",
    "act null",
    "she climbs",
    "act watching",
  ]);
});

it("with nothing pressed she taps her panel, her line presses Play, and the film plays as after Play", async () => {
  const { ports, seen, visitor, pick, finishQuiet } = page();
  void runStory(ports);
  await settled();
  seen.splice(0);

  await visitor("send");
  seen.splice(0);
  await pick("none");
  expect(seen.splice(0)).toEqual([
    "act tapping",
    "says quiet",
    "waits: quiet line",
    "waits: play",
  ]);

  await finishQuiet();
  expect(seen).toEqual([
    "the agent presses Play",
    "the film plays",
    "act null",
    "she climbs",
    "act watching",
    "the card stands",
  ]);
});

it("a press on Play while her last line speaks starts the film at once, and the agent's cursor presses nothing", async () => {
  const { ports, seen, visitor, pick, finishQuiet } = page();
  void runStory(ports);
  await settled();
  seen.splice(0);

  await visitor("send");
  seen.splice(0);
  await pick("none");
  seen.splice(0);
  await visitor("play");

  expect(seen).toEqual([
    "the film plays",
    "act null",
    "she climbs",
    "act watching",
    "the card stands",
  ]);
  expect(seen).not.toContain("the agent presses Play");
  await finishQuiet();
});

it("a load that fails waits for Try again and then goes on", async () => {
  const { ports, seen, visitor } = page({ loads: ["fails", "ok"] });
  void runStory(ports);
  await settled();
  expect(seen.splice(0)).toEqual(["terminal asks", "waits: Try again"]);

  await visitor("Try again");
  expect(seen.slice(0, 5)).toEqual([
    "loaded",
    "the answer stands",
    "she enters",
    "act arrived",
    "says arrive",
  ]);
});

it("without her the terminal says she could not be drawn and the story ends", async () => {
  const { ports, seen } = page({ her: false });
  await runStory(ports);
  expect(seen).toEqual(["terminal asks", "she could not be drawn"]);
});
