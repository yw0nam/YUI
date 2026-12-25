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

export function createChoice(deps: ChoiceDeps): Choice {
  void deps;
  return {
    first: () => Promise.resolve("none"),
    async play() {},
  };
}
