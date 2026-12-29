/** Builds the per-turn client context, with waited items and the do-not-disturb line, and image attachments. */
import type {
  AttachedFile,
  AttachedThread,
  CharacterEntry,
  ClientContext,
  FrontmostState,
  GuideKey,
  InputContext,
  PreviousTurn,
  SkillTurn,
  StateBody,
  StateCore,
  StateReader,
  TriggerMeta,
} from "../../contract";
import { isAttitude, isControlReactionKind, isTimeSensitive } from "../../contract/types";
import type { OverheardBlock } from "../../io/chat/conversation/overheard/overheard-reader";
import { isGuideKey } from "../../io/guide/guide-docs";
import { targetLabel } from "../../settings/relations/relation-targets";
import { ADDRESSED_EVENT, focusBreakPayloadOf, focusPayloadOf, mentionOf } from "../core/classify";
import type { BusEnvelope } from "../core/event-bus";
import { resolveTriggerFamily, type Tier2TriggerFamily } from "../core/trigger-family";
import { localIso, resolveTimezone } from "./state-snapshot";

/** The hold as this turn meets it: a requested reminder is spoken in a Focus that holds her voice. */
function doNotDisturbOn(env: BusEnvelope, core: StateCore): StateCore["do_not_disturb"] {
  const held = core.do_not_disturb;
  if (held?.replies !== "written" || core.output.voice !== "on" || !isTimeSensitive(env)) {
    return held;
  }
  return { ...held, replies: "spoken" };
}

export interface ContextProviders {
  /** The one StateSnapshot reader; absent only for a caller with no window state wired. */
  reader?: StateReader;
  /** The screenshot block; undefined when the switch is off or the capture failed. */
  getScreenshot?: () => Promise<InputContext["screenshot"] | undefined>;
  onScreenshotError?: (error: unknown) => void;
  getPrevious?: () => PreviousTurn | undefined;
  /** The switchable tools the window declares, with the switch state read at this turn. */
  getToolSwitches?: () => ClientContext["tool_switches"];
  /** The other presets' unheard lines, read once per turn. */
  getOverheard?: () => OverheardBlock[];
  /** The waiting Threads, read once per turn. */
  getThreadsWaiting?: () => ClientContext["threads_waiting"];
  /** The open letters, newest first, read once per turn. */
  getLetters?: () => ClientContext["letters"];
  /** Whether this app's window names are left out of the context now. */
  hiddenApp?: (app?: string) => boolean;
}

/** The other open characters' names as the prompt shows them: open presets except this window's own. */
function openCharactersOf(characters: CharacterEntry[]): string[] {
  return characters
    .filter((character) => character.open && !character.me)
    .map((character) => targetLabel(character.name));
}

interface BuiltContext {
  ctx: InputContext;
  clientContext: ClientContext;
  /** The overheard blocks this turn carries, for the caller to commit once the turn ends ok. */
  overheard: OverheardBlock[];
}

/** The text the user typed or spoke on this turn, absent on a turn the client fired by itself. */
export function userTextOf(env: BusEnvelope): string | undefined {
  const text = env.payload?.text;
  return typeof text === "string" ? text : undefined;
}

/** The images the user attached on this turn, absent when none came with it. */
export function userImagesOf(env: BusEnvelope): string[] | undefined {
  const images = env.payload?.images;
  return Array.isArray(images) && images.every((url) => typeof url === "string")
    ? (images as string[])
    : undefined;
}

/** The Threads the user attached to this turn's message, absent when none came with it. */
export function threadsAttachedOf(env: BusEnvelope): AttachedThread[] | undefined {
  const threads = env.payload?.threads_attached;
  return Array.isArray(threads) && threads.length > 0 ? (threads as AttachedThread[]) : undefined;
}

/** The dropped files and folders the user sent with this turn's message, absent when none came with it. */
export function filesAttachedOf(env: BusEnvelope): AttachedFile[] | undefined {
  const files = env.payload?.files_attached;
  return Array.isArray(files) && files.length > 0 ? (files as AttachedFile[]) : undefined;
}

/** The Skill command the user ran with this turn's message. */
export function skillOf(env: BusEnvelope): SkillTurn | undefined {
  const skill = env.payload?.skill as Partial<SkillTurn> | undefined;
  return typeof skill?.name === "string" &&
    typeof skill.body === "string" &&
    typeof skill.args === "string"
    ? { name: skill.name, body: skill.body, args: skill.args }
    : undefined;
}

