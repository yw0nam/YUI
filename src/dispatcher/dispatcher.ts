/**
 * Dispatcher — the single router that enforces the firing≠judgment boundary.
 *
 * Flow:
 *  1. event_bus.pop() → classify → tier.
 *  2. guardrails.arrive — user_input passes with dnd_override=true; a debounce hit drops.
 *  3. conflict resolution: user.text_submitted arrives → abort in-flight backend; the aborted
 *     turn's members and the swept bus candidates return to the waiting list, and every waiting
 *     entry that does not expire on user activity rides the user's turn with the buffered signals,
 *     except in a Focus or while a Focus end waits for its retry.
 *  4. Routing:
 *     · tier1 (drag/window/tap/pat reactions, avatar.* gait cues, user.fall_land) → local
 *       handling (no backend).
 *     · tier2 user turns → backend_caller at once; signals.* fire if admissible now, else their
 *       groups return to the buffers; every other self-started candidate joins the waiting list.
 *
 * Single in-flight backend call. release() runs at the end of every pump tick and in a call's
 * finally: at a free slot it takes every admissible waiting entry (not held by do-not-disturb,
 * the proactive gap, absence or the hourly cap) and the drained batched signal groups as one turn.
 * With the turn gate on, a call first waits for the cross-window turn lock, which stays held until
 * the call has ended and its playback is done; the hourly slot is spent once the lock grants.
 *
 * state: booting → (start) → running → (stop) → stopped. degraded is entered when
 *   the backend call fails DEGRADED_FAILURE_THRESHOLD times in a row — during it, tier2
 *   (non-user) is dropped as degraded_drop, while user-initiated (dnd_override) turns keep
 *   going out to backend_caller without a gate (judgment belongs to the backend). A single
 *   successful call immediately returns to running and resets the consecutive-failure counter.
 * observable: queue() / waiting() / recentDrops(n) / inFlight().
 */

import type { PeekConfig } from "../config/validators/avatar/types";
import type { BodyState, Posture, SignalGroup } from "../contract";
import type { CandidateOutcome, CandidateReason } from "../io/chat/record/turn-record-log";
import type { Logger, LogLevel } from "../logger";
import { createLogger } from "../logger";
import type { Renderer } from "../renderer";
import type {
  BackendCaller,
  TurnErrorDetail,
  TurnFailure,
  TurnOutcome,
} from "./backend/backend-caller";
import type { CandidateRecorder } from "./backend/candidate-recorder";
import { userTextOf } from "./backend/context-builder";
import { type AddressedChain, stampExchangeUsed } from "./core/addressed-chain";
import { createAdmission } from "./core/admission";
import {
  classify,
  isAddressedEvent,
  isSignalsEvent,
  isUserActivity,
  sendIdOf,
  type UserTurnSource,
  userTurnSourceOf,
} from "./core/classify";
import type { BusEnvelope, EventBus } from "./core/event-bus";
import { createFocusQueue, isClosingTurn } from "./core/focus-queue";
import type { Guardrails } from "./core/guardrails";
import type { ProactivePacer } from "./core/proactive-pacer";
import { createReminderRetry, isRequestedReminder } from "./core/requested-reminder";
import { resolveTriggerFamily, type WaitClass } from "./core/trigger-family";
import type { TurnGate } from "./core/turn-gate";
import { createWaitingList, type WaitingEntry } from "./core/waiting-list";
import {
  addressedIn,
  groupsOf,
  groupsToPutBack,
  isReminderTurn,
  planRelease,
  restoreEnvelope,
  urgentCatchupOf,
  withoutSaid,
  withoutSignals,
  withWaited,
} from "./core/waiting-release";
import { createGestureReactedPairer } from "./tier1/gesture-reacted";
import { createTier1Render } from "./tier1/render";
import type { Turn, TurnLog } from "./turn/turn";

const baseLog = createLogger("dispatcher");

