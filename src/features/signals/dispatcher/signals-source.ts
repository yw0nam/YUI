/**
 * signals_source — grouped `signals` ingress firing source.
 *
 * Three buffered-inbox cores share the presence, busy, and lifecycle skeleton: the
 * batched core holds `batched` groups, which leave at a lull or 30 minutes after the first
 * waiting group came, and otherwise ride turns through `drain()`; the urgent core delivers
 * `urgent` groups (handle now) behind the raw busy predicate with its own edge catch-up — a
 * proactive gap never holds them. The time-sensitive core sends the reminders the user asked
 * for, whatever their delivery, all that wait in one turn; only a busy pipeline or a suspended
 * window holds them. Each group routes to exactly one core, so the three kinds never share a
 * turn the sources fire.
 * Past five groups the batched buffer keeps the oldest groups' source and title as overflow
 * titles. This module owns envelope validation, delivery routing, the three buffers and the
 * batched overflow titles, the lull/bound delivery timer, the held batched groups that a caller
 * fires or releases, and the origin gate: a group a plugin sent is ungated, and every other
 * group waits on `isEnabled`. Signal item contents remain opaque.
 */

import type { SignalEnvelope, SignalGroup } from "../../../contract";
import { signalsOf } from "../../../dispatcher/backend/context-builder";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { Lull } from "../../../dispatcher/core/lull";
import { isRequestedReminder } from "../../../dispatcher/core/requested-reminder";
import type { SignalsBatch } from "../../../io/bridge/inbox/signals-inbox";
import { onSignalsInbox } from "../../../io/bridge/inbox/signals-inbox";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import { createBufferedInboxSource, type InboxFiring } from "./buffered-inbox-source";
import { createOverflowTitles, type OverflowEntry } from "./overflow-titles";
import { groupKey, sameGroup, updateFor } from "./sent-group";

const log = createLogger("signals-source");

const BUFFER_CAP = 5;
/** Updates remembered for groups a turn still carries. */
const UPDATES_KEPT = 20;
const LABEL_MAX = 120;
const BOUND_MS = 30 * 60_000;
/** Wait before a refused bound send goes again: long enough to be no loop, short beside the bound. */
const RETRY_MS = 60_000;

interface SignalsSourceDeps {
  bus: Pick<EventBus, "push">;
  present_max_idle_ms: number;
  isEnabled: () => boolean;
  onInbox?: (cb: (p: SignalsBatch) => void, deps?: { listen?: OsEventListen }) => () => void;
  listen?: OsEventListen;
  /** Called with every group sent, not with an update of one, before routing, buffered or not. */
  onArrival?: (group: SignalGroup) => void;
  /** Called with a plugin's update of a group it sent before; no items take the group back. */
  onUpdate?: (group: SignalGroup) => void;
  now?: () => number;
  /** Paced busy predicate for batched sends — the proactive gap reads as busy. */
  isPipelineBusy?: () => boolean;
  /** Paced busy transitions; a lull or bound send waits for a hold's end. */
  subscribePipelineBusy?: (cb: (busy: boolean) => void) => () => void;
  /** Raw busy predicate for urgent groups — the proactive gap does not reach them. */
  isUrgentPipelineBusy?: () => boolean;
  subscribeUrgentPipelineBusy?: (cb: (busy: boolean) => void) => () => void;
  /** Busy predicate for requested reminders — only the pipeline and a suspended window reach them. */
  isTimeSensitivePipelineBusy?: () => boolean;
  subscribeTimeSensitivePipelineBusy?: (cb: (busy: boolean) => void) => () => void;
  /** The lull owner: subscribe fires at each start, and isInLull says whether it is still open. */
  lull?: Pick<Lull, "subscribe" | "isInLull">;
  /** Called with each batched group as it arrives or changes state. */
  onBatchedNews?: (group: SignalGroup) => void;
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
  /** Lifts the hold; the group joins the next drain or due send. */
  release(eventId: string): void;
  /** Sends every buffered batched group with these event ids as one ungated turn, without lifting the holds; true when pushed. byUser marks the envelope dnd_override: a user-started fire passes do-not-disturb. */
  fireHeld(eventIds: readonly string[], byUser?: boolean): boolean;
  /** Marks the buffered batched group with this event id and occurred_at to leave under the urgent rules. */
  promote(eventId: string, occurredAt: number): void;
  /** Drops every promotion; buffered groups wait for the lull or bound again. */
  unpromoteAll(): void;
}

