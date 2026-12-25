export type Hint = "seat" | "move" | null;

export interface StoryPorts {
  terminal: {
    /** The command that wakes her is typed and answered. */
    wake(): Promise<void>;
    progress(share: number): void;
    ready(): Promise<void>;
    /** Says that she did not load; settles when the visitor presses Try again. */
    failed(): Promise<void>;
  };
  her: {
    load(onProgress: (share: number) => void): Promise<void>;
    /** Settles when she has landed and can be dragged. */
    enter(): Promise<void>;
    seated(): Promise<void>;
    work(): Promise<void>;
    say(line: string): Promise<void>;
  };
  guide: { show(hint: Hint): void };
  /** Shows the line in the input; settles when the visitor sends it. */
  ask: { sent(line: string): Promise<void> };
  take: { show(): void };
}

/** The seven scenes in their order; scenes 3 and 4 wait for the visitor. */
export async function runStory(_ports: StoryPorts): Promise<void> {}