/** The guide the user's help button named on this turn. */
export function guideKeyOf(env: BusEnvelope): GuideKey | undefined {
  const guide = env.payload?.guide;
  return isGuideKey(guide) ? guide : undefined;
}

interface Projection {
  readonly kind: TriggerMeta["kind"];
  /** When the envelope's `signals` payload reaches the trigger. */
  readonly signals: "always" | "tap_bored" | "waited_only";
  /** The one trigger field this family's payload fills, besides the cue. */
  readonly field?:
    | "milestone"
    | "screen"
    | "addressed"
    | "relation"
    | "focus"
    | "focus_break_ended"
    | "ui_resisted"
    | "ui_quit_cancelled"
    | "ui_control_changed"
    | "letter_thrown_away"
    | "window_kicked"
    | "noticed";
}

const TRIGGER_PROJECTION = {
  user_turn: { kind: "user", signals: "always" },
  idle_cue: { kind: "proactive", signals: "waited_only" },
  schedule_cue: { kind: "schedule", signals: "waited_only" },
  screen_app_switched: { kind: "proactive", signals: "waited_only", field: "screen" },
  screen_long_session: { kind: "proactive", signals: "waited_only", field: "screen" },
  touch: { kind: "touch", signals: "tap_bored" },
  moved: { kind: "moved", signals: "waited_only" },
  fell: { kind: "fell", signals: "waited_only" },
  self_fall_dropped: { kind: "fell", signals: "waited_only" },
  first_activity: { kind: "milestone", signals: "always", field: "milestone" },
  signals_timer_batch: { kind: "signals", signals: "always" },
  signals_thread_reaction: { kind: "signals", signals: "always" },
  signals_urgent: { kind: "signals", signals: "always" },
  addressed: { kind: "addressed", signals: "waited_only", field: "addressed" },
  relation_shift: { kind: "relation", signals: "waited_only", field: "relation" },
  focus_ended: { kind: "focus", signals: "waited_only", field: "focus" },
  focus_break_ended: { kind: "focus", signals: "waited_only", field: "focus_break_ended" },
  ui_resisted: { kind: "menu", signals: "waited_only", field: "ui_resisted" },
  ui_quit_cancelled: { kind: "menu", signals: "waited_only", field: "ui_quit_cancelled" },
  ui_control_changed: { kind: "control", signals: "waited_only", field: "ui_control_changed" },
  letter_thrown_away: { kind: "letter", signals: "waited_only", field: "letter_thrown_away" },
  window_kicked: { kind: "window", signals: "waited_only", field: "window_kicked" },
  noticed: { kind: "noticed", signals: "waited_only", field: "noticed" },
  noticed_urgent: { kind: "noticed", signals: "waited_only", field: "noticed" },
} satisfies Record<Tier2TriggerFamily, Projection>;

function projectionOf(env: BusEnvelope): Projection | undefined {
  const family = resolveTriggerFamily(env);
  return family === null ? undefined : TRIGGER_PROJECTION[family];
}

const fieldOf = (env: BusEnvelope): Projection["field"] => projectionOf(env)?.field;

function cueOf(env: BusEnvelope): TriggerMeta["cue"] | undefined {
  const payload = env.payload;
  return typeof payload?.cue_id === "string" && typeof payload?.label === "string"
    ? {
        label: payload.label,
        ...(typeof payload.context === "string" ? { context: payload.context } : {}),
      }
    : undefined;
}

/** The idle gap the envelope measured at fire, rounded to minutes. */
function idleElapsedOf(env: BusEnvelope): number | undefined {
  const gap = env.payload?.gap_ms;
  return typeof gap === "number" ? Math.round(gap / 60_000) : undefined;
}

function milestoneOf(env: BusEnvelope): TriggerMeta["milestone"] | undefined {
  if (fieldOf(env) !== "milestone") return undefined;
  const payload = env.payload;
  if (typeof payload?.name !== "string" || typeof payload?.local_time !== "string") {
    return undefined;
  }
  const lastTogether = payload.last_together;
  return {
    name: payload.name,
    local_time: payload.local_time,
    ...(typeof lastTogether === "number" || lastTogether === null
      ? { last_together: lastTogether }
      : {}),
  };
}