export interface DispatcherDeps {
  bus: EventBus;
  renderer: Pick<
    Renderer,
    | "applyDirective"
    | "setPerchTarget"
    | "setPeekTarget"
    | "playMotion"
    | "getCurrentMotion"
    | "cutArmchair"
  >;
  peekConfig: () => PeekConfig;
  peek?: { enter(): Promise<void>; exit(): Promise<void> };
  backendCaller: BackendCaller;
  /** Guardrails — debounce at arrival, the hourly cap at admission (pure). */
  guardrails: Guardrails;
  /** Turn identity + admission ledger. The dispatcher begins/settles turns on it and reads busy state from it. */
  turnLog: TurnLog;
  /** Whether the speech pipeline still owes audio — speech the backend started on its own included. */
  hasOutstandingSpeech: () => boolean;
  /** Whether self-fired turns should hold in the waiting queue while another sequence owns the stage (launch Entrance); user-initiated turns bypass it. */
  isDeferringProactive?: () => boolean;
  /**
   * Global proactive gap. Every turn start anchors its window; a candidate from a paced source
   * (see FAMILY_RULES) waits while it holds.
   */
  pacer?: Pick<ProactivePacer, "isHolding" | "noteTurnStart">;
  /** Whether do-not-disturb is on: holds every self-fired trigger in the waiting list and at the lock wait, and drops a fall she started herself. */
  isDndOn?: () => boolean;
  /** Whether a Focus the user started runs: a user turn then leaves the waiting entries and signal groups in place. */
  isFocusOn?: () => boolean;
  /** Whether the break of the Focus started at this time is running; once it is not, its closing turn is dropped. */
  isFocusBreakOf?: (focusStartedAt: number) => boolean;
  /** Whether a Rest or Focus the user started runs: the question at a break's end is then dropped. */
  isRestOn?: () => boolean;
  /** Whether she is suspended (away or locked): a queued Focus end and a requested reminder wait for her return. */
  isSuspended?: () => boolean;
  /** Whether the user is present; absent counts as present. Gesture reactions and addressed lines do not wait for it. */
  isPresent?: () => boolean;
  /** Takes the deliverable batched signal groups out of their buffer. */
  drainSignals?: () => SignalGroup[];
  /** Takes the deliverable urgent signal groups out of their buffer for a Focus end turn. */
  drainUrgentSignals?: () => SignalGroup[];
  /** Returns an envelope's signal groups to their buffers. */
  restoreSignals?: (env: BusEnvelope) => void;
  /** A turn ended ok, reported with its trigger envelope. */
  onTurnSpoken?: (env: BusEnvelope) => void;
  /** Whether an envelope may still be sent now; noticing withdraws a waiting reason that may not. */
  maySend?: (env: BusEnvelope) => boolean;
  /** Candidate-record sink — one line per self-started candidate when it ended. */
  candidates?: CandidateRecorder;
  /**
   * Report a backend call failure of a user-initiated turn (user.text_submitted /
   * user.voice_segment_ready) along with its source (which trigger it was) —
   * superseded_by_user is excluded since it is not an error. detail rides when the backend
   * answered the call with an HTTP error (status + bare server message).
   * main.ts wires this to the UI error surface (showInputError / the status label's voice segment).
   * proactive/schedule turn failures are only logged and never surface here (silent by design).
   */
  onUserTurnFailed?: (
    reason: Exclude<TurnFailure, "superseded_by_user">,
    source: UserTurnSource,
    detail?: TurnErrorDetail,
  ) => void;
  /**
   * A backend call of any turn settled in a failure, reported with the turn it belonged to.
   * superseded_by_user returns early and never reaches this.
   */
  onTurnFailed?: (turn: Turn, reason: TurnFailure) => void;
  /** Cross-window turn lock: taken before a turn's backend call, released once the pipeline is idle again. */
  turnGate?: TurnGate;
  /** The dispatcher admitted a trigger: the turn it opened, reported before its backend call starts. */
  onTurnAdmitted?: (turn: Turn) => void;
  /** Every drop the dispatcher records, with its reason: a trigger held back or superseded before its backend call, or a backend call that failed. */
  onTurnDropped?: (env: BusEnvelope, reason: DropRecord["reason"]) => void;
  /** The chain cap on addressed turns: an over-cap fire drops at the routing gate or at release, an admitted one counts. */
  addressedChain: AddressedChain;
  /** A turn is over — the over edge, or the next begin displacing it — with the facts the `turn` log line holds. */
  onTurnClosed?: (turn: {
    id: number;
    outcome: TurnOutcome;
    spokeText: boolean;
    /** The unified chat window's send id when the turn answered a routed message. */
    sendId?: string;
    userText?: string;
  }) => void;
  /** Structured logging (defaults to the dispatcher namespace logger). */
  logger?: Logger;
}

type DispatcherState = "booting" | "running" | "degraded" | "stopped";

/** recent_drops entry. */
export interface DropRecord {
  seq_id?: number;
  event_name: string;
  reason:
    | TurnFailure
    | "guardrail_drop"
    | "degraded_drop"
    | "addressed_cap"
    | "waiting_evicted"
    | "waiting_expired";
  ts: number;
}

/** drop reason → log severity. Record forces a missing key to be a compile error. */
export const DROP_SEVERITY: Record<DropRecord["reason"], LogLevel> = {
  guardrail_drop: "info",
  not_configured: "warn",
  parse_error: "warn",
  network_drop: "warn",
  network_stall: "warn",
  http_4xx_drop: "error",
  superseded_by_user: "info",
  skill_too_large: "warn",
  degraded_drop: "warn",
  addressed_cap: "info",
  waiting_evicted: "info",
  waiting_expired: "info",
};

