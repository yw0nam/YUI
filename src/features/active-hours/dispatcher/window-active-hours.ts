/** One pet window's active hours: the proactive gap its base and span paces scale, and what holds her own turns. */

import type { PersonaConfig } from "../../../config/validators/persona/types";
import type { ActiveHoursSettingsStore } from "../../../settings/active-hours/active-hours-settings";
import type { BasePaceSettingsStore } from "../../../settings/active-hours/base-pace-settings";
import { spansInUse } from "../../../settings/active-hours/card-active-hours";
import { PACE_FACTOR, type Pace, paceAt, type Span } from "../../../settings/active-hours/spans";
import type { ClampedIntSettingsStore, FlagSettingsStore } from "../../../settings/persisted-store";
import { isFocusChoice, type RestState } from "../../../settings/rest/rest-choices";
import { FOCUS_BREAK_MIN, FOCUS_MIN, MIN_MS } from "../../../settings/rest/rest-end";
import type {
  FocusBreak,
  RestSettingsStore,
  RunningRest,
} from "../../../settings/rest/rest-settings";
import { restAt, restDrawnKey, restWakeAt } from "../../../settings/rest/rest-state";
import type { SettingsStores } from "../../../settings/settings-stores";
import { getLocale, subscribe as subscribeLocale } from "../../../ui/i18n";

export interface FocusEnded {
  plannedMinutes: 25 | 50;
  elapsedMinutes: number;
  endedEarly: boolean;
  focusStartedAt: number;
  breakMinutes: number;
}

export type BreakEnded = Pick<FocusBreak, "choice" | "endsAt"> & {
  plannedMinutes: 25 | 50;
};

export interface WindowActiveHours {
  /** The proactive gap now: the gap store × the pace factor (base × span; an off span scales nothing). */
  gapMs(): number;
  /** The pace factor now: base × span, the multiplier the idle cues' idle_min reads; an off span scales nothing. */
  paceFactor(): number;
  /** Called whenever gapMs() changes value: a gap edit, a spans or card change, a span boundary crossed. */
  subscribeGap(cb: () => void): () => void;
  /** Do-not-disturb for this pet window: rest() is set; subscribe fires only when enabled changes. */
  dnd: Pick<FlagSettingsStore, "get" | "subscribe">;
  /**
   * What holds her own turns at `now`: a running Rest or Focus, read on every call, else an off span,
   * else null. An off span's answer is one object for the whole minute, until an input changes.
   */
  rest(now?: number): RestState | null;
  /** Whether a Focus the user started runs, read fresh. */
  isFocusOn(): boolean;
  /** Called when rest()'s kind, choice or end changes, on each Focus or break minute and a break's end, and at 00:00 and 08:00. */
  subscribeRest(cb: () => void): () => void;
  /** Called when a running Focus ends into its break, by timer or End now, before dnd flips. */
  subscribeFocusEnded(cb: (event: FocusEnded) => void): () => void;
  /** The break after a Focus at `now`, else null; it holds nothing. */
  focusBreak(now?: number): FocusBreak | null;
  /** Called when a break runs out, at most a minute late; not when the user ends or replaces it. */
  subscribeBreakEnded(cb: (event: BreakEnded) => void): () => void;
  /** The bundled persona config, once it has loaded; until then the default card is unknown. */
  setPersona(persona: PersonaConfig): void;
  dispose(): void;
}

const minuteOf = (d: Date): number => d.getHours() * 60 + d.getMinutes();

/** How the Focus before `focusBreak` ended; an early end counts fewer minutes than planned. */
function focusEndedOf({ choice, focusStartedAt, endsAt }: FocusBreak): FocusEnded {
  const plannedMinutes = FOCUS_MIN[choice];
  const elapsedMs = endsAt - FOCUS_BREAK_MIN[choice] * MIN_MS - focusStartedAt;
  const endedEarly = elapsedMs < plannedMinutes * MIN_MS;
  return {
    plannedMinutes,
    elapsedMinutes: endedEarly
      ? Math.min(plannedMinutes - 1, Math.round(elapsedMs / MIN_MS))
      : plannedMinutes,
    endedEarly,
    focusStartedAt,
    breakMinutes: FOCUS_BREAK_MIN[choice],
  };
}