export function signalsOf(env: BusEnvelope): TriggerMeta["signals"] | undefined {
  const mode = projectionOf(env)?.signals ?? "waited_only";
  const carries =
    mode === "always" ||
    (mode === "tap_bored" && env.event_name === "proactive.tap_bored") ||
    Array.isArray(env.payload?.waited);
  if (!carries) return undefined;
  const signals = env.payload?.signals;
  if (!Array.isArray(signals)) return undefined;
  const grouped = signals.every(
    (group) =>
      group !== null &&
      typeof group === "object" &&
      Array.isArray((group as { items?: unknown }).items),
  );
  return grouped ? (signals as TriggerMeta["signals"]) : undefined;
}

function addressedOf(env: BusEnvelope): TriggerMeta["addressed"] | undefined {
  if (fieldOf(env) !== "addressed" || env.event_name !== ADDRESSED_EVENT) return undefined;
  const { name, line, user_message } = env.payload ?? {};
  const exchange = exchangeOf(env);
  return typeof name === "string" && typeof line === "string"
    ? {
        from: name,
        text: line,
        ts: env.ts,
        ...(typeof user_message === "string" ? { user_message } : {}),
        ...(exchange ? { exchange } : {}),
      }
    : undefined;
}

/** The exchange numbers release and the gate grant stamped, present only on an admitted addressed turn. */
function exchangeOf(env: BusEnvelope): NonNullable<TriggerMeta["addressed"]>["exchange"] {
  const raw = env.payload?.exchange;
  if (raw === null || typeof raw !== "object") return undefined;
  const { used, max } = raw as { used?: unknown; max?: unknown };
  return typeof used === "number" && typeof max === "number" && max > 0 ? { used, max } : undefined;
}

function screenOf(env: BusEnvelope): TriggerMeta["screen"] | undefined {
  if (fieldOf(env) !== "screen") return undefined;
  const payload = env.payload;
  if (
    (payload?.transition !== "app_switched" && payload?.transition !== "long_session") ||
    typeof payload?.dwell_min !== "number"
  ) {
    return undefined;
  }
  return {
    transition: payload.transition,
    ...(typeof payload.app === "string" ? { app: payload.app } : {}),
    ...(typeof payload.from_app === "string" ? { from_app: payload.from_app } : {}),
    ...(typeof payload.from_dwell_min === "number"
      ? { from_dwell_min: payload.from_dwell_min }
      : {}),
    dwell_min: payload.dwell_min,
  };
}

/** A prompt text field: strings pass through, other scalars stringify, and absent or blank values give none. */
function promptText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

const NOTICED_MOMENTS = ["settle", "came_back"] as const;

function noticedWindowOf(value: unknown): { app: string; title: string } | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const { app, title } = value as { app?: unknown; title?: unknown };
  return typeof app === "string" && typeof title === "string" ? { app, title } : undefined;
}

function noticedOf(env: BusEnvelope): TriggerMeta["noticed"] | undefined {
  if (fieldOf(env) !== "noticed") return undefined;
  const payload = env.payload;
  if (payload === undefined) return undefined;
  const { reason, label, applies, does, moment, window, earlier } = payload;
  const seen = NOTICED_MOMENTS.find((m) => m === moment);
  if (
    typeof reason !== "string" ||
    typeof label !== "string" ||
    typeof applies !== "string" ||
    !seen
  ) {
    return undefined;
  }
  const text = typeof does === "string" ? does : "";
  const now = noticedWindowOf(window);
  if (!now) return undefined;
  if (earlier === undefined) {
    return { reason, label, applies, does: text, moment: seen, window: now };
  }
  const past = noticedWindowOf(earlier);
  const day = (earlier as { day?: unknown }).day;
  if (!past || typeof day !== "string") return undefined;
  return {
    reason,
    label,
    applies,
    does: text,
    moment: seen,
    window: now,
    earlier: { ...past, day },
  };
}

function uiResistedOf(env: BusEnvelope): TriggerMeta["ui_resisted"] | undefined {
  if (fieldOf(env) !== "ui_resisted") return undefined;
  const action = promptText(env.payload?.action);
  return action === undefined ? undefined : { action };
}

