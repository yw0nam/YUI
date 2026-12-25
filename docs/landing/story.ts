import type { LineId } from "./lines";
import type { Cue } from "./scene/acting";

export type { LineId };

export interface StoryPorts {
  terminal: {
    /** Types and sends the command; settles when it is sent. */
    ask(): Promise<void>;
    progress(share: number): void;
    /** Waits for the rows to finish, then shows the answer. */
    answered(): Promise<void>;
    /** Shows the failure and settles when Try again is pressed. */
    failed(): Promise<void>;
    undrawn(): void;
  };
  /** Null when the browser cannot draw her. */
  her: {
    load(onProgress: (share: number) => void): Promise<void>;
    enter(): Promise<void>;
    climb(): Promise<void>;
    comeDown(): Promise<void>;
    act(cue: Cue | null): void;
  } | null;
  /** Settles when the line is said; `onPhrase` runs as each phrase starts. */
  say(id: LineId, onPhrase?: (n: number) => void): Promise<void>;
  /** Settles when the visitor has sent the line. */
  askSent(): Promise<void>;
  search: {
    toList(): Promise<void>;
    openFilm(): void;
    toCopy(onSlow: () => void): Promise<void>;
    pressPlay(): Promise<void>;
    showFilm(): void;
  };
  choice: {
    first(): Promise<"play" | "quit" | "none">;
    play(): Promise<void>;
  };
  quit: { take(): Promise<void>; lookUp(): void; giveBack(): Promise<void> };
  showTake(): void;
}

/** The six scenes in their order; only Send waits for the visitor. */
export async function runStory(ports: StoryPorts): Promise<void> {
  void ports;
}
