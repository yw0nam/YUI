/**
 * buffered_inbox_source — shared presence-gated core for inbox-push firing sources.
 *
 * Event-driven (inbox push). Listens on two channels:
 *  1. OS idle ticks (OS_EVENT_CHANNEL) — tracks presence; detects idle→present edge.
 *  2. An injected inbox subscriber — receives source-specific raw events.
 *
 * When present AND the pipeline is idle: an inbox arrival fires immediately via
 * `buildLive`; a source with no `buildLive` buffers every arrival. When
 * present-but-busy (backend call in flight or speech playing) OR away: arrivals go to
 * the caller's buffer (`bufferAdd`). The caller owns the buffer's shape and its cap.
 * With a `catchup`: on the idle→present edge OR the busy→idle edge, unless its
 * `nothingLeaves`, fires ONE catchup it builds, then hands it to its `removeCarried`. A core
 * without one leaves its buffer to the caller. A `timeSensitive` core has no presence gate: it
 * also fires its catchup on each arrival and each OS idle tick. `onTick` lets the caller purge on
 * every OS idle tick.
 *
 * firing ≠ judgment: this only fires candidate events — the backend decides whether/what
 * to speak. No speak/don't-speak gate and no persona state live here.
 *
 * Per-source differences (buffer shape, flush ordering, payload reshaping, and any
 * public surface beyond start/stop such as signals-source's `drain()`) are configured
 * by the caller, not absorbed here — this core only owns the shared presence/busy/tick
 * skeleton.
 */

import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { subscribeOsEvent } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";

/** { event_name, payload } — the core fills in the shared envelope fields. */
export interface InboxFiring {
  event_name: string;
  payload: Record<string, unknown>;
  /** Bus source for this firing; the core's own when absent. */
  source?: BusEnvelope["source"];
}

interface BufferedInboxSourceConfig<TRaw, TItem = TRaw> {
  bus: Pick<EventBus, "push">;
  /** Present iff cached OS idle ≤ this. */
  present_max_idle_ms: number;
  /** Inbox subscriber (default already resolved by the caller). */
  onInbox: (cb: (p: TRaw) => void, deps?: { listen?: OsEventListen }) => () => void;
  /** Injectable channel listen; defaults to the resolved Tauri listen. */
  listen?: OsEventListen;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
  /** Whether the dispatcher pipeline is busy (backend call in flight or speech playing). Absent = never busy. */
  isPipelineBusy?: () => boolean;
  /** Subscribe to pipeline-busy transitions; used to flush the catchup on the busy→idle edge. */
  subscribePipelineBusy?: (cb: (busy: boolean) => void) => () => void;
  log: Logger;
  /** Validate/narrow a raw inbox arrival. Return undefined to drop it as malformed (caller logs). */
  parse: (raw: TRaw) => TItem | undefined;
  /** Bus source stamped on every firing. Defaults to timer_scheduler. */
  busSource?: BusEnvelope["source"];
  /** Fires whatever the user's presence, past do-not-disturb and the hourly cap, and flushes its buffer on each arrival and each OS idle tick too. */
  timeSensitive?: true;
  /** Build the firing for a present-and-idle arrival. Absent when every arrival waits in the buffer. */
  buildLive?: (item: TItem) => InboxFiring;
  /** Add one arrived item to the buffer — dedup/cap policy owned by the caller. */
  bufferAdd: (item: TItem) => void;
  /** Called on every OS idle tick before the edge check. */
  onTick?: () => void;
  /** The edge catch-up; absent when the caller drains the buffer itself. */
  catchup?: {
    /** True iff no buffered item may leave now. */
    nothingLeaves: () => boolean;
    /** Build the catchup firing from the buffer's current contents — flatten/sort policy owned by the caller. */
    build: () => InboxFiring;
    /** Remove from the buffer what a pushed catchup carried. */
    removeCarried: (fired: InboxFiring) => void;
  };
}

export function createBufferedInboxSource<TRaw, TItem = TRaw>(
  config: BufferedInboxSourceConfig<TRaw, TItem>,
): {
  start(): Promise<void>;
  stop(): void;
  fireIfEligible(firing: InboxFiring): boolean;
} {
  const { bus, present_max_idle_ms, log } = config;
  const now = config.now ?? Date.now;

  let lastIdleMs: number | null = null;
  /** Tracks previous tick's present state for idle→present edge detection. */
  let wasPresent = false;
  let running = false;
  let unlistenIdle: (() => void) | undefined;
  let unlistenInbox: (() => void) | undefined;
  let unlistenBusy: (() => void) | undefined;

  function isPresent(): boolean {
    return (
      config.timeSensitive === true || (lastIdleMs != null && lastIdleMs <= present_max_idle_ms)
    );
  }

  function isBusy(): boolean {
    return config.isPipelineBusy?.() ?? false;
  }

  function fire(firing: InboxFiring): boolean {
    return bus.push({
      source: firing.source ?? config.busSource ?? "timer_scheduler",
      event_name: firing.event_name,
      ts: now(),
      payload: firing.payload,
      ...(config.timeSensitive ? { dnd_override: true } : {}),
    });
  }

  function fireIfEligible(firing: InboxFiring): boolean {
    if (!isPresent() || isBusy()) return false;
    return fire(firing);
  }

  /** Flush iff the buffer holds an eligible item, present, and the pipeline is idle. */
  function maybeFlush(): void {
    const { catchup } = config;
    if (!catchup || catchup.nothingLeaves() || !isPresent() || isBusy()) return;
    const firing = catchup.build();
    if (fire(firing)) catchup.removeCarried(firing);
  }

  function onTick(payload: OsEventPayload): void {
    if (payload.event_name !== "os_idle_tick") return;
    lastIdleMs = payload.data.os_idle_ms ?? null;
    const present = isPresent();
    config.onTick?.();
    // Flush on the idle→present edge only, unless time-sensitive: then on every tick.
    if (config.timeSensitive || (!wasPresent && present)) {
      maybeFlush();
    }
    wasPresent = present;
  }

  function handleInbox(raw: TRaw): void {
    // Guard against malformed IPC payloads that slipped through the type cast.
    try {
      const item = config.parse(raw);
      if (item === undefined) return;
      const live = config.buildLive;
      if (live && isPresent() && !isBusy()) fire(live(item));
      else {
        config.bufferAdd(item);
        if (config.timeSensitive) maybeFlush();
      }
    } catch (err) {
      log.debug("inbox_error", { degrade: true, error: String(err) });
    }
  }

  async function start(): Promise<void> {
    if (running) return;
    running = true;

    // Subscribe to OS idle ticks for presence tracking and edge detection.
    unlistenIdle = await subscribeOsEvent({
      listen: config.listen,
      onTick,
      log,
      subscribeTag: "subscribe_idle_failed",
    });

    // Subscribe to the inbox channel.
    try {
      unlistenInbox = config.onInbox(handleInbox, { listen: config.listen });
    } catch (err) {
      log.debug("subscribe_inbox_failed", { degrade: true, error: String(err) });
    }

    // Flush on the busy→idle edge (mirrors the idle→present edge above).
    unlistenBusy = config.subscribePipelineBusy?.((busy) => {
      if (!busy) maybeFlush();
    });
  }

  function stop(): void {
    running = false;
    unlistenIdle?.();
    unlistenIdle = undefined;
    unlistenInbox?.();
    unlistenInbox = undefined;
    unlistenBusy?.();
    unlistenBusy = undefined;
  }

  return { start, stop, fireIfEligible };
}