function uiQuitCancelledOf(env: BusEnvelope): TriggerMeta["ui_quit_cancelled"] | undefined {
  return fieldOf(env) === "ui_quit_cancelled" ? true : undefined;
}

function uiControlChangedOf(env: BusEnvelope): TriggerMeta["ui_control_changed"] | undefined {
  if (fieldOf(env) !== "ui_control_changed") return undefined;
  const control = env.payload?.control;
  const value = promptText(env.payload?.value);
  return !isControlReactionKind(control) || value === undefined ? undefined : { control, value };
}

function letterThrownAwayOf(env: BusEnvelope): TriggerMeta["letter_thrown_away"] | undefined {
  if (fieldOf(env) !== "letter_thrown_away") return undefined;
  const { text, written_at, read_at, past } = env.payload ?? {};
  if (
    typeof text !== "string" ||
    typeof written_at !== "number" ||
    !Number.isFinite(written_at) ||
    !(read_at === null || (typeof read_at === "number" && Number.isFinite(read_at))) ||
    typeof past !== "boolean"
  ) {
    return undefined;
  }
  return { text, written_at, read_at, past };
}

function windowKickedOf(env: BusEnvelope): TriggerMeta["window_kicked"] | undefined {
  return fieldOf(env) === "window_kicked" ? true : undefined;
}

function durationOf(env: BusEnvelope): number | undefined {
  const duration = env.payload?.duration_s;
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0
    ? duration
    : undefined;
}

function heightOf(env: BusEnvelope): number | undefined {
  const height = env.payload?.height_px;
  return typeof height === "number" && Number.isFinite(height) ? height : undefined;
}

function landingOf(env: BusEnvelope): TriggerMeta["landing"] | undefined {
  const landedOn = env.payload?.landed_on;
  if (landedOn === "floor") return { surface: "floor" };
  if (landedOn !== "window") return undefined;
  const app = promptText(env.payload?.app);
  const windowTitle = promptText(env.payload?.window_title);
  return {
    surface: "window",
    ...(app !== undefined ? { app } : {}),
    ...(windowTitle !== undefined ? { window_title: windowTitle } : {}),
  };
}

function byUserOf(env: BusEnvelope): boolean | undefined {
  const byUser = env.payload?.by_user;
  return typeof byUser === "boolean" ? byUser : undefined;
}

function reactedOf(env: BusEnvelope): TriggerMeta["reacted"] | undefined {
  const raw = env.payload?.reacted;
  if (raw === null || typeof raw !== "object") return undefined;
  const { face, motion, said } = raw as { face?: unknown; motion?: unknown; said?: unknown };
  const reacted = {
    ...(typeof face === "string" && face !== "" ? { face } : {}),
    ...(typeof motion === "string" && motion !== "" ? { motion } : {}),
    ...(typeof said === "string" && said !== "" ? { said } : {}),
  };
  return Object.keys(reacted).length > 0 ? reacted : undefined;
}

function signalsUrgentOf(env: BusEnvelope, family: Tier2TriggerFamily): boolean {
  if (family === "signals_urgent" && env.event_name !== "signals.batch") return true;
  if (env.event_name.startsWith("signals.urgent")) return true;
  const groups = env.payload?.signals;
  return (
    Array.isArray(groups) &&
    groups.some(
      (group) =>
        group !== null &&
        typeof group === "object" &&
        (group as { envelope?: { delivery?: unknown } }).envelope?.delivery === "urgent",
    )
  );
}

function signalsHeldOf(env: BusEnvelope): boolean {
  return env.event_name === "signals.urgent_catchup";
}

function triggerKind(env: BusEnvelope): TriggerMeta["kind"] {
  return projectionOf(env)?.kind ?? "user";
}

/** relation.* — the attitudes the shift names, absent unless the payload carries two attitudes and a direction. */
function relationOf(env: BusEnvelope): TriggerMeta["relation"] | undefined {
  if (fieldOf(env) !== "relation") return undefined;
  const { from, to, direction } = env.payload ?? {};
  if (!isAttitude(from) || !isAttitude(to) || (direction !== "rose" && direction !== "fell")) {
    return undefined;
  }
  return { from, to, direction };
}

type WaitedItem = NonNullable<TriggerMeta["waited"]>[number];