export function createWindowActiveHours(deps: {
  activeHoursSettings: Pick<ActiveHoursSettingsStore, "get" | "subscribe">;
  basePaceSettings: Pick<BasePaceSettingsStore, "get" | "subscribe">;
  agentSettings: Pick<SettingsStores["agentSettings"], "get" | "subscribe">;
  proactiveGapSettings: Pick<ClampedIntSettingsStore, "get" | "subscribe">;
  restSettings: Pick<RestSettingsStore, "get" | "focusBreak" | "subscribe">;
}): WindowActiveHours {
  let persona: PersonaConfig | undefined;
  const gapListeners = new Set<() => void>();
  const dndListeners = new Set<(s: { enabled: boolean }) => void>();
  const restListeners = new Set<() => void>();
  const focusEndedListeners = new Set<(event: FocusEnded) => void>();
  const breakEndedListeners = new Set<(event: BreakEnded) => void>();
  let runningFocus: RunningRest | null = null;
  let runningBreak: FocusBreak | null = null;

  const spansNow = (): Span[] => {
    const card = deps.agentSettings.get().card ?? persona?.cards[getLocale()];
    return spansInUse(deps.activeHoursSettings.get().spans, card);
  };

  // The dispatcher asks on every 16 ms tick, and spans hold whole minutes: one answer serves a minute.
  let quiet: { minute: number; state: RestState | null } | undefined;
  const rest = (now = Date.now()): RestState | null => {
    const running = deps.restSettings.get(now);
    if (running) return restAt(running, [], now);
    const minute = Math.floor(now / MIN_MS);
    if (quiet?.minute !== minute) quiet = { minute, state: restAt(null, spansNow(), now) };
    return quiet.state;
  };

  let pace: Pace;
  let factor: number;
  let gap: number;
  let enabled: boolean;
  let shownKey: string;

  const recompute = (): void => {
    quiet = undefined;
    const now = Date.now();
    pace = paceAt(spansNow(), minuteOf(new Date(now)));
    const base = deps.basePaceSettings.get().pace;
    factor = (pace === "off" ? 1 : PACE_FACTOR[pace]) * PACE_FACTOR[base];
    const nextGap = deps.proactiveGapSettings.get().value * factor;
    if (nextGap !== gap) {
      gap = nextGap;
      for (const cb of gapListeners) cb();
    }
    const isInitial = shownKey === undefined;
    const raw = deps.restSettings.get(now);
    const focusBreak = deps.restSettings.focusBreak(now);
    const prevFocus = runningFocus;
    const prevBreak = runningBreak;
    runningFocus = raw && isFocusChoice(raw.choice) ? raw : null;
    runningBreak = focusBreak;
    if (prevFocus && focusBreak) {
      const event = focusEndedOf(focusBreak);
      for (const cb of focusEndedListeners) cb(event);
    }
    // A break the user ended or replaced is gone before its end, or gives way to what runs now.
    if (prevBreak && !focusBreak && !raw) {
      const { choice, endsAt } = prevBreak;
      const late = now - endsAt;
      if (late >= 0 && late <= MIN_MS)
        for (const cb of breakEndedListeners)
          cb({
            choice,
            plannedMinutes: FOCUS_MIN[choice],
            endsAt,
          });
    }
    // Read again: a listener above may have started or ended one.
    const state = rest(now);
    const nextEnabled = state !== null;
    if (nextEnabled !== enabled) {
      enabled = nextEnabled;
      for (const cb of dndListeners) cb({ enabled });
    }
    const key = restDrawnKey(state, deps.restSettings.focusBreak(now), now);
    if (key !== shownKey) {
      shownKey = key;
      if (!isInitial) for (const cb of restListeners) cb();
    }
  };
  recompute();

  // One chain aimed at the next wake; each fire reads the local clock fresh, so DST and sleep need no special case.
  let timer: ReturnType<typeof setTimeout>;
  const scheduleNextWake = (): void => {
    const now = Date.now();
    timer = setTimeout(
      () => {
        recompute();
        scheduleNextWake();
      },
      restWakeAt(deps.restSettings.get(now), deps.restSettings.focusBreak(now), now) - now,
    );
  };
  scheduleNextWake();

  const unsubscribes = [
    deps.activeHoursSettings.subscribe(recompute),
    deps.basePaceSettings.subscribe(recompute),
    deps.agentSettings.subscribe(recompute),
    deps.proactiveGapSettings.subscribe(recompute),
    deps.restSettings.subscribe(recompute),
    subscribeLocale(recompute),
  ];

  return {
    gapMs: () => gap,
    paceFactor: () => factor,
    subscribeGap(cb) {
      gapListeners.add(cb);
      return () => gapListeners.delete(cb);
    },
    dnd: {
      get: () => {
        const now = Date.now();
        if (runningFocus?.endsAt !== undefined && now >= runningFocus.endsAt) recompute();
        return { enabled: rest(now) !== null };
      },
      subscribe(cb) {
        dndListeners.add(cb);
        return () => dndListeners.delete(cb);
      },
    },
    rest,
    isFocusOn: () => rest()?.kind === "focus",
    subscribeRest(cb) {
      restListeners.add(cb);
      return () => restListeners.delete(cb);
    },
    subscribeFocusEnded(cb) {
      focusEndedListeners.add(cb);
      return () => focusEndedListeners.delete(cb);
    },
    focusBreak: (now = Date.now()) => deps.restSettings.focusBreak(now),
    subscribeBreakEnded(cb) {
      breakEndedListeners.add(cb);
      return () => breakEndedListeners.delete(cb);
    },
    setPersona(next) {
      persona = next;
      recompute();
    },
    dispose() {
      clearTimeout(timer);
      for (const off of unsubscribes) off();
      gapListeners.clear();
      dndListeners.clear();
      restListeners.clear();
      focusEndedListeners.clear();
      breakEndedListeners.clear();
    },
  };
}
