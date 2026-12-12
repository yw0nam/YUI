/** The tool panels of a turn: which kinds ring, which one she holds, and what renderer and label show. */
import type { ToolKind, ToolPanel } from "../../../contract";
import type { Owner, ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { Hand, ToolPanelsPresentation } from "../../../renderer";

/** Stands in for a call that carries no panel kind. */
const TERMINAL: ToolKind = "terminal";

export interface PanelState {
  /** A running, done or failed of a tool call, as the turn feed reports it. */
  activity(activity: ToolActivity): void;
  /** Speech started: she puts the panel in hand back. */
  speaking(): void;
  /** A turn ended; its panels go when it is the current turn. */
  turnOver(owner: Owner): void;
  /** A source went away; its turn's panels go. */
  sourceLost(source: string): void;
  setStanding(standing: boolean): void;
  setEnabled(enabled: boolean): void;
  setReducedMotion(reducedMotion: boolean): void;
  /** Her dominant hand, which the renderer adopts when the next ring opens. */
  setHand(hand: Hand): void;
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
    a.kinds.length === b.kinds.length &&
    a.kinds.every((kind, i) => kind === b.kinds[i]) &&
    a.failed.length === b.failed.length &&
    a.failed.every((kind, i) => kind === b.failed[i])
  );
}

export function createPanelState(deps: {
  present(presentation: ToolPanelsPresentation | null): void;
}): PanelState {
  let turn: Owner | null = null;
  // The current turn's calls by their feed key, with the kind each raised.
  const calls = new Map<string, ToolKind>();
  // The ring, in the order its kinds joined.
  let kinds: ToolKind[] = [];
  let held: ToolKind | null = null;
  let failed: ToolKind[] = [];
  let enabled = true;
  let standing = true;
  let reducedMotion = false;
  let hand: Hand = "right";
  let last: ToolPanelsPresentation | null = null;

  function shown(): ToolPanelsPresentation | null {
    if (!enabled || !standing || kinds.length === 0) return null;
    return { kinds: [...kinds], held, failed: [...failed], reducedMotion, hand };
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
    failed = [];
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
        // The newest turn wins: its first call starts its own ring.
        if (activity.turn !== turn) startTurn(activity.turn);
        calls.set(activity.key, kind);
        if (!kinds.includes(kind)) kinds.push(kind);
        held = kind;
        failed = failed.filter((marked) => marked !== kind);
        present();
        return;
      }
      if (activity.turn !== turn) return;
      const raised = calls.get(activity.key);
      if (raised === undefined) return;
      calls.delete(activity.key);
      if (activity.state === "failed" && !failed.includes(raised)) failed.push(raised);
      present();
    },

    speaking() {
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
      present();
    },

    setEnabled(next) {
      if (enabled === next) return;
      enabled = next;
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
  };
}
