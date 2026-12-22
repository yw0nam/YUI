// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("plays to the final snapshot, speaks the closing line, and Replay restarts the page", async () => {
  document.body.innerHTML = `
    <div id="live"></div>
    <nav id="links"></nav>
    <button id="sound"></button>
    <button id="replay"></button>
    <button id="grab" hidden></button>
    <div id="term"></div>
  `;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.useFakeTimers();
  const { createStory } = await import("./story");
  const { currentStep } = await import("./guide/steps");
  const played: number[] = [],
    spoken: string[] = [];
  let reloads = 0;
  const story = createStory({
    playback: {
      marks: () => ({ ready: 1, final: 2.5, end: 3 }),
      readCast: () => ({ castT: 0, playing: false }),
      playTo: async (until) => {
        played.push(until);
      },
    },
    speech: {
      say: async (line) => {
        spoken.push(line);
      },
    },
    rendering: {
      readBody: () => ({ state: "stand" }),
      startPeek() {},
      play() {},
    },
    reload: () => {
      reloads += 1;
    },
  });
  story.startSession();
  await vi.advanceTimersByTimeAsync(0);
  expect(story.currentPhase()).toBe("done");
  expect(played).toEqual([2.5, 3]);
  expect(spoken.at(-1)).toBe("1,284 tests passed. Want me to open the PR for review?");
  expect(currentStep()).toBe("done");
  expect(document.getElementById("live")?.textContent).toBe(
    "1,284 tests passed. Want me to open the PR for review?",
  );
  expect(document.getElementById("links")?.classList.contains("on")).toBe(true);
  const replay = document.getElementById("replay")!;
  expect(replay.classList.contains("on")).toBe(true);
  replay.click();
  expect(reloads).toBe(1);
});
