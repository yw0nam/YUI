import { announce, setStep } from "./guide/steps";
import { store } from "./session/thread-store";
import { $, grab, reduced, term } from "./shared/dom";
import { wait } from "./shared/math";
import { soundBtn } from "./voice";

const CLOSING_LINE = "1,284 tests passed. Want me to open the PR for review?";

export type StoryPorts = {
  playback: {
    marks(): { ready: number; final: number; end: number };
    readCast(): { castT: number; playing: boolean };
    playTo(until: number): Promise<void>;
  };
  speech: { say(line: string): Promise<void> };
  rendering: {
    readBody(): { state: string };
    startPeek(): void;
    play(motion: "happy"): void;
  };
  reload(): void;
};

export function createStory(ports: StoryPorts) {
  let phase = "intro";
  const currentPhase = () => phase;
  async function intro() {
    term.classList.add("on");
    void ports.playback.playTo(ports.playback.marks().ready);
    await wait(reduced ? 0 : 1600);
    ports.rendering.startPeek();
    grab.hidden = false;
    soundBtn.classList.add("on");
  }

  async function startSession() {
    setStep(
      "session",
      "Claude Code runs the tests, and its session shows in YUI's Threads window.",
    );
    phase = "running";
    store.begin(ports.playback.readCast().castT);
    await ports.playback.playTo(ports.playback.marks().final);
    void ports.playback.playTo(ports.playback.marks().end);
    phase = "speaking";
    await wait(reduced ? 0 : 900);
    if (ports.rendering.readBody().state === "stand") ports.rendering.play("happy");
    announce(CLOSING_LINE);
    await ports.speech.say(CLOSING_LINE);
    phase = "done";
    setStep("done");
    $("links").classList.add("on");
    $("replay").classList.add("on");
  }
  $("replay").addEventListener("click", () => ports.reload());

  function startStory() {
    void intro();
  }
  return { currentPhase, startSession, startStory };
}
