export type Hint = "seat" | "move" | null;

export interface StoryPorts {
  terminal: {
    /** The command that wakes her is typed and answered. */
    wake(): Promise<void>;
    progress(share: number): void;
    ready(): Promise<void>;
    /** Says that she did not load; settles when the visitor presses Try again. */
    failed(): Promise<void>;
    /** Says that this browser cannot draw her. */
    undrawn(): void;
  };
  /** Null when the browser cannot draw her. */
  her: {
    load(onProgress: (share: number) => void): Promise<void>;
    /** Settles when she has landed and can be dragged. */
    enter(): Promise<void>;
    seated(): Promise<void>;
    work(): Promise<void>;
    say(line: string): Promise<void>;
  } | null;
  guide: { show(hint: Hint): void };
  /** Shows the line in the input; settles when the visitor sends it. */
  ask: { sent(line: string): Promise<void> };
  take: { show(): void };
}

const ASK_LINE = "Run the checkout tests.";
const ANSWER_LINE = "1,284 tests passed. Want me to open the PR for review?";

/** The seven scenes in their order; scenes 3 and 4 wait for the visitor. */
export async function runStory({ terminal, her, guide, ask, take }: StoryPorts): Promise<void> {
  const woken = terminal.wake();
  if (!her) {
    await woken;
    terminal.undrawn();
    return;
  }
  while (
    !(await her.load(terminal.progress).then(
      () => true,
      () => false,
    ))
  ) {
    await woken;
    await terminal.failed();
  }
  await woken;
  await terminal.ready();
  await her.enter();
  guide.show("seat");
  await her.seated();
  guide.show(null);
  await ask.sent(ASK_LINE);
  guide.show("move");
  await her.work();
  guide.show(null);
  await her.say(ANSWER_LINE);
  take.show();
}
