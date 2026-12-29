/** One canonical StateSnapshot reader: core() feeds Push, read() feeds Pull and loopback HTTP. */

import type {
  AvatarPosition,
  AwayKind,
  BodyState,
  CharacterEntry,
  ClientContext,
  DecisionModelState,
  FrontmostState,
  Holding,
  Mouth,
  OutputState,
  Place,
  StateCore,
  StateReader,
  StateSnapshot,
  WindowPushAction,
  WindowPushWindow,
} from "../../contract";
import type { ActiveMood } from "../../settings/mood/mood-store";
import {
  type DecisionHealth,
  effectiveHealth,
} from "../../settings/noticing/decision-health-settings";
import { isNoticingActive, type NoticingSettings } from "../../settings/noticing/noticing-settings";
import type { PresetEntry } from "../../settings/preset/active-preset";
import type { RestState } from "../../settings/rest/rest-choices";
import { clockOf } from "../../settings/rest/rest-end";
import type { TogetherReading } from "../../settings/together/together-store";

/** The clock, posture ledger and store reads the reader asks; every port is synchronous except the Pull-only reads. */
export interface StateReaderPorts {
  /** Wall clock in epoch ms; defaults to Date.now. */
  now?: () => number;
  /** IANA time zone name; defaults to the host's. */
  timezone?: () => string;
  /** The held posture ledger. */
  body(): BodyState;
  place(): Place;
  holding(): Holding;
  mouth(): Mouth;
  away(): AwayKind;
  /** Her last doze in the armchair, in epoch ms, or null. */
  doze(): { since: number; wokeAt: number | null } | null;
  /** The last window push and when it happened, or null; null for a kick that gave a turn of its own. */
  windowPush?(): { window: WindowPushWindow; action: WindowPushAction; since: number } | null;
  output(): OutputState;
  frontmost(): FrontmostState | undefined;
  /** The Rest, Focus or off span holding her own turns, or null. */
  rest(): RestState | null;
  /** How many rows yui.waiting lists; read during a Focus only. */
  waiting?(): number;
  /** This character's Mood in force at nowMs, or null. */
  mood(nowMs: number): ActiveMood | null;
  /** The relation lines toward each rated target. */
  relations(): NonNullable<ClientContext["relations"]>;
  together(nowMs: number): TogetherReading | null;
  /** Epoch ms of the user's last recorded presence, or null before the first. */
  lastTogether(): number | null;
  presets(): Pick<PresetEntry, "id" | "name">[];
  openIds(): string[];
  selfId(): string;
  vrm(): { id: string; label: string } | null;
  position(): Promise<AvatarPosition | null>;
  moving(): boolean;
  startedAt(): Promise<number>;
  screenRecording(): Promise<string>;
  threadsWaiting?: () => ClientContext["threads_waiting"];
  /** The noticing switch and accepted keys. */
  noticing(): NoticingSettings;
  /** The decision model's last recorded health. */
  decisionHealth(): DecisionHealth;
  /** Whether this app's window names are left out of the state now. */
  hiddenApp?: (app?: string) => boolean;
}

const MINUTE = 60_000;

/** How long the body fact of a window push lasts. */
const WINDOW_PUSH_FACT_MS = 30 * MINUTE;

/** `max(0, round((nowMs - sinceMs) / 60000))`. */
export function minutesSince(sinceMs: number, nowMs: number): number {
  return Math.max(0, Math.round((nowMs - sinceMs) / MINUTE));
}

export function resolveTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Epoch ms as ISO 8601 in `timeZone`, with its offset. */
export function localIso(ts: number, timeZone: string): string {
  const date = new Date(ts);
  try {
    const local = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
      .format(date)
      .replace(" ", "T");
    const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value;
    const offset =
      name && name !== "GMT" && name !== "UTC" ? name.replace(/^(?:GMT|UTC)/, "") : "+00:00";
    return `${local}${offset}`;
  } catch {
    return date.toISOString();
  }
}

/** How her replies reach the user during a Focus; a voice that cannot speak is the output line's to tell. */
function repliesOf(rest: RestState, voice: OutputState["voice"]): "written" | "spoken" | undefined {
  if (rest.kind !== "focus") return undefined;
  if (rest.voiceOff) return "written";
  return voice === "on" ? "spoken" : undefined;
}

/** The context's own projection of what holds her turns. */
export function doNotDisturbOf(
  rest: RestState,
  waiting: number,
  voice: OutputState["voice"],
): NonNullable<ClientContext["do_not_disturb"]> {
  const replies = repliesOf(rest, voice);
  return {
    kind: rest.kind === "quiet" ? "off_span" : rest.kind,
    ...(rest.startedAt === undefined || rest.kind === "quiet" ? {} : { since: rest.startedAt }),
    ...(rest.endsAt === undefined ? {} : { ends_local: clockOf(rest.endsAt) }),
    ...(waiting > 0 ? { waiting } : {}),
    ...(replies ? { replies } : {}),
  };
}

