import type { Renderer } from "../../../src/renderer";
import type { Box } from "../her/box";

export interface Quit {
  resized(): void;
  offer(): void;
  withdraw(): void;
  pressed(): Promise<void>;
  take(): Promise<void>;
  lookUp(): void;
  giveBack(): Promise<void>;
}

export function createQuit(deps: { renderer: Renderer; box: Box }): Quit {
  void deps;
  return {
    resized() {},
    offer() {},
    withdraw() {},
    pressed: () => new Promise(() => {}),
    async take() {},
    lookUp() {},
    async giveBack() {},
  };
}
