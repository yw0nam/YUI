/**
 * signals_source — grouped `signals` ingress firing source.
 *
 * Three buffered-inbox cores share the presence, busy, and lifecycle skeleton: the
 * batched core holds `batched` groups, which leave through `drain()` (the dispatcher's release)
 * or the batch timer behind the paced busy predicate, and the urgent core delivers `urgent` groups
 * (handle now) behind the raw busy predicate with its own edge catch-up — a proactive gap never
 * holds them. The time-sensitive core sends the reminders the user asked for, whatever their
 * delivery, all that wait in one turn; only a busy pipeline or a suspended window holds them.
 * Each group routes to exactly one core, so the three kinds never share a turn the sources fire.
 * This module owns envelope validation, delivery routing, buffer caps, the lazy
 * batched-delivery timer, the held batched groups that a caller fires or releases, and the
 * origin gate: a group a plugin sent is ungated, and every other group waits on `isEnabled`.
 * Signal item contents remain opaque.
 */

import type { SignalEnvelope, SignalGroup } from "../../../contract";
import { signalsOf } from "../../../dispatcher/backend/context-builder";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import { isRequestedReminder } from "../../../dispatcher/core/requested-reminder";
import type { SignalsBatch } from "../../../io/bridge/inbox/signals-inbox";
import { onSignalsInbox } from "../../../io/bridge/inbox/signals-inbox";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import { createBufferedInboxSource, type InboxFiring } from "./buffered-inbox-source";

const log = createLogger("signals-source");

const BUFFER_CAP = 5;
const LABEL_MAX = 120;
const BATCH_INTERVAL_MS = 5 * 60_000;

interface SignalsSourceDeps {
  bus: Pick<EventBus, "push">;
  present_max_idle_ms: number;
  isEnabled: () => boolean;
  onInbox?: (cb: (p: SignalsBatch) => void, deps?: { listen?: OsEventListen }) => () => void;
  listen?: OsEventListen;
  /** Called with every parsed group before routing, buffered or not. */
  onArrival?: (group: SignalGroup) => void;
  /** Called when a newly deliverable Thread group arrives or updates and nothing beside it leaves alone. */
  onNews?: () => void;
  /** Whether noticing takes over Thread groups for the decision model. */
  takesOver?: () => boolean;
  now?: () => number;
  /** Paced busy predicate for the batch timer — the proactive gap reads as busy. */
  isPipelineBusy?: () => boolean;
  /** Raw busy predicate for urgent groups — the proactive gap does not reach them. */
  isUrgentPipelineBusy?: () => boolean;
  subscribeUrgentPipelineBusy?: (cb: (busy: boolean) => void) => () => void;
  /** Busy predicate for requested reminders — only the pipeline and a suspended window reach them. */
  isTimeSensitivePipelineBusy?: () => boolean;
  subscribeTimeSensitivePipelineBusy?: (cb: (busy: boolean) => void) => () => void;
}

export interface SignalsSource {
  start(): Promise<void>;
  stop(): void;
  drain(): SignalGroup[];
  drainUrgent(): SignalGroup[];
  /** The groups in every buffer: requested reminders, then urgent, then batched; removes nothing. */
  peek(): SignalGroup[];
  restore(env: BusEnvelope): void;
  /** Routes a client-built group like an inbox arrival, without `onArrival`. */
  offer(group: SignalGroup): void;
  /** Removes the buffered batched group with this event id and event type. */
  withdraw(eventId: string, eventType: string): void;
  /** Keeps the batched group with this event id out of every delivery until `release` or `fireHeld`. */
  hold(eventId: string): void;
  /** Lifts the hold; the group joins the next drain or timer firing. */
  release(eventId: string): void;
  /** Sends every buffered batched group with these event ids as one ungated turn, without lifting the holds; true when pushed. byUser marks the envelope dnd_override: a user-started fire passes do-not-disturb. */
  fireHeld(eventIds: readonly string[], byUser?: boolean): boolean;
  /** Whether the buffered batched groups may leave alone now. */
  mayLeaveAlone(): boolean;
}

/** The core a group belongs to: its delivery class, unless the user asked for it. */
type Lane = SignalEnvelope["delivery"] | "time-sensitive";

const laneOf = (group: SignalGroup): Lane =>
  isRequestedReminder(group) ? "time-sensitive" : group.envelope.delivery;

type BufferedGroup = { sequence: number; group: SignalGroup };

function cutLabel(envelope: SignalEnvelope): SignalEnvelope {
  const { label } = envelope;
  return label !== undefined && [...label].length > LABEL_MAX
    ? { ...envelope, label: `${[...label].slice(0, LABEL_MAX - 1).join("")}…` }
    : envelope;
}