function screenRecordingOf(permission: string): StateSnapshot["permissions"]["screen_recording"] {
  return permission === "granted" || permission === "denied" ? permission : "unknown";
}

/** Every preset: the open ones in open order, then the rest in registry order. */
function charactersOf(
  presets: Pick<PresetEntry, "id" | "name">[],
  openIds: string[],
  selfId: string,
): CharacterEntry[] {
  const byId = new Map(presets.map((preset) => [preset.id, preset]));
  const open = openIds.map((id) => byId.get(id) ?? { id, name: id });
  const rest = presets.filter((preset) => !openIds.includes(preset.id));
  return [...open, ...rest].map((preset) => ({
    name: preset.name,
    open: openIds.includes(preset.id),
    me: preset.id === selfId,
  }));
}

/** Epoch ms for running_since when the boot probe rejects. */
const BOOT_FALLBACK_MS = 0;

function decisionModelOf(
  noticing: NoticingSettings,
  health: DecisionHealth,
  now: number,
): DecisionModelState {
  if (!isNoticingActive(noticing)) return "off";
  const kind = effectiveHealth(health, now).kind;
  return kind === "ok" ? "connected" : kind;
}

export function createStateReader(ports: StateReaderPorts): StateReader {
  const now = ports.now ?? Date.now;
  const timezone = () => ports.timezone?.() ?? resolveTimezone();

  function core(nowMs?: number): StateCore {
    const at = nowMs ?? now();
    const zone = timezone();
    const ledger = ports.body();
    const hidden = (app?: string): boolean => ports.hiddenApp?.(app) ?? false;
    const posture = ledger.posture;
    const perchedOn = posture.perched_on;
    const shownPosture =
      perchedOn && hidden(perchedOn.app)
        ? (({ perched_on: _perched, ...rest }) => rest)(posture)
        : posture;
    const mood = ports.mood(at);
    const doze = ports.doze();
    const windowPush = ports.windowPush?.();
    const rest = ports.rest();
    const held = ports.frontmost();
    const frontmost = held && hidden(held.app) ? undefined : held;
    const last = ports.lastTogether();
    const output = ports.output();
    const waiting = rest?.kind === "focus" ? (ports.waiting?.() ?? 0) : 0;
    return {
      time: localIso(at, zone),
      timezone: zone,
      body: {
        posture: shownPosture,
        since: ledger.since,
        for_min: minutesSince(ledger.since, at),
        place: ports.place(),
        holding: ports.holding(),
        mouth: ports.mouth(),
        away: ports.away(),
        ...(doze
          ? {
              doze: {
                for_min: Math.max(1, minutesSince(doze.since, doze.wokeAt ?? at)),
                woke_min_ago: doze.wokeAt === null ? null : minutesSince(doze.wokeAt, at),
              },
            }
          : {}),
        ...(windowPush && at - windowPush.since < WINDOW_PUSH_FACT_MS
          ? {
              window_push: {
                window: windowPush.window,
                action: windowPush.action,
                ago_min: minutesSince(windowPush.since, at),
              },
            }
          : {}),
      },
      output,
      ...(frontmost ? { frontmost } : {}),
      ...(rest ? { do_not_disturb: doNotDisturbOf(rest, waiting, output.voice) } : {}),
      mood: mood
        ? {
            emotion_id: mood.emotion_id,
            intensity: mood.band,
            reason: mood.reason,
            updated_at: mood.updated_at,
          }
        : null,
      relations: ports.relations(),
      together: ports.together(at),
      last_together: last === null ? null : localIso(last, zone),
      characters: charactersOf(ports.presets(), ports.openIds(), ports.selfId()),
    };
  }

  async function read(): Promise<StateSnapshot> {
    const at = now();
    const base = core(at);
    const [startedAt, permission, position] = await Promise.all([
      ports.startedAt().catch(() => BOOT_FALLBACK_MS),
      ports.screenRecording().catch(() => "unknown"),
      ports.position(),
    ]);
    const vrm = ports.vrm();
    const waiting = ports.threadsWaiting?.();
    return {
      ...base,
      body: {
        ...base.body,
        position,
        moving: ports.moving(),
        vrm_id: vrm?.id ?? null,
        vrm_label: vrm?.label ?? null,
      },
      mood: base.mood ? { ...base.mood, for_min: minutesSince(base.mood.updated_at, at) } : null,
      running_since: localIso(startedAt, base.timezone),
      permissions: { screen_recording: screenRecordingOf(permission) },
      decision_model: decisionModelOf(ports.noticing(), ports.decisionHealth(), at),
      ...(waiting && waiting.total > 0 ? { threads_waiting: waiting } : {}),
    };
  }

  return { core, read };
}