/** The plain kind a waiting row shows; a screen reaction reads as `screen`, not its trigger kind. */
export function kindOf(item: WaitedItem): string {
  if (item.screen) return "screen";
  if (item.milestone) return "milestone";
  if (item.addressed) return "addressed";
  return item.kind;
}

export function labelOf(item: WaitedItem): string | undefined {
  if (item.screen) return item.screen.app ?? item.screen.transition;
  if (item.milestone) return item.milestone.name;
  if (item.addressed) return item.addressed.from;
  if (item.noticed) return item.noticed.label;
  return item.cue?.label;
}

/** One candidate envelope, projected like a trigger with its own fire time. */
export function waitedItemOf(env: BusEnvelope): WaitedItem {
  const cue = cueOf(env);
  const milestone = milestoneOf(env);
  const screen = screenOf(env);
  const noticed = noticedOf(env);
  const addressed = addressedOf(env);
  const relation = relationOf(env);
  const focus = focusPayloadOf(env);
  const focusBreakEnded = focusBreakPayloadOf(env);
  const uiResisted = uiResistedOf(env);
  const uiQuitCancelled = uiQuitCancelledOf(env);
  const uiControlChanged = uiControlChangedOf(env);
  const letterThrownAway = letterThrownAwayOf(env);
  const windowKicked = windowKickedOf(env);
  const idleElapsedMin = idleElapsedOf(env);
  const duration = durationOf(env);
  const height = heightOf(env);
  const landing = landingOf(env);
  const byUser = byUserOf(env);
  const reacted = reactedOf(env);
  const signals = signalsOf(env);
  const family = resolveTriggerFamily(env);
  const urgent = family !== null && signalsUrgentOf(env, family);
  const heldUntilNow = signalsHeldOf(env);
  return {
    kind: triggerKind(env),
    at: env.ts,
    ...(cue ? { cue } : {}),
    ...(milestone ? { milestone } : {}),
    ...(screen ? { screen } : {}),
    ...(noticed ? { noticed } : {}),
    ...(addressed ? { addressed } : {}),
    ...(relation ? { relation } : {}),
    ...(focus ? { focus } : {}),
    ...(focusBreakEnded ? { focus_break_ended: focusBreakEnded } : {}),
    ...(uiResisted ? { ui_resisted: uiResisted } : {}),
    ...(uiQuitCancelled ? { ui_quit_cancelled: uiQuitCancelled } : {}),
    ...(uiControlChanged ? { ui_control_changed: uiControlChanged } : {}),
    ...(letterThrownAway ? { letter_thrown_away: letterThrownAway } : {}),
    ...(windowKicked ? { window_kicked: windowKicked } : {}),
    ...(idleElapsedMin != null ? { idle_elapsed_min: idleElapsedMin } : {}),
    ...(duration !== undefined ? { duration_s: duration } : {}),
    ...(height !== undefined ? { height_px: height } : {}),
    ...(landing ? { landing } : {}),
    ...(byUser !== undefined ? { by_user: byUser } : {}),
    ...(reacted ? { reacted } : {}),
    ...(signals ? { signals } : {}),
    ...(urgent ? { urgent: true } : {}),
    ...(heldUntilNow ? { held_until_now: true } : {}),
  };
}

function waitedOf(env: BusEnvelope): NonNullable<TriggerMeta["waited"]> | undefined {
  const raw = env.payload?.waited;
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((member) => {
    const m = member as BusEnvelope;
    if (typeof (m as BusEnvelope | null)?.event_name !== "string" || typeof m.ts !== "number") {
      return [];
    }
    return [waitedItemOf(m)];
  });
}

function hideScreen(
  screen: NonNullable<ClientContext["trigger"]["screen"]>,
  hidden: (app?: string) => boolean,
): NonNullable<ClientContext["trigger"]["screen"]> {
  const next = { ...screen };
  if (next.app !== undefined && hidden(next.app)) delete next.app;
  if (next.from_app !== undefined && hidden(next.from_app)) delete next.from_app;
  return next;
}

function hideNoticed(
  noticed: NonNullable<ClientContext["trigger"]["noticed"]>,
  hidden: (app?: string) => boolean,
): NonNullable<ClientContext["trigger"]["noticed"]> {
  const { window, earlier, ...kept } = noticed;
  return {
    ...kept,
    ...(window && !hidden(window.app) ? { window } : {}),
    ...(earlier && !hidden(earlier.app) ? { earlier } : {}),
  };
}