/** in_flight_backend_call. */
interface InFlightInfo {
  trigger: BusEnvelope;
  started_at: number;
}

export interface Dispatcher {
  state(): DispatcherState;
  /** Subscribe to sources + start the processing loop (booting → running). */
  start(): void;
  /** Stop the processing loop + abort in-flight → stopped. */
  stop(): void;
  /** Snapshot of the waiting list + unprocessed bus items. */
  queue(): BusEnvelope[];
  /** The waiting entries in rank order. */
  waiting(): { id: string; env: BusEnvelope; cls: WaitClass }[];
  /** Withdraw matching entries still on the waiting list. */
  withdrawWaiting(matches: (env: BusEnvelope) => boolean): void;
  /** Whether a turn for this envelope could start in this window's slot now. */
  canStart(env: BusEnvelope): boolean;
  /** Most recent n drops (reason included). */
  recentDrops(n?: number): DropRecord[];
  /** In-progress backend call (null if none). */
  inFlight(): InFlightInfo | null;
  /** Current physical posture. `standing` is the free state. */
  getPosture(): Posture;
  /** Current posture with the wall-clock stamp of its change. */
  getBodyState(): BodyState;
  /** The avatar relocated on its own initiative (move_to) — restamps posture to standing/now. */
  noteAvatarMoved(): void;
  /** A posture change, from any place that sets it; returns an unsubscribe fn. */
  onPosture(listener: (posture: Posture) => void): () => void;
  /** Abort the in-progress call (client-only) and end the on-activity waiting entries, as any user activity does. Does not sweep the bus or touch tier1. `keepWaiting` leaves the Focus queue and the waiting list in place and puts back only a turn that has not spoken. */
  cancel(opts?: { keepWaiting?: boolean }): void;
  /** Subscribe to busy (= in-flight presence) transitions. Runs only at the idle⟷busy boundary; returns an unsubscribe fn. */
  subscribeBusy(cb: (busy: boolean) => void): () => void;
  /** Whether the pipeline is busy — in-flight call OR speech still playing. Separate from subscribeBusy (in-flight-only). */
  isPipelineBusy(): boolean;
  /** Subscribe to pipeline-busy transitions (in-flight OR speaking). Fires only at the idle⟷busy boundary; returns an unsubscribe fn. */
  subscribePipelineBusy(cb: (busy: boolean) => void): () => void;
}

const DEFAULT_PUMP_MS = 16;
const MAX_DROP_RECORDS = 50;
/** Consecutive backend call failure count — degraded is entered on reaching it. */
const DEGRADED_FAILURE_THRESHOLD = 3;