function validEnvelope(value: unknown): value is SignalEnvelope {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const envelope = value as Record<string, unknown>;
  return (
    typeof envelope.source === "string" &&
    envelope.source.length > 0 &&
    typeof envelope.event_type === "string" &&
    envelope.event_type.length > 0 &&
    (envelope.delivery === "batched" || envelope.delivery === "urgent") &&
    (envelope.interruption_level === undefined ||
      envelope.interruption_level === "time-sensitive") &&
    (envelope.label === undefined || typeof envelope.label === "string") &&
    typeof envelope.event_id === "string" &&
    envelope.event_id.length > 0 &&
    typeof envelope.occurred_at === "number" &&
    Number.isFinite(envelope.occurred_at) &&
    Math.abs(envelope.occurred_at) <= 8.64e15
  );
}

/** The sending plugin's id, when the batch names one. */
function pluginOf(raw: SignalsBatch): string | undefined {
  const plugin = (raw as unknown as { plugin?: unknown } | null | undefined)?.plugin;
  return typeof plugin === "string" && plugin.length > 0 ? plugin : undefined;
}

export function createSignalsSource(deps: SignalsSourceDeps): SignalsSource {
  const batchBuffer: BufferedGroup[] = [];
  const urgentBuffer: BufferedGroup[] = [];
  const reminderBuffer: BufferedGroup[] = [];
  const buffers: Record<Lane, BufferedGroup[]> = {
    "time-sensitive": reminderBuffer,
    urgent: urgentBuffer,
    batched: batchBuffer,
  };
  let nextSequence = 0;
  let frontSequence = 0;
  let batchTimer: ReturnType<typeof setTimeout> | undefined;
  const heldIds = new Set<string>();
  const now = deps.now ?? Date.now;

  // Thread and HTTP groups carry no plugin; External signals gates them.
  const gated = (group: SignalGroup): boolean => group.plugin === undefined;
  const passesGate = (group: SignalGroup): boolean => !gated(group) || deps.isEnabled();
  // Thread reactions name groups by event id and never reach a plugin's group.
  const threadMatch = (group: SignalGroup, eventIds: ReadonlySet<string>): boolean =>
    gated(group) && eventIds.has(group.envelope.event_id);
  // A fired group the dispatcher hands back is ordinary; a newer group of its Thread is held again.
  const unheld = new WeakSet<SignalGroup>();
  const isHeld = (group: SignalGroup): boolean => threadMatch(group, heldIds) && !unheld.has(group);
  const batchMayLeave = ({ group }: BufferedGroup): boolean => !isHeld(group) && passesGate(group);
  const mayLeave = ({ group }: BufferedGroup): boolean => passesGate(group);
  const sameGroup = (a: SignalGroup, b: SignalGroup): boolean =>
    a.envelope.event_id === b.envelope.event_id && a.plugin === b.plugin;
  const isThreadGroup = (group: SignalGroup): boolean =>
    gated(group) &&
    group.envelope.event_id.startsWith("thread:") &&
    group.envelope.event_type.startsWith("thread.");
  const mayLeaveAlone = (): boolean => {
    if (deps.takesOver?.() !== true) return true;
    return deliverable().some((group) => !isThreadGroup(group));
  };
  const holdsGroup = (buffer: BufferedGroup[], group: SignalGroup): boolean =>
    buffer.some((entry) => sameGroup(entry.group, group));
  const deliverable = (): SignalGroup[] =>
    batchBuffer.filter(batchMayLeave).map(({ group }) => group);
  const deliverableIn = (buffer: BufferedGroup[]): SignalGroup[] =>
    buffer.filter(mayLeave).map(({ group }) => group);
  const carriedBy = (firing: InboxFiring): SignalGroup[] => firing.payload.signals as SignalGroup[];

  function clearBatchTimer(): void {
    if (batchTimer !== undefined) clearTimeout(batchTimer);
    batchTimer = undefined;
  }

  function keep(buffer: BufferedGroup[], kept: (entry: BufferedGroup) => boolean): void {
    buffer.splice(0, buffer.length, ...buffer.filter(kept));
    if (deliverable().length === 0) clearBatchTimer();
  }

  function removeGroups(buffer: BufferedGroup[], carried: readonly SignalGroup[]): void {
    const gone = new Set(carried);
    keep(buffer, ({ group }) => !gone.has(group));
  }

  /** While off, drops the gated groups of every buffer; a held batched group stays. */
  function purge(): void {
    if (deps.isEnabled()) return;
    keep(reminderBuffer, ({ group }) => !gated(group));
    keep(urgentBuffer, ({ group }) => !gated(group));
    keep(batchBuffer, ({ group }) => !gated(group) || isHeld(group));
  }

  function appendCapped(buffer: BufferedGroup[], group: SignalGroup): void {
    const same = buffer.find((entry) => sameGroup(entry.group, group));
    if (same) {
      same.group = group;
      return;
    }
    buffer.push({ sequence: nextSequence++, group });
    if (buffer.length > BUFFER_CAP) buffer.shift();
  }

  function parse(raw: SignalsBatch): SignalGroup | undefined {
    if (!Array.isArray((raw as unknown as { signals?: unknown })?.signals)) {
      log.debug("inbox_malformed", { degrade: true });
      return undefined;
    }
    const envelope = raw.envelope;
    if (!validEnvelope(envelope)) {
      log.warn("envelope_invalid", { dropped_items: raw.signals.length });
      return undefined;
    }
    const plugin = pluginOf(raw);
    return { envelope: cutLabel(envelope), items: raw.signals, ...(plugin ? { plugin } : {}) };
  }

  // One inbox subscription feeds every core: each arrival is parsed once, then routed to the
  // core of its lane. The subscription lives while any core holds a sink and is released when
  // the last one lets go (restart re-subscribes).
  type InboxSink = { lane: Lane; sink: (group: SignalGroup) => void };
  const sinks: InboxSink[] = [];
  let unlistenInbox: (() => void) | undefined;

  function handleArrival(raw: SignalsBatch): void {
    // A gated arrival while off is dropped before envelope validation (no warning).
    if (pluginOf(raw) === undefined && !deps.isEnabled()) return;
    const group = parse(raw);
    if (group === undefined) return;
    deps.onArrival?.(group);
    route(group);
  }

  function route(group: SignalGroup): void {
    const lane = laneOf(group);
    const sink = sinks.find((entry) => entry.lane === lane)?.sink;
    if (sink === undefined) return;
    // A newer state replaces the same source's group waiting in another buffer.
    for (const buffer of Object.values(buffers)) {
      if (buffer !== buffers[lane]) keep(buffer, (entry) => !sameGroup(entry.group, group));
    }
    sink(group);
  }

  function offer(group: SignalGroup): void {
    if (!passesGate(group)) return;
    route({ ...group, envelope: cutLabel(group.envelope) });
  }

  function inboxFor(lane: Lane) {
    return (cb: (group: SignalGroup) => void): (() => void) => {
      const entry: InboxSink = { lane, sink: cb };
      sinks.push(entry);
      if (unlistenInbox === undefined) {
        unlistenInbox = (deps.onInbox ?? onSignalsInbox)(handleArrival, { listen: deps.listen });
      }
      return () => {
        const at = sinks.indexOf(entry);
        if (at >= 0) sinks.splice(at, 1);
        if (sinks.length === 0 && unlistenInbox !== undefined) {
          unlistenInbox();
          unlistenInbox = undefined;
        }
      };
    };
  }

  function buildUrgentDelivery(group: SignalGroup): InboxFiring {
    return { event_name: "signals.urgent", payload: { signals: [group] } };
  }

  function armBatchTimer(): void {
    if (batchTimer !== undefined || batchBuffer.length === 0) return;
    batchTimer = setTimeout(() => {
      batchTimer = undefined;
      const signals = deliverable();
      if (signals.length === 0) return;
      if (!mayLeaveAlone()) {
        armBatchTimer();
        return;
      }
      const firing: InboxFiring = { event_name: "signals.batch", payload: { signals } };
      if (core.fireIfEligible(firing)) removeGroups(batchBuffer, signals);
    }, BATCH_INTERVAL_MS);
  }

  function bufferAdd(group: SignalGroup): void {
    const wasEmpty = deliverable().length === 0;
    const previous = batchBuffer.find((item) => sameGroup(item.group, group))?.group;
    appendCapped(batchBuffer, group);
    if (wasEmpty) armBatchTimer();
    if (!isThreadGroup(group) || mayLeaveAlone()) return;
    const entry = batchBuffer.find((item) => sameGroup(item.group, group));
    if (!entry || !batchMayLeave(entry)) return;
    if (previous === undefined) {
      deps.onNews?.();
      return;
    }
    if (
      previous.envelope.event_type !== group.envelope.event_type ||
      previous.envelope.occurred_at !== group.envelope.occurred_at
    ) {
      deps.onNews?.();
    }
  }

  function drain(): SignalGroup[] {
    const groups = deliverable();
    removeGroups(batchBuffer, groups);
    return groups;
  }

  function drainUrgent(): SignalGroup[] {
    const groups = deliverableIn(urgentBuffer);
    removeGroups(urgentBuffer, groups);
    return groups;
  }

  function peek(): SignalGroup[] {
    return [...reminderBuffer, ...urgentBuffer, ...batchBuffer].map(({ group }) => group);
  }

  function withdraw(eventId: string, eventType: string): void {
    const at = batchBuffer.findIndex(
      ({ group }) =>
        threadMatch(group, new Set([eventId])) && group.envelope.event_type === eventType,
    );
    if (at < 0) return;
    batchBuffer.splice(at, 1);
    if (batchBuffer.length === 0) clearBatchTimer();
  }

  function release(eventId: string): void {
    heldIds.delete(eventId);
    armBatchTimer();
  }

  // Ungated: the reaction that fires it already waited for an idle pipeline.
  function fireHeld(eventIds: readonly string[], byUser = false): boolean {
    const ids = new Set(eventIds);
    const fired = batchBuffer
      .filter(({ group }) => threadMatch(group, ids))
      .map(({ group }) => group);
    if (!deps.isEnabled() || fired.length === 0) return false;
    // os_event_watcher is unpaced, so the proactive gap does not hold it; a drop (its guardrail debounce too) returns the groups through restoreSignals.
    const pushed = deps.bus.push({
      source: "os_event_watcher",
      event_name: "signals.batch",
      ts: now(),
      payload: { signals: fired },
      ...(byUser ? { dnd_override: true } : {}),
    });
    if (!pushed) return false;
    removeGroups(batchBuffer, fired);
    log.info("fire_held", { event_ids: [...ids] });
    return true;
  }

  // Restored groups go ahead of buffered ones; a same-id group already buffered, in any buffer, wins.
  function restore(env: BusEnvelope): void {
    const groups = signalsOf(env)?.filter(passesGate);
    if (!groups?.length) return;
    const batchWasEmpty = batchBuffer.length === 0;
    frontSequence -= groups.length;
    let sequence = frontSequence;
    for (const group of groups) {
      const buffer = buffers[laneOf(group)];
      const restoredSequence = sequence++;
      if (Object.values(buffers).some((held) => holdsGroup(held, group))) continue;
      buffer.push({ sequence: restoredSequence, group });
      unheld.add(group);
      buffer.sort((left, right) => left.sequence - right.sequence);
      if (buffer.length > BUFFER_CAP) buffer.shift();
    }
    if (batchWasEmpty) armBatchTimer();
  }

  // appendCapped appends in arrival order — the buffer needs no sort.
  const catchupFrom = (buffer: BufferedGroup[], event_name: string) => ({
    nothingLeaves: () => !buffer.some(mayLeave),
    build: (): InboxFiring => ({ event_name, payload: { signals: deliverableIn(buffer) } }),
    removeCarried: (fired: InboxFiring) => removeGroups(buffer, carriedBy(fired)),
  });

  const urgentCore = createBufferedInboxSource<SignalGroup>({
    bus: deps.bus,
    present_max_idle_ms: deps.present_max_idle_ms,
    onInbox: inboxFor("urgent"),
    listen: deps.listen,
    now: deps.now,
    isPipelineBusy: deps.isUrgentPipelineBusy,
    subscribePipelineBusy: deps.subscribeUrgentPipelineBusy,
    log,
    parse: (group) => group,
    buildLive: buildUrgentDelivery,
    busSource: "urgent_signal_source",
    bufferAdd: (group) => appendCapped(urgentBuffer, group),
    catchup: catchupFrom(urgentBuffer, "signals.urgent_catchup"),
  });

  const reminderCore = createBufferedInboxSource<SignalGroup>({
    bus: deps.bus,
    present_max_idle_ms: deps.present_max_idle_ms,
    onInbox: inboxFor("time-sensitive"),
    listen: deps.listen,
    now: deps.now,
    isPipelineBusy: deps.isTimeSensitivePipelineBusy,
    subscribePipelineBusy: deps.subscribeTimeSensitivePipelineBusy,
    log,
    parse: (group) => group,
    timeSensitive: true,
    busSource: "urgent_signal_source",
    bufferAdd: (group) => appendCapped(reminderBuffer, group),
    catchup: catchupFrom(reminderBuffer, "signals.time_sensitive"),
  });

  const core = createBufferedInboxSource<SignalGroup>({
    bus: deps.bus,
    present_max_idle_ms: deps.present_max_idle_ms,
    onInbox: inboxFor("batched"),
    listen: deps.listen,
    now: deps.now,
    isPipelineBusy: deps.isPipelineBusy,
    log,
    parse: (group) => group,
    bufferAdd,
    // One purge covers every buffer; passesGate keeps a gated group in until it runs.
    onTick: purge,
  });

  async function start(): Promise<void> {
    await core.start();
    // Reminders subscribe first, so they take the free slot before an urgent catch-up.
    await Promise.all([reminderCore.start(), urgentCore.start()]);
    armBatchTimer();
  }

  function stop(): void {
    core.stop();
    reminderCore.stop();
    urgentCore.stop();
    clearBatchTimer();
  }

  return {
    start,
    stop,
    drain,
    drainUrgent,
    peek,
    restore,
    offer,
    withdraw,
    hold: (eventId) => {
      heldIds.add(eventId);
    },
    release,
    fireHeld,
    mayLeaveAlone,
  };
}
