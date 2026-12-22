/** One pet window's active hours: the proactive gap its base and span paces scale, and what holds her own turns. */

import type { PersonaConfig } from "../../../config/validators/persona/types";
import type { ActiveHoursSettingsStore } from "../../../settings/active-hours/active-hours-settings";
import type { BasePaceSettingsStore } from "../../../settings/active-hours/base-pace-settings";
import { spansInUse } from "../../../settings/active-hours/card-active-hours";
import { PACE_FACTOR, type Pace, paceAt, type Span } from "../../../settings/active-hours/spans";
import type { ClampedIntSettingsStore, FlagSettingsStore } from "../../../settings/persisted-store";
import { isFocusChoice, type RestState } from "../../../settings/rest/rest-choices";
import type { FocusBreak, RestSettingsStore } from "../../../settings/rest/rest-settings";
import { restAt, restDrawnKey, restWakeAt } from "../../../settings/rest/rest-state";
import type { SettingsStores } from "../../../settings/settings-stores";
import { getLocale } from "../../../ui/i18n";

export interface FocusEnded {
  plannedMinutes: 25 | 50;
  elapsedMinutes: number;
  endedEarly: boolean;
}

export type BreakEnded = Pick<FocusBreak, "choice" | "goal">;

export interface WindowActiveHours {
  /** The proactive gap now: the gap store × the pace factor (base × span; an off span scales nothing). */
  gapMs(): number;
  /** The pace factor now: base × span, the multiplier the idle cues' idle_min reads; an off span scales nothing. */
  paceFactor(): number;
  /** Called whenever gapMs() changes value: a gap edit, a spans or card change, a span boundary crossed. */
  subscribeGap(cb: () => void): () => void;
  /** Do-not-disturb for this pet window: rest() is set, read fresh; subscribe fires only when enabled changes. */
  dnd: Pick<FlagSettingsStore, "get" | "subscribe">;
  /** What holds her own turns at `now`, read fresh: a running Rest or Focus, else an off span, else null. */
  rest(now?: number): RestState | null;
  /** Called when rest()'s kind, choice or end changes, on each Focus minute, and at 00:00 and 08:00. */
  subscribeRest(cb: () => void): () => void;
  /** Called when a running Focus ends by timer or End now, before dnd flips. */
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

export function createWindowActiveHours(deps: {
  activeHoursSettings: Pick<ActiveHoursSettingsStore, "get" | "subscribe">;
  basePaceSettings: Pick<BasePaceSettingsStore, "get" | "subscribe">;
  agentSettings: Pick<SettingsStores["agentSettings"], "get" | "subscribe">;
  proactiveGapSettings: Pick<ClampedIntSettingsStore, "get" | "subscribe">;
  restSettings: Pick<RestSettingsStore, "get" | "subscribe">;
}): WindowActiveHours {
  let persona: PersonaConfig | undefined;
  const gapListeners = new Set<() => void>();
  const dndListeners = new Set<(s: { enabled: boolean }) => void>();
  const restListeners = new Set<() => void>();
  const focusEndedListeners = new Set<(event: FocusEnded) => void>();
  let runningFocus: { choice: "focus_25" | "focus_50"; startedAt: number; endsAt: number } | null =
    null;

  const spansNow = (): Span[] => {
    const card = deps.agentSettings.get().card ?? persona?.cards[getLocale()];
    return spansInUse(deps.activeHoursSettings.get().spans, card);
  };

  const rest = (now = Date.now()): RestState | null =>
    restAt(deps.restSettings.get(now), spansNow(), now);

  let pace: Pace;
  let factor: number;
  let gap: number;
  let enabled: boolean;
  let shownKey: string;

  const recompute = (): void => {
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
    const nextFocus =
      raw && isFocusChoice(raw.choice) && raw.endsAt !== undefined
        ? {
            choice: raw.choice as "focus_25" | "focus_50",
            startedAt: raw.startedAt ?? now,
            endsAt: raw.endsAt,
          }
        : null;
    if (!isInitial && raw === null && runningFocus !== null) {
      const prev = runningFocus;
      runningFocus = null;
      const plannedMinutes = prev.choice === "focus_25" ? 25 : 50;
      const endedEarly = now < prev.endsAt;
      const elapsedMinutes = endedEarly
        ? Math.min(plannedMinutes - 1, Math.max(0, Math.round((now - prev.startedAt) / 60_000)))
        : plannedMinutes;
      const event: FocusEnded = { plannedMinutes, elapsedMinutes, endedEarly };
      for (const cb of focusEndedListeners) cb(event);
    } else {
      runningFocus = nextFocus;
    }
    const state = restAt(raw, spansNow(), now);
    const nextEnabled = state !== null;
    if (nextEnabled !== enabled) {
      enabled = nextEnabled;
      for (const cb of dndListeners) cb({ enabled });
    }
    const key = restDrawnKey(state, now);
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
      restWakeAt(deps.restSettings.get(now), now) - now,
    );
  };
  scheduleNextWake();

  const unsubscribes = [
    deps.activeHoursSettings.subscribe(recompute),
    deps.basePaceSettings.subscribe(recompute),
    deps.agentSettings.subscribe(recompute),
    deps.proactiveGapSettings.subscribe(recompute),
    deps.restSettings.subscribe(recompute),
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
        if (runningFocus !== null && now >= runningFocus.endsAt) recompute();
        return { enabled: rest(now) !== null };
      },
      subscribe(cb) {
        dndListeners.add(cb);
        return () => dndListeners.delete(cb);
      },
    },
    rest,
    subscribeRest(cb) {
      restListeners.add(cb);
      return () => restListeners.delete(cb);
    },
    subscribeFocusEnded(cb) {
      focusEndedListeners.add(cb);
      return () => focusEndedListeners.delete(cb);
    },
    focusBreak: () => null,
    subscribeBreakEnded: () => () => {},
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
    },
  };
}