function hideTriggerWindows<T extends ClientContext["trigger"] | WaitedItem>(
  trigger: T,
  hidden: (app?: string) => boolean,
): T {
  const out: Record<string, unknown> = { ...trigger };
  if (out.landing && hidden((out.landing as { app?: string }).app)) delete out.landing;
  if (out.screen) {
    out.screen = hideScreen(out.screen as NonNullable<ClientContext["trigger"]["screen"]>, hidden);
  }
  if (out.noticed) {
    out.noticed = hideNoticed(
      out.noticed as NonNullable<ClientContext["trigger"]["noticed"]>,
      hidden,
    );
  }
  if (Array.isArray(out.waited)) {
    out.waited = out.waited.map((item) => hideTriggerWindows(item as WaitedItem, hidden));
  }
  return out as T;
}

function hideExcludedWindows(
  context: ClientContext,
  hidden: (app?: string) => boolean,
): ClientContext {
  const out = { ...context };
  const frontmost = out.env.frontmost;
  if (frontmost && hidden(frontmost.app)) {
    const { frontmost: _frontmost, ...env } = out.env;
    out.env = env;
  }
  const posture = out.body_state?.posture;
  if (posture?.perched_on && hidden(posture.perched_on.app)) {
    const { perched_on: _perched, ...keptPosture } = posture;
    out.body_state = { ...out.body_state!, posture: keptPosture };
  }
  if (out.screenshot?.source.kind === "window" && hidden(out.screenshot.source.app)) {
    delete out.screenshot;
  }
  out.trigger = hideTriggerWindows(out.trigger, hidden);
  return out;
}

export function buildClientContext(
  ctx: InputContext,
  env: BusEnvelope,
  state: { body?: StateBody; frontmost?: FrontmostState; previous?: PreviousTurn } = {},
): ClientContext {
  const family = resolveTriggerFamily(env);
  const cue = cueOf(env);
  const idleElapsedMin = idleElapsedOf(env);
  const milestone = milestoneOf(env);
  const signals = signalsOf(env);
  const screen = screenOf(env);
  const noticed = noticedOf(env);
  const addressed = addressedOf(env);
  const relation = relationOf(env);
  const focus = focusPayloadOf(env);
  const focusBreakEnded = focusBreakPayloadOf(env);
  const uiResisted = uiResistedOf(env);
  const uiQuitCancelled = uiQuitCancelledOf(env);
  const uiControlChanged = uiControlChangedOf(env);
  const letterThrownAway = letterThrownAwayOf(env);
  const windowKicked = windowKickedOf(env);
  const duration = durationOf(env);
  const height = heightOf(env);
  const landing = landingOf(env);
  const byUser = byUserOf(env);
  const reacted = reactedOf(env);
  const urgent = family !== null && signalsUrgentOf(env, family);
  const heldUntilNow = signalsHeldOf(env);
  const waited = waitedOf(env);
  const guide = guideKeyOf(env);
  const mention = env.event_name === "user.text_submitted" ? mentionOf(env) : undefined;
  const screenshot = ctx.screenshot
    ? {
        enabled: ctx.screenshot.enabled,
        source: ctx.screenshot.source,
        ...(ctx.screenshot.blocked ? { blocked: true as const } : {}),
      }
    : undefined;

  // A turn that spoke to the end leaves nothing worth telling the backend.
  const badEnding =
    state.previous && (state.previous.ended === "interrupted" || state.previous.ended === "failed")
      ? state.previous
      : undefined;

  return {
    env: { ...ctx.env, ...(state.frontmost ? { frontmost: state.frontmost } : {}) },
    ...(screenshot ? { screenshot } : {}),
    ...(state.body ? { body_state: state.body } : {}),
    ...(badEnding ? { previous: badEnding } : {}),
    trigger: {
      kind: triggerKind(env),
      ...(guide ? { guide } : {}),
      ...(mention ? { mention } : {}),
      ...(cue ? { cue } : {}),
      ...(idleElapsedMin != null ? { idle_elapsed_min: idleElapsedMin } : {}),
      ...(milestone ? { milestone } : {}),
      ...(signals ? { signals } : {}),
      ...(screen ? { screen } : {}),
      ...(noticed ? { noticed } : {}),
      ...(addressed ? { addressed } : {}),
      ...(relation ? { relation } : {}),
      ...(focus ? { focus } : {}),
      ...(focusBreakEnded ? { focus_break_ended: focusBreakEnded } : {}),
      ...(uiResisted ? { ui_resisted: uiResisted } : {}),
      ...(uiQuitCancelled ? { ui_quit_cancelled: uiQuitCancelled } : {}),
      ...(uiControlChanged ? { ui_control_changed: uiControlChanged } : {}),
      ...(letterThrownAway ? { letter_thrown_away: letterThrownAway } : {}),
      ...(windowKicked ? { window_kicked: windowKicked } : {}),
      ...(duration !== undefined ? { duration_s: duration } : {}),
      ...(height !== undefined ? { height_px: height } : {}),
      ...(landing ? { landing } : {}),
      ...(byUser !== undefined ? { by_user: byUser } : {}),
      ...(reacted ? { reacted } : {}),
      ...(urgent ? { urgent: true } : {}),
      ...(heldUntilNow ? { held_until_now: true } : {}),
      ...(waited ? { at: env.ts, waited } : {}),
    },
  };
}