/** The core a group belongs to: its delivery class, unless the user asked for it. */
type Lane = SignalEnvelope["delivery"] | "time-sensitive";

const laneOf = (group: SignalGroup): Lane =>
  isRequestedReminder(group) ? "time-sensitive" : group.envelope.delivery;

type BufferedGroup = { sequence: number; group: SignalGroup; waitingSince: number };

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
  const overflow = createOverflowTitles();
  const firstArrival = new WeakMap<SignalGroup, number>();
  let nextSequence = 0;
  let frontSequence = 0;
  let boundTimer: ReturnType<typeof setTimeout> | undefined;
  // A send the dispatcher hands back sets when the bound or promoted news may try again.
  let retryAt = 0;
  let lullUnsub: (() => void) | undefined;
  const heldIds = new Set<string>();
  const promoted = new Set<string>();
  /** The latest updates by group, for a group a failed turn hands back later. */
  const updates = new Map<string, SignalGroup>();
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
  const promotedKey = (eventId: string, occurredAt: number): string =>
    `${eventId}\u0000${occurredAt}`;
  const isPromoted = (group: SignalGroup): boolean =>
    promoted.has(promotedKey(group.envelope.event_id, group.envelope.occurred_at));
  const batchMayLeave = ({ group }: { group: SignalGroup }): boolean =>
    !isHeld(group) && passesGate(group);
  const mayLeave = ({ group }: { group: SignalGroup }): boolean => passesGate(group);
  const holdsGroup = (buffer: BufferedGroup[], group: SignalGroup): boolean =>
    buffer.some((entry) => sameGroup(entry.group, group));
  const holdsInAnyBuffer = (group: SignalGroup): boolean =>
    Object.values(buffers).some((buffer) => holdsGroup(buffer, group)) || overflow.has(group);
  const findEntry = (group: SignalGroup): BufferedGroup | undefined => {
    for (const buffer of Object.values(buffers)) {
      const found = buffer.find((entry) => sameGroup(entry.group, group));
      if (found) return found;
    }
    return overflow.find(group);
  };
  const batchLeaving = (): BufferedGroup[] => batchBuffer.filter(batchMayLeave);
  const overflowLeaving = (): OverflowEntry[] =>
    overflow.entries().filter((entry) => batchMayLeave(entry));
  const hasDeliverable = (): boolean => batchLeaving().length > 0 || overflowLeaving().length > 0;
  const deliverableIn = (buffer: BufferedGroup[]): SignalGroup[] =>
    buffer.filter(mayLeave).map(({ group }) => group);
  const carriedBy = (firing: InboxFiring): SignalGroup[] => firing.payload.signals as SignalGroup[];

  function keepRaw(buffer: BufferedGroup[], kept: (entry: BufferedGroup) => boolean): void {
    buffer.splice(0, buffer.length, ...buffer.filter(kept));
  }

  function markSent(entries: readonly { group: SignalGroup; waitingSince: number }[]): void {
    for (const entry of entries) firstArrival.set(entry.group, entry.waitingSince);
  }

  function earliestWaitingAt(): number | undefined {
    let earliest = overflow.earliestWaitingAt((entry) => batchMayLeave(entry));
    for (const entry of batchLeaving()) {
      if (earliest === undefined || entry.waitingSince < earliest) earliest = entry.waitingSince;
    }
    return earliest;
  }

  function clearBoundTimer(): void {
    if (boundTimer !== undefined) clearTimeout(boundTimer);
    boundTimer = undefined;
  }

  function dueNow(): boolean {
    if (deps.lull?.isInLull() === true) return true;
    const earliest = earliestWaitingAt();
    return earliest !== undefined && now() - earliest >= BOUND_MS;
  }

  function armBoundTimer(): void {
    clearBoundTimer();
    const earliest = earliestWaitingAt();
    if (earliest === undefined) return;
    const delay = Math.max(earliest + BOUND_MS, retryAt) - now();
    if (delay <= 0) return;
    boundTimer = setTimeout(() => {
      boundTimer = undefined;
      tryFireNow();
    }, delay);
  }

  function sendSignals(): SignalGroup[] {
    const titles = overflowLeaving();
    const groups = batchLeaving();
    markSent(titles);
    markSent(groups);
    return [...overflow.stampForSend(titles, true), ...groups.map(({ group }) => group)];
  }

  function buildLoneSend(): InboxFiring {
    return { event_name: "signals.batch", payload: { signals: sendSignals() } };
  }

  function tryFirePromoted(): void {
    const titles = overflow
      .entries()
      .filter((entry) => isPromoted(entry.group) && batchMayLeave(entry));
    const batch = batchBuffer.filter((entry) => isPromoted(entry.group) && batchMayLeave(entry));
    if (titles.length === 0 && batch.length === 0) return;
    markSent(titles);
    markSent(batch);
    const signals = [...overflow.stampForSend(titles, true), ...batch.map(({ group }) => group)];
    // The urgent source gives the urgent hourly limit and no shared gesture debounce; signals.batch keeps the polite headline.
    const firing: InboxFiring = {
      event_name: "signals.batch",
      source: "urgent_signal_source",
      payload: { signals },
    };
    if (!urgentCore.fireIfEligible(firing)) return;
    removeBatchedCarried(signals);
  }

  function removeBatchedCarried(carried: readonly SignalGroup[]): void {
    overflow.consume(carried);
    const gone = new Set(carried);
    keepRaw(batchBuffer, ({ group }) => !gone.has(group));
    armBoundTimer();
  }

  function removeGroups(buffer: BufferedGroup[], carried: readonly SignalGroup[]): void {
    const gone = new Set(carried);
    keepRaw(buffer, ({ group }) => !gone.has(group));
  }

  /** While off, drops the gated groups of every buffer; a held batched group stays. */
  function purge(): void {
    if (deps.isEnabled()) return;
    keepRaw(reminderBuffer, ({ group }) => !gated(group));
    keepRaw(urgentBuffer, ({ group }) => !gated(group));
    keepRaw(batchBuffer, ({ group }) => !gated(group) || isHeld(group));
    overflow.remove(({ group }) => gated(group) && !isHeld(group));
    armBoundTimer();
  }

  function appendCapped(buffer: BufferedGroup[], group: SignalGroup): void {
    const same = buffer.find((entry) => sameGroup(entry.group, group));
    if (same) {
      same.group = group;
      return;
    }
    buffer.push({ sequence: nextSequence++, group, waitingSince: now() });
    if (buffer.length > BUFFER_CAP) buffer.shift();
  }

  function overflowGroup(entry: BufferedGroup): void {
    overflow.add({
      sequence: entry.sequence,
      group: entry.group,
      waitingSince: entry.waitingSince,
    });
    const title = overflow.find(entry.group);
    if (title !== undefined && unheld.has(entry.group)) unheld.add(title.group);
  }

  function insertInOrder(buffer: BufferedGroup[], entry: BufferedGroup): void {
    buffer.push(entry);
    buffer.sort((left, right) => left.sequence - right.sequence);
    if (buffer.length <= BUFFER_CAP) return;
    const evicted = buffer.shift()!;
    if (buffer === batchBuffer) overflowGroup(evicted);
  }

  /** Changes or removes a group that still waits; it never fires. */
  function applyUpdate(group: SignalGroup): void {
    const key = groupKey(group);
    const earlier = updates.get(key);
    updates.delete(key);
    updates.set(key, earlier === undefined ? group : updateFor(earlier, group));
    if (updates.size > UPDATES_KEPT) updates.delete(updates.keys().next().value!);
    const waiting = findEntry(group);
    // No entry holds a title left off past the cap, yet the count of them can still lose it.
    if (waiting === undefined && group.items.length > 0) return;
    for (const buffer of Object.values(buffers)) {
      keepRaw(buffer, (entry) => !sameGroup(entry.group, group));
    }
    overflow.remove((entry) => sameGroup(entry.group, group));
    if (waiting !== undefined && group.items.length > 0) {
      const next = updateFor(waiting.group, group);
      insertInOrder(buffers[laneOf(next)], { ...waiting, group: next });
    }
    armBoundTimer();
  }

  function tryFireNow(): void {
    const firing = buildLoneSend();
    if (carriedBy(firing).length === 0) return;
    if (core.fireIfEligible(firing)) removeBatchedCarried(carriedBy(firing));
  }

  function appendBatched(group: SignalGroup): void {
    const same = batchBuffer.find((entry) => sameGroup(entry.group, group));
    if (same) {
      same.group = group;
      deps.onBatchedNews?.(group);
      if (deps.lull?.isInLull() === true) tryFireNow();
      return;
    }
    batchBuffer.push({
      sequence: nextSequence++,
      group,
      waitingSince: firstArrival.get(group) ?? now(),
    });
    if (batchBuffer.length > BUFFER_CAP) overflowGroup(batchBuffer.shift()!);
    deps.onBatchedNews?.(group);
    armBoundTimer();
    if (deps.lull?.isInLull() === true) tryFireNow();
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
    if (raw.update === true) {
      applyUpdate(group);
      deps.onUpdate?.(group);
      return;
    }
    deps.onArrival?.(group);
    route(group);
  }

  function route(group: SignalGroup): void {
    const lane = laneOf(group);
    const sink = sinks.find((entry) => entry.lane === lane)?.sink;
    if (sink === undefined) return;
    updates.delete(groupKey(group));
    const prior = findEntry(group);
    if (prior !== undefined && prior.group !== group) {
      firstArrival.set(group, prior.waitingSince);
    }
    // A newer state replaces the same source's group waiting in another buffer or overflow list.
    for (const buffer of Object.values(buffers)) {
      if (buffer !== buffers[lane]) keepRaw(buffer, (entry) => !sameGroup(entry.group, group));
    }
    overflow.remove((entry) => sameGroup(entry.group, group));
    sink(group);
    armBoundTimer();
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

  function drain(): SignalGroup[] {
    const groups = sendSignals();
    if (groups.length > 0) removeBatchedCarried(groups);
    return groups;
  }

  function drainUrgent(): SignalGroup[] {
    const groups = deliverableIn(urgentBuffer);
    removeGroups(urgentBuffer, groups);
    return groups;
  }

  function peek(): SignalGroup[] {
    return [
      ...reminderBuffer.map(({ group }) => group),
      ...urgentBuffer.map(({ group }) => group),
      ...overflow.groups(),
      ...batchBuffer.map(({ group }) => group),
    ];
  }

  function withdraw(eventId: string, eventType: string): void {
    for (const key of [...promoted]) {
      if (key.startsWith(`${eventId}\u0000`)) promoted.delete(key);
    }
    const ids = new Set([eventId]);
    const matches = ({ group }: { group: SignalGroup }): boolean =>
      threadMatch(group, ids) && group.envelope.event_type === eventType;
    keepRaw(batchBuffer, (entry) => !matches(entry));
    overflow.remove((entry) => matches(entry));
    armBoundTimer();
  }

  function release(eventId: string): void {
    heldIds.delete(eventId);
    armBoundTimer();
    tryFirePromoted();
    if (dueNow()) tryFireNow();
  }

  function promote(eventId: string, occurredAt: number): void {
    const waiting =
      batchBuffer.some(
        (entry) =>
          entry.group.envelope.event_id === eventId &&
          entry.group.envelope.occurred_at === occurredAt,
      ) ||
      overflow
        .entries()
        .some(
          (entry) =>
            entry.group.envelope.event_id === eventId &&
            entry.group.envelope.occurred_at === occurredAt,
        );
    if (!waiting) return;
    promoted.add(promotedKey(eventId, occurredAt));
    tryFirePromoted();
  }

  function unpromoteAll(): void {
    promoted.clear();
  }

  // Ungated: the reaction that fires it already waited for an idle pipeline.
  function fireHeld(eventIds: readonly string[], byUser = false): boolean {
    const ids = new Set(eventIds);
    const titles = overflow.entries().filter(({ group }) => threadMatch(group, ids));
    const batch = batchBuffer.filter(({ group }) => threadMatch(group, ids));
    if (!deps.isEnabled() || titles.length + batch.length === 0) return false;
    markSent(titles);
    markSent(batch);
    const signals = [...overflow.stampForSend(titles, false), ...batch.map(({ group }) => group)];
    // os_event_watcher is unpaced, so the proactive gap does not hold it; a drop (its guardrail debounce too) returns the groups through restoreSignals.
    const pushed = deps.bus.push({
      source: "os_event_watcher",
      event_name: "signals.batch",
      ts: now(),
      payload: { signals },
      ...(byUser ? { dnd_override: true } : {}),
    });
    if (!pushed) return false;
    removeBatchedCarried(signals);
    log.info("fire_held", { event_ids: [...ids] });
    return true;
  }

  // Restored groups go ahead of buffered ones; a same-id group already buffered, in any buffer, wins.
  function restore(env: BusEnvelope): void {
    const groups = signalsOf(env)?.filter(passesGate);
    if (!groups?.length) return;
    retryAt = now() + RETRY_MS;
    frontSequence -= groups.length;
    let sequence = frontSequence;
    for (const returned of groups) {
      const restoredSequence = sequence++;
      if (returned.overflow !== undefined) overflow.addLeftOff(returned.overflow.more);
      const update = updates.get(groupKey(returned));
      if (update?.items.length === 0) continue;
      const group = update === undefined ? returned : updateFor(returned, update);
      if (holdsInAnyBuffer(group)) continue;
      const waitingSince = firstArrival.get(returned) ?? now();
      if (group.overflow !== undefined) {
        unheld.add(group);
        overflow.restore({ sequence: restoredSequence, group, waitingSince });
        continue;
      }
      unheld.add(group);
      insertInOrder(buffers[laneOf(group)], { sequence: restoredSequence, group, waitingSince });
    }
    armBoundTimer();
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
    subscribePipelineBusy: deps.subscribeUrgentPipelineBusy
      ? (cb) =>
          deps.subscribeUrgentPipelineBusy!((busy) => {
            cb(busy);
            if (!busy) tryFirePromoted();
          })
      : undefined,
    log,
    parse: (group) => group,
    buildLive: buildUrgentDelivery,
    busSource: "urgent_signal_source",
    bufferAdd: (group) => appendCapped(urgentBuffer, group),
    catchup: catchupFrom(urgentBuffer, "signals.urgent_catchup"),
    onTick: () => {
      if (now() >= retryAt) tryFirePromoted();
    },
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
    subscribePipelineBusy: deps.subscribePipelineBusy,
    log,
    parse: (group) => group,
    bufferAdd: appendBatched,
    catchup: {
      nothingLeaves: () => !dueNow() || !hasDeliverable(),
      build: () => buildLoneSend(),
      removeCarried: (fired) => removeBatchedCarried(carriedBy(fired)),
    },
    // One purge covers every buffer; passesGate keeps a gated group in until it runs.
    onTick: purge,
  });

  async function start(): Promise<void> {
    if (lullUnsub === undefined && deps.lull !== undefined) {
      lullUnsub = deps.lull.subscribe(() => tryFireNow());
    }
    await core.start();
    // Reminders subscribe first, so they take the free slot before an urgent catch-up.
    await Promise.all([reminderCore.start(), urgentCore.start()]);
    armBoundTimer();
  }

  function stop(): void {
    core.stop();
    reminderCore.stop();
    urgentCore.stop();
    clearBoundTimer();
    lullUnsub?.();
    lullUnsub = undefined;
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
      armBoundTimer();
    },
    release,
    fireHeld,
    promote,
    unpromoteAll,
  };
}
