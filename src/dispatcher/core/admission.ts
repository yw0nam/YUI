/** Admission — which holds keep a candidate from going out now: do-not-disturb (holds or drops), the proactive gap, absence, the hourly cap. */

import type { Hold } from "../../io/chat/record/turn-record-log";
import { dndPolicyOf, isPaced, waitsForPresence } from "./classify";
import type { BusEnvelope } from "./event-bus";
import type { Guardrails } from "./guardrails";
import type { ProactivePacer } from "./proactive-pacer";
import type { WaitingEntry } from "./waiting-list";

export interface Admission {
  heldByPacer(env: BusEnvelope): boolean;
  heldByDnd(env: BusEnvelope): boolean;
  /** Do-not-disturb drops the trigger for good: it never waits and never goes out once it is off. */
  droppedByDnd(env: BusEnvelope): boolean;
  /** Do-not-disturb holds the trigger or, unless the user started it, one of its members. */
  heldByDndAny(env: BusEnvelope, members: readonly WaitingEntry[]): boolean;
  /** Every hold the candidate feels now, in the order `dnd`, `gap`, `away`, `cap`. */
  holdsOf(env: BusEnvelope): Hold[];
  /** Whether a candidate may go out once the slot is free; `pastGap` leaves the proactive gap out of it. */
  admissible(env: BusEnvelope, pastGap?: boolean): boolean;
}

export function createAdmission(deps: {
  guardrails: Pick<Guardrails, "canSpend">;
  pacer?: Pick<ProactivePacer, "isHolding">;
  isDndOn?: () => boolean;
  /** Absent counts as present. */
  isPresent?: () => boolean;
}): Admission {
  const heldByPacer = (env: BusEnvelope): boolean =>
    isPaced(env) && deps.pacer?.isHolding() === true;
  const heldByDnd = (env: BusEnvelope): boolean =>
    deps.isDndOn?.() === true && dndPolicyOf(env) === "hold";
  const droppedByDnd = (env: BusEnvelope): boolean =>
    deps.isDndOn?.() === true && dndPolicyOf(env) === "drop";
  const holdsOf = (env: BusEnvelope): Hold[] => {
    const holds: Hold[] = [];
    if (heldByDnd(env)) holds.push("dnd");
    if (heldByPacer(env)) holds.push("gap");
    if (waitsForPresence(env) && deps.isPresent?.() === false) holds.push("away");
    if (!deps.guardrails.canSpend(env)) holds.push("cap");
    return holds;
  };
  return {
    heldByPacer,
    heldByDnd,
    droppedByDnd,
    heldByDndAny: (env, members) =>
      heldByDnd(env) || (env.dnd_override !== true && members.some((m) => heldByDnd(m.env))),
    holdsOf,
    admissible: (env, pastGap = false) => holdsOf(env).every((hold) => pastGap && hold === "gap"),
  };
}
