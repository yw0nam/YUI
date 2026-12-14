/** The tool panels of a turn: which kinds ring, which one she holds, and what renderer and label show. */
import type { ToolKind, ToolPanel } from "../../../contract";
import type { Owner, ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { Hand, ToolPanelOutcome, ToolPanelsPresentation } from "../../../renderer";

/** Stands in for a call that carries no panel kind. */
const TERMINAL: ToolKind = "terminal";

/** 5 of 163 logged calls ran 10 s or longer; the median ended within a second (#2547). */
const LONG_CALL_MS = 10_000;

export interface PanelState {
  /** A running, done or failed of a tool call, as the turn feed reports it. */
  activity(activity: ToolActivity): void;
  /** Whether her speech is still owed, as the playback layer reports it after each change. */
  speechOwed(owed: boolean): void;
  /** A turn ended; its panels go when it is the current turn. */
  turnOver(owner: Owner): void;
  /** A source went away; its turn's panels go. */
  sourceLost(source: string): void;
  setStanding(standing: boolean): void;
  setEnabled(enabled: boolean): void;
  setReducedMotion(reducedMotion: boolean): void;
  /** Her dominant hand, which the renderer adopts when the next ring opens. */
  setHand(hand: Hand): void;
  dispose(): void;
}

/** What a call raises: its own kind, or the terminal panel when it names none. */
function kindOf(panel: ToolPanel | undefined): ToolKind | null {
  if (panel === "none") return null;
  return panel ?? TERMINAL;
}

function same(a: ToolPanelsPresentation | null, b: ToolPanelsPresentation | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.held === b.held &&
    a.reducedMotion === b.reducedMotion &&
    a.hand === b.hand &&
    a.puzzle === b.puzzle &&
    a.kinds.length === b.kinds.length &&
    a.kinds.every((kind, i) => kind === b.kinds[i])
  );
}

export function createPanelState(deps: {
  present(presentation: ToolPanelsPresentation | null): void;
  /** Whether she is free for an in-turn reaction; asked as the puzzle would start. */
  inTurnReactionFree(): boolean;
  /** A call of this kind ended, done or failed, while the panels show. */
  markOutcome(kind: ToolKind, outcome: ToolPanelOutcome): void;
}): PanelState {
  let turn: Owner | null = null;
  // The current turn's calls by their feed key, with the kind each raised.
  const calls = new Map<string, ToolKind>();
  // The ring, in the order its kinds joined.
  let kinds: ToolKind[] = [];
  let held: ToolKind | null = null;
  let enabled = true;
  let standing = true;
  let reducedMotion = false;
  let hand: Hand = "right";
  let puzzle: ToolPanelsPresentation["puzzle"] = "none";
  // The long-call timer of each running call, by its feed key.
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let last: ToolPanelsPresentation | null = null;

  function visible(): boolean {
    return enabled && standing;
  }

  function canPuzzle(): boolean {
    return visible() && deps.inTurnReactionFree();
  }

  function clearTimers(): void {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }

  function shown(): ToolPanelsPresentation | null {
    if (!visible() || kinds.length === 0) return null;
    return { kinds: [...kinds], held, reducedMotion, hand, puzzle, lookAtListener: false };
  }

  function present(): void {
    const next = shown();
    if (same(next, last)) return;
    last = next;
    deps.present(next);
  }

  function startTurn(owner: Owner | null): void {
    turn = owner;
    calls.clear();
    kinds = [];
    held = null;
    puzzle = "none";
    clearTimers();
  }

  function endTurn(): void {
    startTurn(null);
    present();
  }

  return {
    activity(activity) {
      const kind = kindOf(activity.panel);
      if (kind === null) return;
      if (activity.state === "running") {
        const key = activity.key;
        // The newest turn wins: its first call starts its own ring.
        if (activity.turn !== turn) startTurn(activity.turn);
        if (kind !== held) puzzle = "none";
        calls.set(key, kind);
        if (!kinds.includes(kind)) kinds.push(kind);
        held = kind;
        const old = timers.get(key);
        if (old !== undefined) clearTimeout(old);
        timers.set(
          key,
          setTimeout(() => {
            timers.delete(key);
            if (calls.get(key) !== held || !canPuzzle() || puzzle === "puzzled") return;
            puzzle = "puzzled";
            present();
          }, LONG_CALL_MS),
        );
        present();
        return;
      }
      if (activity.turn !== turn) return;
      const raised = calls.get(activity.key);
      if (raised === undefined) return;
      calls.delete(activity.key);
      const timer = timers.get(activity.key);
      if (timer !== undefined) {
        clearTimeout(timer);
        timers.delete(activity.key);
      }
      if (activity.state === "failed") {
        if (raised === held && canPuzzle()) puzzle = "puzzled";
      } else if (raised === held && puzzle === "puzzled") {
        puzzle = "solved";
      }
      present();
      if (shown() !== null) deps.markOutcome(raised, activity.state);
    },

    speechOwed() {
      puzzle = "none";
      if (held === null) return;
      held = null;
      present();
    },

    turnOver(owner) {
      if (owner === turn) endTurn();
    },

    sourceLost(source) {
      if (turn?.startsWith(`${source}:`)) endTurn();
    },

    setStanding(next) {
      if (standing === next) return;
      standing = next;
      if (!next) puzzle = "none";
      present();
    },

    setEnabled(next) {
      if (enabled === next) return;
      enabled = next;
      if (!next) puzzle = "none";
      present();
    },

    setReducedMotion(next) {
      if (reducedMotion === next) return;
      reducedMotion = next;
      present();
    },

    setHand(next) {
      if (hand === next) return;
      hand = next;
      present();
    },

    dispose() {
      clearTimers();
    },
  };
}
