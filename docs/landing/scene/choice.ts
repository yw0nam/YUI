import { wait } from "../shared/clock";
import { $, announce } from "../shared/dom";

export interface ChoicePlay {
  offer(): void;
  pressed(): Promise<void>;
}

export interface ChoiceQuit {
  offer(): void;
  withdraw(): void;
  pressed(): Promise<void>;
}

export interface ChoiceDeps {
  play: ChoicePlay;
  quit: ChoiceQuit;
}

export interface Choice {
  first(): Promise<"play" | "quit" | "none">;
  play(): Promise<void>;
}

/** Quit shows this long after Play lights up, and the choice waits this long for either. */
const QUIT_DELAY_MS = 2000;
const CHOICE_MS = 10000;

export function createChoice({ play, quit }: ChoiceDeps): Choice {
  return {
    first() {
      play.offer();
      // Her question was put there in the same moment and is not read yet.
      announce(`${$("live").textContent} Press Play.`);
      return new Promise((resolve) => {
        let settled = false;
        let quitShown = false;
        const finish = (result: "play" | "quit" | "none") => {
          if (settled) return;
          settled = true;
          if (result !== "quit" && quitShown) quit.withdraw();
          resolve(result);
        };
        void play.pressed().then(() => finish("play"));
        void quit.pressed().then(() => finish("quit"));
        void wait(QUIT_DELAY_MS).then(() => {
          if (settled) return;
          quitShown = true;
          quit.offer();
          announce("Or press Quit.");
        });
        void wait(CHOICE_MS).then(() => finish("none"));
      });
    },
    async play() {
      await play.pressed();
    },
  };
}