export async function buildContext(
  env: BusEnvelope,
  providers: ContextProviders,
): Promise<BuiltContext> {
  const core = providers.reader?.core(env.ts);
  const timezone = core?.timezone ?? resolveTimezone();
  const userText = userTextOf(env);
  const userImages = userImagesOf(env);
  const ctx: InputContext = {
    ...(userText !== undefined ? { user_text: userText } : {}),
    ...(userImages?.length ? { user_images: userImages } : {}),
    env: {
      timestamp: core?.time ?? localIso(env.ts, timezone),
      timezone,
    },
  };

  if (providers.getScreenshot) {
    try {
      const screenshot = await providers.getScreenshot();
      if (screenshot) ctx.screenshot = screenshot;
    } catch (error) {
      providers.onScreenshotError?.(error);
    }
  }

  const switches = providers.getToolSwitches?.();
  const overheard = providers.getOverheard?.() ?? [];
  const threadsWaiting = providers.getThreadsWaiting?.();
  const letters = providers.getLetters?.();
  const openCharacters = core ? openCharactersOf(core.characters) : [];
  const userTurn = triggerKind(env) === "user";
  const attached = userTurn ? threadsAttachedOf(env) : undefined;
  const filesAttached = userTurn ? filesAttachedOf(env) : undefined;
  const skill = userTurn ? skillOf(env) : undefined;
  const hidden = providers.hiddenApp;
  if (hidden && ctx.screenshot?.source.kind === "window" && hidden(ctx.screenshot.source.app)) {
    ctx.screenshot = undefined;
  }
  const built = buildClientContext(ctx, env, {
    body: core?.body,
    frontmost: core?.frontmost,
    previous: providers.getPrevious?.(),
  });
  const clientContext = {
    ...(hidden ? hideExcludedWindows(built, hidden) : built),
    ...(core?.do_not_disturb ? { do_not_disturb: doNotDisturbOn(env, core) } : {}),
    ...(core?.output ? { output: core.output } : {}),
    ...(switches?.length ? { tool_switches: switches } : {}),
    ...(overheard.length
      ? { overheard: overheard.map(({ preset, name, entries }) => ({ preset, name, entries })) }
      : {}),
    ...(core?.relations.length ? { relations: core.relations } : {}),
    ...(core?.mood ? { mood: core.mood } : {}),
    ...(letters?.length ? { letters } : {}),
    ...(core?.together ? { together: core.together } : {}),
    ...(openCharacters.length ? { open_characters: openCharacters } : {}),
    ...(threadsWaiting && threadsWaiting.total > 0 ? { threads_waiting: threadsWaiting } : {}),
    ...(attached ? { threads_attached: attached } : {}),
    ...(filesAttached ? { files_attached: filesAttached } : {}),
    ...(skill ? { skill } : {}),
  };

  return { ctx, clientContext, overheard };
}

export function imageDataUrlsOf(ctx: InputContext): string[] {
  return [
    ...(ctx.screenshot?.data_url ? [ctx.screenshot.data_url] : []),
    ...(ctx.user_images ?? []),
  ];
}
