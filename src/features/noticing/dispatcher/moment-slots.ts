/** The two pending slots (a window moment and a due idle cue) and what may be asked now. */

import type { IdleCue, MomentKind, WindowNow } from "./moments";

export type ReasonRows = "all" | "urgent" | "rest";

export interface ReasonAsk {
  kind: "reasons";
  moment: MomentKind;
  rows: ReasonRows;
  window: WindowNow | null;
}

export interface CueAsk {
  kind: "cue";
  cue: IdleCue;
}

export type MomentAsk = ReasonAsk;
export type Ask = ReasonAsk | CueAsk;

interface MomentSlot {
  moment: MomentKind;
  urgentAsked: boolean;
  window?: WindowNow;
}

const sameWindow = (a: WindowNow | undefined, b: WindowNow | null): boolean =>
  a !== undefined && b !== null && a.app === b.app && a.title === b.title;

export function createMomentSlots(deps: {
  canStart: { urgent: () => boolean; normal: () => boolean };
  window: () => WindowNow | null;
  askable: (rows: ReasonRows) => boolean;
}) {
  let moment: MomentSlot | null = null;
  let cue: IdleCue | null = null;
  const slots = new WeakMap<Ask, MomentSlot>();

  function takeMoment(): Ask | null {
    const slot = moment;
    if (slot === null || !deps.canStart.urgent()) return null;
    const normal = deps.canStart.normal();
    const window = deps.window();
    if (slot.urgentAsked) {
      if (!normal) return null;
      if (!sameWindow(slot.window, window) || !deps.askable("rest")) {
        moment = null;
        return null;
      }
      moment = null;
      const ask: Ask = { kind: "reasons", moment: slot.moment, rows: "rest", window };
      slots.set(ask, slot);
      return ask;
    }
    if (!normal) {
      if (!deps.askable("urgent")) {
        if (!deps.askable("all")) moment = null;
        else {
          slot.urgentAsked = true;
          slot.window = window ?? undefined;
        }
        return null;
      }
      const ask: Ask = { kind: "reasons", moment: slot.moment, rows: "urgent", window };
      slots.set(ask, slot);
      return ask;
    }
    if (window !== null && !deps.askable("all")) {
      moment = null;
      return null;
    }
    moment = null;
    const ask: Ask = { kind: "reasons", moment: slot.moment, rows: "all", window };
    slots.set(ask, slot);
    return ask;
  }

  return {
    note(next: MomentKind): void {
      moment = { moment: next, urgentAsked: false };
    },
    quiet(next: IdleCue): void {
      cue = next;
    },
    clear(): void {
      moment = null;
      cue = null;
    },
    hasPendingMoment(): boolean {
      return moment !== null;
    },
    hasPendingCue(): boolean {
      return cue !== null;
    },
    next(): Ask | null {
      const ask = takeMoment();
      if (ask !== null) return ask;
      if (cue === null || !deps.canStart.normal()) return null;
      const pending = cue;
      cue = null;
      return { kind: "cue", cue: pending };
    },
    /** Puts a taken ask back after an abort; a newer moment stays in front. */
    requeue(ask: Ask): void {
      if (ask.kind === "cue") {
        cue = cue ?? ask.cue;
        return;
      }
      const slot = slots.get(ask);
      if (slot && moment === null) moment = slot;
    },
    /** Notes an answer arrived: an urgent-only ask counts as asked, at the window it used. */
    answered(ask: Ask, window?: WindowNow): void {
      if (ask.kind !== "reasons" || ask.rows !== "urgent") return;
      const slot = slots.get(ask);
      if (!slot) return;
      slot.urgentAsked = true;
      if (window) slot.window = window;
    },
  };
}
