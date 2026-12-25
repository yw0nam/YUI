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
  const { terminal, her, say, askSent, search, choice, quit, showTake } = ports;
  const asked = terminal.ask();
  if (!her) {
    await asked;
    terminal.undrawn();
    return;
  }

  while (
    !(await her.load(terminal.progress).then(
      () => true,
      () => false,
    ))
  ) {
    await asked;
    await terminal.failed();
  }
  await asked;
  await terminal.answered();
  await her.enter();
  her.act("arrived");
  await say("arrive", (n) => {
    if (n === 3) her.act("settled");
  });

  await askSent();
  her.act("searching");
  const climb = her.climb();
  await Promise.all([climb, search.toList()]);
  await say("oh", (n) => {
    if (n !== 1) return;
    search.openFilm();
    her.act("surprised");
  });
  await search.toCopy(() => her.act("puzzled"));
  her.act("solved");
  await say("found", (n) => {
    if (n === 1) her.act("telling");
  });

  await her.comeDown();
  her.act("pointing");
  const watch = say("watch");
  const first = choice.first();
  await watch;
  her.act("offering");
  const picked = await first;

  const playFilm = async (card: boolean) => {
    search.showFilm();
    her.act(null);
    await her.climb();
    her.act("watching");
    if (card) showTake();
  };

  if (picked === "play") {
    await playFilm(true);
    return;
  }
  if (picked === "quit") {
    her.act(null);
    await quit.take();
    await say("leaving", (n) => {
      if (n === 1) quit.lookUp();
    });
    showTake();
    await choice.play();
    await quit.giveBack();
    await playFilm(false);
    return;
  }
  her.act("tapping");
  const quiet = say("quiet");
  const visitor = choice.play().then(() => "play" as const);
  const ending = await Promise.race([quiet.then(() => "line" as const), visitor]);
  if (ending === "line") await search.pressPlay();
  await playFilm(true);
}