export function createDispatcher(deps: DispatcherDeps): Dispatcher {
  const { bus, renderer, backendCaller, guardrails } = deps;
  const log = deps.logger ?? baseLog;

  let state: DispatcherState = "booting";
  let timer: ReturnType<typeof setInterval> | null = null;

  // Single in-flight backend call; its members are the waiting entries it carries.
  let inFlight: {
    trigger: BusEnvelope;
    members: WaitingEntry[];
    focus?: BusEnvelope;
    started_at: number;
    abort: AbortController;
  } | null = null;
  const focusQueue = createFocusQueue({
    isBreakOf: deps.isFocusBreakOf,
    isRestOn: deps.isRestOn,
  });
  const reminderRetry = createReminderRetry();
  const list = createWaitingList();
  const drops: DropRecord[] = [];
  /** The turn whose summary line has not been emitted yet. */
  let openTurn: {
    id: number;
    trigger: string;
    started_at: number;
    outcome: TurnOutcome | null;
    sendId: string | undefined;
    userText: string | undefined;
  } | null = null;
  // A turn passed the gate; cleared when the pipeline goes idle.
  let gateHeld = false;
  // Consecutive backend call failure counter — superseded_by_user does not count as a failure.
  let consecutiveFailures = 0;
  const tier1 = createTier1Render({
    renderer,
    peekConfig: deps.peekConfig,
    peek: deps.peek,
    log,
  });
  const gestureReacted = createGestureReactedPairer();

  const busySubscribers = new Set<(busy: boolean) => void>();

  /** Pipeline-busy = the ledger has a live turn (in flight, or settled with audio still owed). */
  function currentPipelineBusy(): boolean {
    return !deps.turnLog.isOver();
  }

  /**
   * Emit the open turn's summary line, once. Must run before turnLog.begin() retires the
   * turn — `spoke`/`spoke_text` are read from the ledger, and begin() resets them.
   */
  function closeTurn(): void {
    if (!openTurn) return;
    const outcome = openTurn.outcome ?? "superseded_by_user";
    const spokeText = deps.turnLog.didSpeakText();
    log.info("turn", {
      id: openTurn.id,
      trigger: openTurn.trigger,
      // A turn still open when the next one begins was displaced; the only way its call had not
      // yet resolved is an abort.
      outcome,
      duration_ms: Date.now() - openTurn.started_at,
      spoke: deps.turnLog.didOweAudio(),
      spoke_text: spokeText,
    });
    const closed = {
      id: openTurn.id,
      outcome,
      spokeText,
      ...(openTurn.sendId ? { sendId: openTurn.sendId } : {}),
      ...(openTurn.userText !== undefined ? { userText: openTurn.userText } : {}),
    };
    openTurn = null;
    try {
      deps.onTurnClosed?.(closed);
    } catch (err) {
      log.warn("turn_hook_failed", { error: String(err) });
    }
  }

  // Close the turn line at the over⟷live boundary — covers a turn that settles and finishes
  // owing audio without being displaced by the next begin() (see startBackendCall for that case).
  deps.turnLog.subscribe((over) => {
    if (over) closeTurn();
  });

  /** Single path for state transitions: assign + state_change log. */
  function setState(next: DispatcherState): void {
    if (next === state) return;
    const from = state;
    state = next;
    log.info("state_change", { from, to: next });
  }

  /** Single path for in-flight assignment: notify subscribers only at the idle⟷busy boundary (null↔non-null). */
  function setInFlight(next: typeof inFlight): void {
    const wasBusy = inFlight !== null;
    inFlight = next;
    const isBusy = inFlight !== null;
    if (wasBusy === isBusy) return;
    for (const cb of busySubscribers) cb(isBusy);
  }

  function recordDrop(env: BusEnvelope, reason: DropRecord["reason"]): void {
    drops.push({ seq_id: env.seq_id, event_name: env.event_name, reason, ts: env.ts });
    if (drops.length > MAX_DROP_RECORDS) drops.shift();
    log[DROP_SEVERITY[reason]]("drop", { event_name: env.event_name, reason, seq_id: env.seq_id });
    deps.onTurnDropped?.(env, reason);
  }

  const isNoticedUrgent = (env: BusEnvelope): boolean =>
    resolveTriggerFamily(env) === "noticed_urgent";
  const maySend = (env: BusEnvelope): boolean => deps.maySend?.(env) ?? true;

  function dropUrgentNoticed(env: BusEnvelope): void {
    const reason = env.payload?.reason;
    log.warn("reason_ended", {
      ...(typeof reason === "string" && reason !== "" ? { reason } : {}),
      outcome: "dropped",
      why: "cannot start at once",
    });
  }

  /** Withdraws the waiting entries that may no longer be sent. */
  function withdrawUnsendable(): void {
    for (const { id, env } of list.take((entry) => !maySend(entry.env))) {
      deps.candidates?.end(env, "dropped", "withdrawn", id);
      recordDrop(env, "waiting_expired");
    }
  }

  function trimWaited(env: BusEnvelope): void {
    const payload = env.payload;
    if (!payload || !Array.isArray(payload.waited)) return;
    const kept = payload.waited.filter((item) => maySend(item as BusEnvelope));
    if (kept.length === payload.waited.length) return;
    const { waited: _waited, ...rest } = payload;
    env.payload = kept.length > 0 ? { ...rest, waited: kept } : rest;
  }

  const admission = createAdmission({
    guardrails,
    pacer: deps.pacer,
    isDndOn: deps.isDndOn,
    isPresent: deps.isPresent,
  });

  function restoreGroups(groups: SignalGroup[]): void {
    if (groups.length > 0) deps.restoreSignals?.(restoreEnvelope(groups, Date.now()));
  }

  /** A candidate joins the waiting list; its own signal groups go back to their buffers. */
  function enterList(env: BusEnvelope): void {
    const { env: waiting, groups } = withoutSignals(env);
    restoreGroups(groups);
    const { entry, evicted } = list.add(waiting);
    log.info("waiting_add", { id: entry.id, event_name: env.event_name, cls: entry.cls });
    // Record the arrival holds first: the new entry may be the one this add evicts.
    deps.candidates?.held(entry.id, admission.holdsOf(env));
    for (const e of evicted) {
      deps.candidates?.end(e.env, "dropped", "waiting_evicted", e.id);
      recordDrop(e.env, "waiting_evicted");
    }
  }

  function expireOnActivity(): void {
    for (const e of list.expireOnActivity()) {
      deps.candidates?.end(e.env, "expired", "activity", e.id);
      recordDrop(e.env, "waiting_expired");
    }
  }

  /** Backend call success: reset the consecutive-failure counter + return immediately if degraded. */
  function noteCallSuccess(): void {
    consecutiveFailures = 0;
    reminderRetry.succeeded();
    if (state === "degraded") setState("running");
  }

  /** Backend call failure (excluding superseded_by_user, and a requested reminder, whose retry has its own wait): enter degraded on reaching the threshold. */
  function noteCallFailure(): void {
    consecutiveFailures += 1;
    if (consecutiveFailures >= DEGRADED_FAILURE_THRESHOLD && state === "running") {
      setState("degraded");
    }
  }

  /**
   * user.text_submitted arrives → abort in-flight; its members return to the waiting list and its
   * groups to the buffers. Tier2 left in the bus is swept the same way (a user envelope among it
   * drops as superseded); tier1 is rendered immediately. The bus pops user first, so this also
   * takes trailing tier2 from the same pump.
   */
  function supersedeByUser(): void {
    if (inFlight) {
      log.info("abort", { event_name: inFlight.trigger.event_name, reason: "superseded_by_user" });
      inFlight.abort.abort();
      const spoke = deps.turnLog.didSpeakText();
      if (inFlight.focus) {
        if (spoke) focusQueue.end(inFlight.focus, true);
        else focusQueue.putBack(inFlight.focus);
      }
      list.putBack(inFlight.members);
      restoreGroups(groupsToPutBack(inFlight.trigger, spoke));
      setInFlight(null);
    }
    let env: BusEnvelope | null;
    const tier1Leftover: BusEnvelope[] = [];
    while ((env = bus.pop()) !== null) {
      const { target } = classify(env);
      if (target === "tier1") tier1Leftover.push(env);
      else if (target !== "backend_caller") continue;
      else if (userTurnSourceOf(env)) recordDrop(env, "superseded_by_user");
      else if (env.source === "focus_source") focusQueue.push(env);
      else if (isSignalsEvent(env)) deps.restoreSignals?.(env);
      else if (isNoticedUrgent(env)) dropUrgentNoticed(env);
      else if (admission.droppedByDnd(env)) continue;
      else enterList(env);
    }
    for (const t of tier1Leftover) tier1.render(t);
    gestureReacted.clear();
  }

  /** Start a tier2 backend call (occupies in-flight). On completion, release the waiting list into the slot. */
  function startBackendCall(env: BusEnvelope, members: WaitingEntry[], focus?: BusEnvelope): void {
    log.info("fire", { seq_id: env.seq_id, event_name: env.event_name, tier: 2 });
    // A retry leaves the gap where the first attempt anchored it.
    if (!focus || !focusQueue.isRetryPending()) deps.pacer?.noteTurnStart();
    const abort = new AbortController();
    const started_at = Date.now();
    setInFlight({ trigger: env, members, focus, started_at, abort });
    log.debug("backend_call", { trigger: env.event_name, seq_id: env.seq_id, started_at });
    closeTurn();
    const turn = deps.turnLog.begin(env);
    openTurn = {
      id: turn.id,
      trigger: env.event_name,
      started_at,
      outcome: null,
      sendId: sendIdOf(env),
      userText: userTextOf(env),
    };
    deps.onTurnAdmitted?.(turn);
    // Ending the members empties the in-flight list, so a later cancel or takeover finds none.
    const endMembers = (outcome: CandidateOutcome, reason?: CandidateReason): void => {
      if (focus) focusQueue.end(focus, outcome !== "dropped");
      for (const m of members) deps.candidates?.end(m.env, outcome, reason, m.id);
      members.length = 0;
    };
    const dropFailed = (outcome: TurnFailure): void => {
      // An aborted turn's cut already put back what goes back, and the ledger may name another turn by now.
      const cut = abort.signal.aborted;
      if (isReminderTurn(env) && !cut) reminderRetry.failed(Date.now());
      const left = withoutSaid(env, cut || deps.turnLog.didSpeakText());
      // signalsOf reads groups from only some tops, so the turn returns its own.
      restoreGroups(groupsOf(left));
      recordDrop(left, outcome);
    };
    // Server-side HTTP error detail, kept per call so a superseded turn's late detail
    // can never bleed into the next one.
    let errorDetail: TurnErrorDetail | undefined;
    const gate = deps.turnGate?.acquire(abort.signal) ?? Promise.resolve();
    void gate
      .then((): Promise<TurnOutcome> | TurnOutcome => {
        // An abort while the gate waited means the turn was superseded before it began.
        if (abort.signal.aborted) return "superseded_by_user";
        gateHeld = true;
        if (!maySend(env)) {
          for (const m of members) {
            if (m.env === env || !maySend(m.env)) {
              deps.candidates?.end(m.env, "dropped", "withdrawn", m.id);
            }
          }
          const kept = members.filter((m) => m.env !== env && maySend(m.env));
          members.splice(0, members.length, ...kept);
          return "dnd";
        }
        const dropped = members.filter((m) => !maySend(m.env));
        for (const m of dropped) deps.candidates?.end(m.env, "dropped", "withdrawn", m.id);
        if (dropped.length > 0) {
          members.splice(0, members.length, ...members.filter((m) => maySend(m.env)));
        }
        trimWaited(env);
        // Do-not-disturb turned on, or the Focus end went past, while the turn waited for the lock.
        if (
          (focus && focusQueue.isPast(focus, Date.now())) ||
          admission.heldByDndAny(env, members) ||
          (Boolean(focus) &&
            deps.isDndOn?.() === true &&
            (members.some((m) => admission.heldByDnd(m.env)) || groupsOf(env).length > 0))
        ) {
          return "dnd";
        }
        guardrails.spend(env);
        deps.addressedChain.count(addressedIn(env, members));
        stampExchangeUsed(env, deps.addressedChain.taken());
        return backendCaller.call(turn, abort.signal, (detail) => {
          errorDetail = detail;
        });
      })
      .then((outcome) => {
        if (openTurn?.id === turn.id) openTurn.outcome = outcome;
        if (outcome === "ok") {
          noteCallSuccess();
          deps.onTurnSpoken?.(env);
          if (!abort.signal.aborted) {
            endMembers(deps.turnLog.didSpeakText() ? "spoken" : "silent");
          }
          return;
        }
        if (outcome === "superseded_by_user") {
          // A barge-in cuts a WebSocket turn without aborting: the user stopped it.
          if (!abort.signal.aborted) {
            const spoke = deps.turnLog.didSpeakText();
            endMembers(spoke ? "spoken" : "dropped", spoke ? undefined : "stopped");
            // A reminder the user did not hear is still owed to them.
            if (!spoke) restoreGroups(groupsOf(env).filter(isRequestedReminder));
          }
          return;
        }
        if (outcome === "dnd") {
          if (focus) focusQueue.putBack(focus);
          list.putBack(members);
          restoreGroups(groupsOf(env));
          return;
        }
        const attempt = {
          outcome,
          errorAnswer: errorDetail !== undefined,
          aborted: abort.signal.aborted,
          spoke: deps.turnLog.didSpeakText() || deps.turnLog.didOweAudio(),
        };
        // The closing turn goes out again with what it carried, and the chain counts only that attempt.
        if (focus && focusQueue.retry(focus, attempt, Date.now())) {
          deps.addressedChain.count(-addressedIn(env, members));
          list.putBack(members);
          restoreGroups(groupsOf(env));
          deps.onTurnFailed?.(turn, outcome);
          return;
        }
        dropFailed(outcome);
        deps.onTurnFailed?.(turn, outcome);
        // A skill turn too large to send never reached the backend.
        if (outcome !== "skill_too_large" && !isReminderTurn(env)) noteCallFailure();
        const source = userTurnSourceOf(env);
        if (source) deps.onUserTurnFailed?.(outcome, source, errorDetail);
        if (!abort.signal.aborted) endMembers("dropped", outcome);
      })
      .catch((err) => {
        if (openTurn?.id === turn.id) openTurn.outcome = "network_drop";
        log.error("backend_call.unexpected_error", { error: String(err) });
        dropFailed("network_drop");
        deps.onTurnFailed?.(turn, "network_drop");
        if (!isReminderTurn(env)) noteCallFailure();
        const source = userTurnSourceOf(env);
        if (source) deps.onUserTurnFailed?.("network_drop", source, errorDetail);
        if (!abort.signal.aborted) endMembers("dropped", "network_drop");
      })
      .finally(() => {
        // Only while this call is still the current in-flight (an abort may have replaced it).
        // A release that starts the next call replaces the slot, keeping busy at true→true.
        if (inFlight && inFlight.trigger === env && !release(true)) setInFlight(null);
        // Settle last: a successor's begin() (if released above) already replaced the current
        // turn, so this hits the ledger's staleness guard instead of firing a spurious edge.
        deps.turnLog.settle(turn.id);
      });
  }

  /** No call in flight (or the finishing one handing its slot over), running (or degraded for a turn that may go out then), no speech owed, and not deferring proactive turns. */
  const slotFree = (replacing = false, evenDegraded = false): boolean =>
    (!inFlight || replacing) &&
    (state === "running" || (evenDegraded && state === "degraded")) &&
    !deps.hasOutstandingSpeech() &&
    deps.isDeferringProactive?.() !== true;

  /** The Focus end (unless suspended) or retry that goes ahead of a waiting candidate. */
  function focusAhead(now: number): { nextFocus?: BusEnvelope; retryPending: boolean } {
    return {
      nextFocus: deps.isSuspended?.() === true ? undefined : focusQueue.next(now),
      retryPending: focusQueue.isRetryPending(),
    };
  }

  /**
   * Sends what may go out now as one turn (see planRelease). `replacing` is the finishing call's
   * finally, whose slot the next call takes over. Buffered batched groups ride the turn a waiting
   * entry or Focus end starts; alone, the signals source sends them at a lull or the bound.
   */
  function release(replacing = false): boolean {
    const now = Date.now();
    for (const e of list.expire(now)) {
      deps.candidates?.end(e.env, "expired", "time", e.id);
      recordDrop(e.env, "waiting_expired");
    }
    for (const env of focusQueue.expire(now)) recordDrop(env, "waiting_expired");
    withdrawUnsendable();
    const dndOn = deps.isDndOn?.() === true;
    if (
      focusQueue.snapshot().length === 0 &&
      bus.snapshot().some((e) => e.source === "focus_source") &&
      !bus.snapshot().some(userTurnSourceOf)
    ) {
      let env: BusEnvelope | null;
      while ((env = bus.pop()) !== null) handle(env);
    }
    // Do-not-disturb never gates a Focus end; only away or a locked screen holds it.
    const { nextFocus } = focusAhead(now);
    // The urgent groups an unanswered retry held back leave as the urgent source sends them, gap or not.
    if (
      !nextFocus &&
      slotFree(replacing) &&
      admission.admissible(urgentCatchupOf([], now)) &&
      focusQueue.takeUnanswered()
    ) {
      const urgent = deps.drainUrgentSignals?.() ?? [];
      if (urgent.length > 0) {
        if (replacing) releaseGate();
        startBackendCall(urgentCatchupOf(urgent, now), []);
        return true;
      }
    }
    const retryPending = focusQueue.isRetryPending();
    if (!slotFree(replacing, isClosingTurn(nextFocus))) return false;
    // What waits rides the retry, so nothing else goes out before it.
    if (retryPending && !nextFocus) return false;
    const plan = planRelease({
      list,
      focus: nextFocus,
      // The gap a user turn or an earlier attempt anchored does not keep members off the closing turn.
      admissible: (env) => admission.admissible(env, isClosingTurn(nextFocus)),
      canAdmit: deps.addressedChain.canAdmit,
      exchangeMax: deps.addressedChain.max,
      groupsJoin: !dndOn,
      drain: () => deps.drainSignals?.() ?? [],
      drainUrgent: deps.drainUrgentSignals,
    });
    for (const e of plan.overCap) {
      deps.candidates?.end(e.env, "dropped", "addressed_cap", e.id);
      recordDrop(e.env, "addressed_cap");
    }
    for (const e of list.snapshot()) deps.candidates?.held(e.id, admission.holdsOf(e.env));
    if (!plan.trigger) return false;
    if (nextFocus) focusQueue.shift();
    log.info("waiting_release", {
      ids: plan.members.map((m) => m.id),
      signals: plan.groups.length,
    });
    // The next call asks for the lock again, behind any window already waiting for it.
    if (replacing) releaseGate();
    startBackendCall(plan.trigger, plan.members, nextFocus);
    return true;
  }

  function handle(env: BusEnvelope): void {
    // For a user-initiated turn (typed or voice), apply supersede before classification.
    if (userTurnSourceOf(env) !== undefined) {
      supersedeByUser();
      deps.addressedChain.reset();
    }
    if (isUserActivity(env)) expireOnActivity();

    const classified = classify(env);
    if (classified.target === "tier1") {
      // tier1 is never gated (independent of guardrails).
      gestureReacted.record(env, tier1.render(env));
      return;
    }
    if (classified.target === "backend_caller") {
      env = gestureReacted.attach(env);
      if (admission.droppedByDnd(env)) return;
      // During degraded, drop non-user (not dnd_override) tier2 before gate —
      // keep passing user-initiated turns to delegate judgment to backend.
      if (state === "degraded" && env.dnd_override !== true) {
        if (isNoticedUrgent(env)) {
          dropUrgentNoticed(env);
          return;
        }
        if (isSignalsEvent(env)) {
          deps.restoreSignals?.(env);
          return;
        }
        deps.candidates?.end(env, "dropped", "degraded_drop");
        recordDrop(env, "degraded_drop");
        return;
      }
      if (isAddressedEvent(env) && !deps.addressedChain.canAdmit()) {
        deps.candidates?.end(env, "dropped", "addressed_cap");
        recordDrop(env, "addressed_cap");
        return;
      }
      const verdict = guardrails.arrive(env);
      if (!verdict.pass) {
        deps.candidates?.end(env, "dropped", verdict.reason);
        recordDrop(env, verdict.reason);
        return;
      }
      if (userTurnSourceOf(env) !== undefined) {
        // A user turn carries the waiting entries and batched groups, unless a Focus or a pending retry keeps them.
        const kept = deps.isFocusOn?.() === true || focusQueue.isRetryPending();
        const riders = kept ? [] : list.take(() => true);
        startBackendCall(
          withWaited(env, riders, kept ? [] : (deps.drainSignals?.() ?? [])),
          riders,
        );
      } else if (env.source === "focus_source") {
        focusQueue.push(env);
      } else if (isNoticedUrgent(env)) {
        if (
          (focusQueue.snapshot().length === 0 || env.dnd_override === true) &&
          slotFree(false) &&
          admission.admissible(env)
        ) {
          startBackendCall(env, []);
        } else {
          dropUrgentNoticed(env);
        }
      } else if (!isSignalsEvent(env)) {
        if (maySend(env)) enterList(env);
        else {
          deps.candidates?.end(env, "dropped", "withdrawn");
          recordDrop(env, "waiting_expired");
        }
      } else if (
        (focusQueue.snapshot().length === 0 || env.dnd_override === true) &&
        slotFree(false, isReminderTurn(env)) &&
        admission.admissible(env) &&
        !(isReminderTurn(env) && (deps.isSuspended?.() || !reminderRetry.isDue(Date.now())))
      ) {
        startBackendCall(env, []);
      } else deps.restoreSignals?.(env);
      return;
    }
    // target === "drop": unhandled event (no-op — bus already filters unknown event_name).
  }

  function releaseGate(): void {
    if (!gateHeld) return;
    gateHeld = false;
    deps.turnGate?.release();
  }

  /**
   * pump: drain bus every tick. Runs in running and degraded; tier1 renders in both.
   * Otherwise (booting/stopped) hold pending events as no-op.
   */
  function pump(): void {
    if (state !== "running" && state !== "degraded") return;
    // Before the bus: a turn popped now asks for the lock again, behind any window already waiting.
    if (!currentPipelineBusy()) releaseGate();
    let env: BusEnvelope | null;
    while ((env = bus.pop()) !== null) {
      handle(env);
    }
    gestureReacted.clear();
    release();
  }

  return {
    state() {
      return state;
    },
    start() {
      if (state === "running") return;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      setState("running");
      timer = setInterval(pump, DEFAULT_PUMP_MS);
      // Drain once immediately (handle event pushed before first tick).
      pump();
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (inFlight) {
        inFlight.abort.abort();
        setInFlight(null);
      }
      focusQueue.clear();
      releaseGate();
      tier1.dispose();
      gestureReacted.clear();
      setState("stopped");
    },
    queue() {
      return [...focusQueue.snapshot(), ...list.snapshot().map((e) => e.env), ...bus.snapshot()];
    },
    waiting() {
      return list.snapshot().map(({ id, env, cls }) => ({ id, env, cls }));
    },
    withdrawWaiting(matches) {
      for (const { id, env } of list.take((entry) => matches(entry.env))) {
        deps.candidates?.end(env, "expired", "withdrawn", id);
        recordDrop(env, "waiting_expired");
      }
    },
    canStart(env) {
      const { nextFocus, retryPending } = focusAhead(Date.now());
      return !nextFocus && !retryPending && slotFree() && admission.admissible(env);
    },
    recentDrops(n = 10) {
      return drops.slice(-n);
    },
    inFlight() {
      return inFlight ? { trigger: inFlight.trigger, started_at: inFlight.started_at } : null;
    },
    getPosture() {
      return tier1.getBodyState().posture;
    },
    getBodyState() {
      return tier1.getBodyState();
    },
    noteAvatarMoved() {
      tier1.noteAvatarMoved();
    },
    onPosture(listener) {
      return tier1.onPosture(listener);
    },
    cancel(opts: { keepWaiting?: boolean } = {}) {
      // client-only abort: the turn's groups go back; its members return only while unspoken with keepWaiting.
      if (inFlight) {
        const spoke = deps.turnLog.didSpeakText();
        restoreGroups(groupsToPutBack(inFlight.trigger, spoke));
        log.info("abort", {
          event_name: inFlight.trigger.event_name,
          reason: "superseded_by_user",
        });
        inFlight.abort.abort();
        // A turn that already spoke ends here; only unspoken work waits for her return.
        if (opts.keepWaiting === true && !spoke) {
          list.putBack(inFlight.members);
          if (inFlight.focus) focusQueue.putBack(inFlight.focus);
        } else {
          if (inFlight.focus) focusQueue.end(inFlight.focus, spoke);
          for (const m of inFlight.members) {
            deps.candidates?.end(
              m.env,
              spoke ? "spoken" : "dropped",
              spoke ? undefined : "stopped",
              m.id,
            );
          }
        }
        setInFlight(null);
      }
      if (opts.keepWaiting === true) return;
      for (const env of focusQueue.clear()) {
        log.info("abort", { event_name: env.event_name, reason: "superseded_by_user" });
      }
      expireOnActivity();
    },
    subscribeBusy(cb) {
      busySubscribers.add(cb);
      return () => {
        busySubscribers.delete(cb);
      };
    },
    isPipelineBusy: currentPipelineBusy,
    subscribePipelineBusy(cb) {
      return deps.turnLog.subscribe((over) => cb(!over));
    },
  };
}
