/**
 * Cross-window settings bridge — a typed bus linking the pop-out settings window ↔ main window.
 *
 * The localStorage `storage` event does not propagate reliably between Tauri webview windows,
 * so each channel here rides the cross-window bridge core.
 */

import type { HitTestKnobs } from "../../config/validators/avatar/types";
import { EMOTION_IDS } from "../../config/validators/emotion-registry";
import type { AttachedThread, EmotionId, GuideKey, ScreenRect, SkillCall } from "../../contract";
import {
  type Attitude,
  isAttitude,
  isResistibleAction,
  type RelationPreview,
  type ResistibleAction,
} from "../../contract/types";
import { createLogger } from "../../logger";
import type { BasePace } from "../../settings/active-hours/base-pace-settings";
import { PACES } from "../../settings/active-hours/spans";
import type { SettingsFocus, SettingsTab } from "../../settings/panels/settings-tabs";
import { isSettingsFocus, isSettingsTab } from "../../settings/panels/settings-tabs";
import { isRestChoice, type RestChoice, type RestState } from "../../settings/rest/rest-choices";
import type { FocusBreak } from "../../settings/rest/rest-settings";
import type { WebSocketClientState } from "../chat/websocket/websocket-client";
import type { DelegationItem } from "../chat/websocket/websocket-frames";
import { isGuideKey } from "../guide/guide-docs";
import type { VoiceInputState } from "../voice/stt-vad";
import { type BridgeTransport, createBridgeCore, type WindowKind } from "./core/bridge-core";
import { type Channel, type ChannelMethods, createChannelMethods } from "./core/channel-table";
import type { MessageControlOp } from "./message/message-bridge";
import type { MessageSurfaceOp } from "./message/surface-ops";
import type { ReasoningState } from "./reasoning/reasoning-store";

const log = createLogger("settings-bridge");

/** A stage spot's size becomes her window's: a guard on that IPC input, wider than the spot's 373 × 560 to 600 × 900. */
const SPOT_PT = { min: 100, max: 2000 };

interface VoiceStateSnapshot {
  state: VoiceInputState;
}

/** A settings Play press: the entry and the exact clip to preview on this preset's pet. */
export interface MotionPreview {
  id: string;
  clip: string;
}

/** A Try press: one filler line to say on this preset's pet with its voice, face and switch state. */
export interface FillerPreview {
  id: string;
  text: string;
  emotion: EmotionId | null;
  voiceOn: boolean;
  reconnect?: true;
}

/** A Stop press: the line asked for by `id` ends. */
export interface FillerPreviewStop {
  id: string;
}

/** What became of one Try press. `noVoiceDirection` marks a line said with no direction for its emotion. */
export interface FillerPreviewEnded {
  id: string;
  result: "spoken" | "off" | "unreachable" | "failed" | "busy" | "away" | "cut";
  noVoiceDirection?: true;
}

/** The pet window's receipt for one Try request, sent before anything else. */
export interface FillerPreviewReceived {
  id: string;
}

/** A Help-section press: the guide asked for and the request text in the pressing window's language. */
export interface HelpGuideRequest {
  guide: GuideKey;
  text: string;
}

export interface PresetChange {
  active: string;
}

/** A pet window asking the open settings window of `preset` (null: the main one) to show `page` and focus `focus`. */
export interface SettingsPageRequest {
  preset: string | null;
  page?: SettingsTab;
  focus?: SettingsFocus;
}

/** The stage's spot where her window docks, in screen points, and the settings window's scale. */
export interface StageSpot extends ScreenRect {
  scale: number;
}

/** A settings window's stage spot for the pet window of `preset` (null: main's); null while minimised. */
export interface SettingsStage {
  preset: string | null;
  spot: StageSpot | null;
}

/** One character's reply named another open character; emitted once that reply's playback ended. */
export interface CharacterAddressed {
  /** The speaker's preset id. */
  from: string;
  /** The speaker's preset name. */
  name: string;
  /** The named character's preset id. */
  to: string;
  text: string;
  ts: number;
  user_message?: string;
}

/** The unified chat window routes one user message to one preset's pet window. */
export interface UserTurnRouted {
  sendId: string;
  /** The receiving preset id. */
  to: string;
  text: string;
  mention?: "character" | "everyone";
  via?: "voice";
  /** The Threads the message's composer showed attached. */
  threads?: AttachedThread[];
  /** The Skill command the message ran; the receiving pet window reads its body. */
  skill?: SkillCall;
}

/** Main's recognized speech for the unified chat window. */
export interface VoiceSegment {
  text: string;
}

/** A pet window's user turn for one send id is over, or never started. */
export interface UserTurnDone {
  sendId: string;
  /** The reporting preset id. */
  preset: string;
}

/** One message-window op a pet window sent, stamped with its preset. */
export interface SpeechStream {
  preset: string;
  op: MessageSurfaceOp;
}

/** The Threads window's top-level tabs. */
export type ThreadsTab = "threads" | "terminal";

/** Main asking the Threads window to open on `tab`, grown out of the chip at `chip` (screen points) when there is one. */
export interface ThreadsOpen {
  chip?: ScreenRect;
  /** Her body box in screen points (with outer-frame y and height); the window opens beside it when given. */
  pet?: ScreenRect;
  tab?: ThreadsTab;
  /** A Thread id to select on an automatic open. */
  thread?: string;
  /** `false` opens or raises the window without taking keyboard focus. */
  focus?: false;
  /** The id of an automatic request; the window answers it with ThreadsPresented. */
  present?: string;
}

/** The Threads window toggling a Thread in main's chat input, or a chip's × removing it. */
export interface ThreadsAttachRequest {
  op: "toggle" | "remove";
  thread: AttachedThread;
}

/** The Threads attached to main's chat input. */
export interface ThreadsAttached {
  threads: AttachedThread[];
}

/** The Threads window reporting that the automatic request `present` finished. */
export interface ThreadsPresented {
  present: string;
}

/** Which pet window a Character menu serves: main's, or a bound character's. */
export type MenuKind = "main" | "bound";

/** The held pill's rectangle in her window's px. */
export type MenuHoldRect = { x: number; y: number; width: number; height: number };

/** Where the Quit take is: confirm in place, or the phase of the take with the held pill's rectangle in her window's px. */
export type MenuHold =
  | { phase: "in_place" }
  | { phase: "reach" }
  | { phase: "carry" | "held" | "return"; rect: MenuHoldRect };

/** What the Character menu shows of her pet window's stores. */
export interface MenuState {
  talk: boolean;
  /** Things to do beside her input: busy while a turn runs, null while the Unified chat window shows, whose composer has no list. */
  things: "ready" | "busy" | null;
  /** What holds her own turns now; null while nothing does. */
  rest: RestState | null;
  /** The break after a Focus; absent while none runs. */
  focusBreak?: Pick<FocusBreak, "endsAt">;
  clickThrough: boolean;
  listen: boolean;
  unified: boolean;
  bodies: readonly { id: string; label: string }[];
  body: string;
  voices: readonly { id: string; label: string }[];
  voice: string;
  pace: BasePace;
  /** The waiting Threads. */
  waiting: number;
  /** The open letters not read yet. */
  lettersUnread: number;
  /** Her attitude toward the user; null while Relations are off. */
  attitude: Attitude | "none" | null;
  /** The picks this open may resist; absent when none. */
  resistibleActions?: readonly ResistibleAction[];
  /** The Quit take's progress; absent when no take is running. */
  hold?: MenuHold;
}

/** One pick a row turns into in place, which asks once more before it runs. */
export interface MenuRowChoice {
  id: string;
  label: string;
  question: string;
  note: string;
  /** The button that runs it, named by its verb. */
  confirm: string;
}

/** One pill of a menu whose rows the feature that opened it writes. */
export interface MenuRow {
  id: string;
  /** Its sticker icon's name. */
  icon: string;
  label: string;
  /** The small second line. */
  value?: string;
  /** `trouble` draws what is wrong with its fix as the value; `failed` draws the value as a failure. */
  tone?: "trouble" | "failed";
  /** The menu closes before the pick runs. */
  closes?: true;
  /** Toggle state: `true` takes the rose fill; `"mixed"` is on globally but not sending now. */
  checked?: boolean | "mixed";
  choices?: readonly MenuRowChoice[];
}

/** A one-column menu in the Character menu window whose content its pet window writes. */
export interface MenuRows {
  /** The menu's accessible name. */
  label: string;
  /** The line above the pills; absent while a `trouble` row tells the state. */
  status?: string;
  /** A second muted line under `status`, such as the last picture sent. */
  substatus?: string;
  rows: readonly MenuRow[];
  /** What a screen reader hears once when it changes; empty while there is nothing to tell. */
  announcement: string;
}

/** A pick in the Character menu window, run by the pet window that opened it. */
export type CharacterMenuAction =
  | { action: "talk" | "clickThrough" | "listen" | "unified"; value: boolean }
  | { action: "rest"; value: RestChoice | "end" }
  | { action: "body" | "voice"; value: string }
  | { action: "pace"; value: BasePace }
  | { action: "settings"; value?: "character" | "voice" }
  | { action: "threads"; value: ThreadsTab }
  | { action: "things" | "stepAside" | "letters" | "reset" | "turnOff" | "quit"; value?: undefined }
  | { action: "take"; value: "left" | "right" }
  | { action: "putBack"; value?: undefined }
  | { action: "hover"; value: "slot" | "held" | null }
  | { action: "row"; value: string };

/** One exchange between a pet window and the Character menu window; `id` (`<pet label>#<n>`) names the open. */
export type CharacterMenu =
  | {
      type: "open";
      id: string;
      kind: MenuKind;
      name: string;
      state: MenuState | MenuRows;
      /** Her window, in screen points. */
      frame: ScreenRect;
      /** The work area of her monitor, in screen points. */
      workArea: ScreenRect;
      /** Where the columns start, in her window's px. */
      head: number;
      /** Her head's top, where her name sits, in her window's px. */
      nameTop: number;
      /** Where the columns enter from and leave toward, in her window's px. */
      chest: { x: number; y: number };
      hitTest: HitTestKnobs;
    }
  | { type: "state"; id: string; state: MenuState | MenuRows }
  | { type: "close"; id: string }
  | { type: "shown"; id: string }
  | ({ type: "action"; id: string } & CharacterMenuAction)
  | { type: "resisted"; id: string; action: ResistibleAction }
  | { type: "closed"; id: string; refocus: boolean };

/** The unified chat window's error action, Backend command or Command reply close for one preset. */
export interface SpeechStreamControl {
  preset: string;
  op: Extract<
    MessageControlOp,
    { op: "input-error-action" | "command" | "command-reply-close" | "composing" }
  >;
}

const isString = (v: unknown): v is string => typeof v === "string";
const isOptional = (v: unknown, test: (v: unknown) => boolean): boolean =>
  v === undefined || test(v);
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNonEmptyString = (v: unknown): v is string => isString(v) && v !== "";
const isFillerPreviewResult = (v: unknown): v is FillerPreviewEnded["result"] =>
  v === "spoken" ||
  v === "off" ||
  v === "unreachable" ||
  v === "failed" ||
  v === "busy" ||
  v === "away" ||
  v === "cut";
const isThreadsTab = (v: unknown): v is ThreadsTab => v === "threads" || v === "terminal";
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isNonNegative = (v: unknown): v is number => isFiniteNumber(v) && v >= 0;
const isSentenceIndex = (v: unknown): v is number => isNonNegative(v) && Number.isInteger(v);
const isBasePace = (v: unknown): v is BasePace =>
  v !== "off" && (PACES as readonly unknown[]).includes(v);

function screenRect(v: unknown): ScreenRect | undefined {
  const { x, y, width, height } = (v ?? {}) as Record<string, unknown>;
  return [x, y, width, height].every(isFiniteNumber)
    ? ({ x, y, width, height } as ScreenRect)
    : undefined;
}

function menuOptions(v: unknown): { id: string; label: string }[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const options = v.map((o) => {
    const { id, label } = (o ?? {}) as Record<string, unknown>;
    return isString(id) && isString(label) ? { id, label } : undefined;
  });
  return options.every((o) => o !== undefined) ? options : undefined;
}

/** The Quit take's hold rebuilt from its fields; undefined when malformed. */
function menuHold(v: unknown): MenuHold | undefined {
  const { phase, rect } = (v ?? {}) as Record<string, unknown>;
  if (phase === "in_place" || phase === "reach") return { phase };
  if (phase !== "carry" && phase !== "held" && phase !== "return") return undefined;
  const r = screenRect(rect);
  return r ? { phase, rect: r } : undefined;
}

/** The Rest state rebuilt from its fields; null while nothing holds her, undefined when malformed. */
function restState(v: unknown): RestState | null | undefined {
  if (v === null) return null;
  const { kind, choice, startedAt, endsAt } = (v ?? {}) as Record<string, unknown>;
  if (kind !== "rest" && kind !== "focus" && kind !== "quiet") return undefined;
  if (!isOptional(choice, isRestChoice)) return undefined;
  if (!isOptional(startedAt, isFiniteNumber) || !isOptional(endsAt, isFiniteNumber))
    return undefined;
  return {
    kind,
    ...(choice === undefined ? {} : { choice: choice as RestChoice }),
    ...(startedAt === undefined ? {} : { startedAt: startedAt as number }),
    ...(endsAt === undefined ? {} : { endsAt: endsAt as number }),
  };
}

/** The break rebuilt from its fields; undefined when malformed. */
function menuBreak(v: unknown): MenuState["focusBreak"] {
  const { endsAt } = (v ?? {}) as Record<string, unknown>;
  if (!isFiniteNumber(endsAt)) return undefined;
  return { endsAt };
}

function menuState(v: unknown): MenuState | undefined {
  const s = (v ?? {}) as Record<string, unknown>;
  const bodies = menuOptions(s.bodies);
  const voices = menuOptions(s.voices);
  const rest = restState(s.rest);
  const { talk, things, clickThrough, listen, unified, body, voice, pace, waiting, attitude } = s;
  const { lettersUnread, resistibleActions, hold, focusBreak } = s;
  if (rest === undefined || ![talk, clickThrough, listen, unified].every(isBool)) return undefined;
  if (things !== null && things !== "ready" && things !== "busy") return undefined;
  if (!bodies || !voices || !isString(body) || !isString(voice)) return undefined;
  if (!isBasePace(pace) || !isFiniteNumber(waiting) || !isNonNegative(lettersUnread))
    return undefined;
  if (attitude !== null && attitude !== "none" && !isAttitude(attitude)) return undefined;
  if (
    resistibleActions !== undefined &&
    !(Array.isArray(resistibleActions) && resistibleActions.every(isResistibleAction))
  )
    return undefined;
  const parsedHold = hold === undefined ? undefined : menuHold(hold);
  if (hold !== undefined && parsedHold === undefined) return undefined;
  const parsedBreak = focusBreak === undefined ? undefined : menuBreak(focusBreak);
  if (focusBreak !== undefined && parsedBreak === undefined) return undefined;
  return {
    talk,
    things,
    rest,
    clickThrough,
    listen,
    unified,
    bodies,
    body,
    voices,
    voice,
    pace,
    waiting,
    lettersUnread,
    attitude,
    ...(resistibleActions === undefined
      ? {}
      : { resistibleActions: resistibleActions as ResistibleAction[] }),
    ...(parsedHold === undefined ? {} : { hold: parsedHold }),
    ...(parsedBreak === undefined ? {} : { focusBreak: parsedBreak }),
  } as MenuState;
}

const isMenuRowChoice = (v: unknown): boolean => {
  const { id, label, question, note, confirm } = (v ?? {}) as Record<string, unknown>;
  return isNonEmptyString(id) && [label, question, note, confirm].every(isString);
};

const isMenuRow = (v: unknown): boolean => {
  const { id, icon, label, value, tone, closes, checked, choices } = (v ?? {}) as Record<
    string,
    unknown
  >;
  return (
    isNonEmptyString(id) &&
    [icon, label].every(isString) &&
    isOptional(value, isString) &&
    isOptional(tone, (t) => t === "trouble" || t === "failed") &&
    isOptional(closes, (c) => c === true) &&
    isOptional(checked, (c) => typeof c === "boolean" || c === "mixed") &&
    isOptional(choices, (c) => Array.isArray(c) && c.every(isMenuRowChoice))
  );
};

function menuRows(v: unknown): MenuRows | undefined {
  const { label, status, substatus, rows, announcement } = (v ?? {}) as Record<string, unknown>;
  if (
    !isString(label) ||
    !isString(announcement) ||
    !isOptional(status, isString) ||
    !isOptional(substatus, isString)
  )
    return undefined;
  if (!Array.isArray(rows) || !rows.every(isMenuRow)) return undefined;
  return {
    label,
    ...(status === undefined ? {} : { status }),
    ...(substatus === undefined ? {} : { substatus }),
    rows,
    announcement,
  } as MenuRows;
}

/** A menu's content: her Character menu's state, or a menu of rows. */
const menuContent = (v: unknown): MenuState | MenuRows | undefined =>
  Array.isArray((v as { rows?: unknown } | null)?.rows) ? menuRows(v) : menuState(v);

function hitTestKnobs(v: unknown): HitTestKnobs | undefined {
  const k = (v ?? {}) as Record<string, unknown>;
  const { hysteresis_margin_px, poll_interval_ms, debounce_samples, alpha_threshold } = k;
  return [hysteresis_margin_px, poll_interval_ms, debounce_samples, alpha_threshold].every(
    isFiniteNumber,
  )
    ? ({
        hysteresis_margin_px,
        poll_interval_ms,
        debounce_samples,
        alpha_threshold,
      } as HitTestKnobs)
    : undefined;
}

/** Each pick's value test: a boolean toggle, a Rest choice or end, an option id, a pace, a page, a tab, or none. */
const MENU_ACTION_VALUES: Record<CharacterMenuAction["action"], (v: unknown) => boolean> = {
  talk: isBool,
  rest: (v) => v === "end" || isRestChoice(v),
  things: (v) => v === undefined,
  stepAside: (v) => v === undefined,
  clickThrough: isBool,
  listen: isBool,
  unified: isBool,
  body: isString,
  voice: isString,
  pace: isBasePace,
  settings: (v) => v === undefined || v === "character" || v === "voice",
  threads: isThreadsTab,
  letters: (v) => v === undefined,
  reset: (v) => v === undefined,
  turnOff: (v) => v === undefined,
  quit: (v) => v === undefined,
  take: (v) => v === "left" || v === "right",
  putBack: (v) => v === undefined,
  hover: (v) => v === "slot" || v === "held" || v === null,
  row: isNonEmptyString,
};

/** The message rebuilt from its fields, or undefined when one is outside the contract. */
function characterMenu(v: unknown): CharacterMenu | undefined {
  const m = (v ?? {}) as Record<string, unknown>;
  const { id } = m;
  if (!isNonEmptyString(id)) return undefined;
  switch (m.type) {
    case "open": {
      const { kind, name, head, nameTop } = m;
      const state = menuContent(m.state);
      const frame = screenRect(m.frame);
      const workArea = screenRect(m.workArea);
      const hitTest = hitTestKnobs(m.hitTest);
      const { x, y } = (m.chest ?? {}) as Record<string, unknown>;
      if ((kind !== "main" && kind !== "bound") || !isString(name)) return undefined;
      if (!state || !frame || !workArea || !hitTest) return undefined;
      if (![head, nameTop, x, y].every(isFiniteNumber)) return undefined;
      return {
        type: "open",
        id,
        kind,
        name,
        state,
        frame,
        workArea,
        head: head as number,
        nameTop: nameTop as number,
        chest: { x: x as number, y: y as number },
        hitTest,
      };
    }
    case "state": {
      const state = menuContent(m.state);
      return state ? { type: "state", id, state } : undefined;
    }
    case "close":
    case "shown":
      return { type: m.type, id };
    case "action": {
      const { action, value } = m;
      const valid = Object.hasOwn(MENU_ACTION_VALUES, action as string)
        ? MENU_ACTION_VALUES[action as CharacterMenuAction["action"]](value)
        : false;
      if (!valid) return undefined;
      return {
        type: "action",
        id,
        action,
        ...(value === undefined ? {} : { value }),
      } as CharacterMenu;
    }
    case "resisted":
      return isResistibleAction(m.action) ? { type: "resisted", id, action: m.action } : undefined;
    case "closed":
      return isBool(m.refocus) ? { type: "closed", id, refocus: m.refocus } : undefined;
    default:
      return undefined;
  }
}

/** The Thread rebuilt from its three fields, or undefined when one is not a string or the id is empty. */
function attachedThread(v: unknown): AttachedThread | undefined {
  const { id, source, title } = (v ?? {}) as Record<string, unknown>;
  return isNonEmptyString(id) && isString(source) && isString(title)
    ? { id, source, title }
    : undefined;
}

/** Every Thread of the list rebuilt, or undefined when it is not a list of Threads. */
function attachedThreads(v: unknown): AttachedThread[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const threads = v.map(attachedThread);
  return threads.every((t) => t !== undefined) ? (threads as AttachedThread[]) : undefined;
}

function skillCall(v: unknown): SkillCall | undefined {
  if (v === null || typeof v !== "object") return undefined;
  const { name, pluginId, args } = v as Record<string, unknown>;
  if (!isString(name) || !isString(args)) return undefined;
  if (pluginId === undefined) return { name, args };
  return isString(pluginId) ? { name, pluginId, args } : undefined;
}

function isQuote(v: unknown): boolean {
  if (v === null || typeof v !== "object") return false;
  const q = v as Record<string, unknown>;
  return (
    isString(q.text) &&
    (q.via === "text" || q.via === "voice") &&
    typeof q.images === "number" &&
    isOptional(q.mention, (m) => m === "character" || m === "everyone") &&
    isOptional(q.threads, (t) => Array.isArray(t) && t.every(isString)) &&
    isOptional(q.skill, isString)
  );
}

function isSourceLine(v: unknown): boolean {
  if (v === null || typeof v !== "object") return false;
  const l = v as Record<string, unknown>;
  return (
    (l.delivery === "urgent" || l.delivery === "batched") && isString(l.source) && isString(l.text)
  );
}

/** The ops the speech stream carries, each with its fields' declared types. */
function isStreamOp(v: unknown): v is MessageSurfaceOp {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  switch (o.op) {
    case "commands":
      return (
        Array.isArray(o.commands) &&
        o.commands.every((cmd) => {
          if (cmd === null || typeof cmd !== "object") return false;
          const c = cmd as Record<string, unknown>;
          return isString(c.name) && isString(c.description) && isString(c.args);
        })
      );
    case "command-reply": {
      if (o.reply === null || typeof o.reply !== "object") return false;
      const reply = o.reply as Record<string, unknown>;
      return (
        reply.kind === "clear" ||
        (isString(reply.name) &&
          isOptional(reply.speaker, isString) &&
          (reply.kind === "pending" || (reply.kind === "settled" && isString(reply.text))))
      );
    }
    case "begin":
      return isOptional(o.aside, isBool) && isOptional(o.parks, (v) => v === "new" || v === "keep");
    case "push":
      return isString(o.text) && isOptional(o.sentence, isSentenceIndex);
    case "playback": {
      if (o.event === null || typeof o.event !== "object") return false;
      const event = o.event as Record<string, unknown>;
      if (!isSentenceIndex(event.sentence)) return false;
      if (event.type === "start") return isNonNegative(event.durationMs);
      return event.type === "end" || event.type === "skip";
    }
    case "end":
      return isOptional(o.defer, isBool);
    case "finish":
    case "hide":
    case "restore":
    case "settle-quote":
    case "clear-quote":
    case "summon-input":
      return true;
    case "quote":
      return isQuote(o.quote);
    case "quote-signals":
      return Array.isArray(o.lines) && o.lines.every(isSourceLine);
    case "quote-trigger":
      return isString(o.text);
    case "busy":
      return isBool(o.busy);
    case "threads":
      return attachedThreads(o.threads) !== undefined;
    case "restore-input":
      return isString(o.text) && Array.isArray(o.images) && o.images.every(isString);
    case "name":
      return isString(o.name);
    case "input-error":
      return (
        isString(o.message) &&
        isOptional(
          o.action,
          (a) => a !== null && typeof a === "object" && isString((a as { label?: unknown }).label),
        )
      );
    default:
      return false;
  }
}

export const channels = {
  /** A pet window's message ops for the unified chat window; delivered to every window. */
  SpeechStream: {
    name: "yui://speech-stream",
    scope: "shared",
    read(event, deliver: (event: SpeechStream) => void) {
      if (event === null || typeof event !== "object") return;
      const { preset, op } = event as Partial<SpeechStream>;
      if (isString(preset) && preset && isStreamOp(op)) deliver({ preset, op });
    },
  },
  /** The unified chat window asking every pet window to restate its name, busy state, commands and Command reply. */
  SpeechStreamAsk: { name: "yui://speech-stream-ask", scope: "shared" },
  /** The unified chat window's stop button or its answer to speech onset: every pet window stops its
   * running turn and speech. */
  StopTurns: { name: "yui://stop-turns", scope: "shared" },
  /** The user started speaking, with barge-in on, while the unified chat window shows; that window answers like its stop button while a character runs. */
  SpeechOnset: { name: "yui://speech-onset", scope: "shared" },
  /** The unified chat window's controls; delivered to every window, receivers filter on `preset`. */
  SpeechStreamControl: {
    name: "yui://speech-stream-control",
    scope: "shared",
    read(event, deliver: (event: SpeechStreamControl) => void) {
      if (event === null || typeof event !== "object") return;
      const { preset, op } = event as Partial<SpeechStreamControl>;
      if (!isString(preset) || !preset || !op) return;
      if (op.op === "input-error-action" || op.op === "command-reply-close")
        deliver({ preset, op: { op: op.op } });
      else if (op.op === "command" && isString(op.name) && isString(op.args))
        deliver({ preset, op: { op: "command", name: op.name, args: op.args } });
      else if (op.op === "composing" && isBool(op.composing))
        deliver({ preset, op: { op: "composing", composing: op.composing } });
    },
  },
  /** A pet window asking an open settings window to show its character and page; delivered to every window, receivers filter on `preset`. */
  SettingsPage: {
    name: "yui://settings-page",
    scope: "shared",
    read(request, deliver: (request: SettingsPageRequest) => void) {
      if (request === null || typeof request !== "object") return;
      const { preset, page, focus } = request as Partial<
        Record<keyof SettingsPageRequest, unknown>
      >;
      if (preset !== null && !isString(preset)) return;
      if (focus !== undefined && !isSettingsFocus(focus)) return;
      if (page === undefined) deliver({ preset });
      else if (isSettingsTab(page)) deliver({ preset, page, ...(focus ? { focus } : {}) });
    },
  },
  /** A settings window's stage spot; delivered to every window, pet windows filter on `preset`. */
  SettingsStage: {
    name: "yui://settings-stage",
    scope: "shared",
    read(stage, deliver: (stage: SettingsStage) => void) {
      const { preset, spot } = (stage ?? {}) as Record<string, unknown>;
      if (preset !== null && !isString(preset)) return;
      if (spot === null) {
        deliver({ preset, spot });
        return;
      }
      const { x, y, width, height, scale } = (spot ?? {}) as Record<string, unknown>;
      const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
      const sane = (v: unknown): boolean => finite(v) && v >= SPOT_PT.min && v <= SPOT_PT.max;
      if (
        ![x, y, scale].every(finite) ||
        !((scale as number) > 0) ||
        !sane(width) ||
        !sane(height)
      ) {
        log.warn("settings_stage_spot_dropped", { spot });
        return;
      }
      deliver({ preset, spot: { x, y, width, height, scale } as StageSpot });
    },
  },
  /** A pet window asking every settings window to send its stage spot again. */
  SettingsStageAsk: { name: "yui://settings-stage-ask", scope: "shared" },
  /** The settings window asking main's pet window to open Developer Tools; delivered to every window, bound pet windows ignore it. */
  OpenDevtools: { name: "yui://open-devtools", scope: "shared" },
  /** Main's Threads chip opening the Threads window. */
  ThreadsOpen: {
    name: "yui://threads-open",
    scope: "shared",
    read(request, deliver: (request: ThreadsOpen) => void) {
      const { chip, pet, tab, thread, focus, present } = (request ?? {}) as Record<string, unknown>;
      const { x, y, width, height } = (chip ?? {}) as Record<string, unknown>;
      const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
      if (chip !== undefined && ![x, y, width, height].every(finite)) return;
      const petRect = pet === undefined ? undefined : screenRect(pet);
      if (pet !== undefined && (!petRect || petRect.width <= 0 || petRect.height <= 0)) return;
      if (tab !== undefined && !isThreadsTab(tab)) return;
      if (thread !== undefined && !isNonEmptyString(thread)) return;
      if (focus !== undefined && focus !== false) return;
      if (present !== undefined && !isNonEmptyString(present)) return;
      deliver({
        ...(chip === undefined ? {} : { chip: { x, y, width, height } as ScreenRect }),
        ...(petRect ? { pet: petRect } : {}),
        ...(tab === undefined ? {} : { tab }),
        ...(thread === undefined ? {} : { thread }),
        ...(focus === undefined ? {} : { focus }),
        ...(present === undefined ? {} : { present }),
      });
    },
  },
  /** The Threads window or a chip's × asking main to change its attached Threads. */
  ThreadsAttachRequest: {
    name: "yui://threads-attach-request",
    scope: "shared",
    read(request, deliver: (request: ThreadsAttachRequest) => void) {
      const { op, thread } = (request ?? {}) as Record<string, unknown>;
      const attached = attachedThread(thread);
      if ((op === "toggle" || op === "remove") && attached) deliver({ op, thread: attached });
    },
  },
  /** Main's attached Threads, sent on every change and on the Threads window's ready. */
  ThreadsAttached: {
    name: "yui://threads-attached",
    scope: "shared",
    read(event, deliver: (event: ThreadsAttached) => void) {
      const threads = attachedThreads((event as Partial<ThreadsAttached> | null)?.threads);
      if (threads) deliver({ threads });
    },
  },
  /** The Threads window reporting it has booted. */
  ThreadsReady: { name: "yui://threads-ready", scope: "shared" },
  /** The Threads window is hidden again, after its close or a failed open; the chip leaves its open state. */
  ThreadsClosed: { name: "yui://threads-closed", scope: "shared" },
  /** The Threads window reporting that an automatic open or raise finished: shown and grown, or brought forward. */
  ThreadsPresented: {
    name: "yui://threads-presented",
    scope: "shared",
    read(report, deliver: (report: ThreadsPresented) => void) {
      const present = (report as Partial<ThreadsPresented> | null)?.present;
      if (isNonEmptyString(present)) deliver({ present });
    },
  },
  /** A bound pet window's Character menu asking main to open the Threads window on `tab`. */
  ThreadsOpenRequest: {
    name: "yui://threads-open-request",
    scope: "shared",
    encode: (tab: ThreadsTab) => ({ tab }),
    read(request, deliver: (tab: ThreadsTab) => void) {
      const tab = (request as { tab?: unknown } | null)?.tab;
      if (isThreadsTab(tab)) deliver(tab);
    },
  },
  SettingsChanged: {
    name: "yui://settings-changed",
    scope: "shared",
    // The receiver gets the sender's kind; the emit sends nothing.
    encode: () => undefined,
    read: (_payload, deliver: (from: WindowKind) => void, from) => deliver(from),
  },
  MouthPreview: {
    name: "yui://mouth-preview",
    scope: "preset",
    read: (v: number | null, deliver: (mouthOpen: number | null) => void) => deliver(v ?? null),
  },
  MotionPreview: {
    name: "yui://motion-preview",
    scope: "preset",
    read: (v: unknown, deliver: (preview: MotionPreview) => void) => {
      const { id, clip } = (v ?? {}) as { id?: unknown; clip?: unknown };
      if (isNonEmptyString(id) && isNonEmptyString(clip)) deliver({ id, clip });
    },
  },
  /** The settings window's Try press: a line to say on this preset's pet, filtered by preset id. */
  FillerPreview: {
    name: "yui://filler-preview",
    scope: "preset",
    read(v: unknown, deliver: (preview: FillerPreview) => void) {
      const { id, text, emotion, voiceOn, reconnect } = (v ?? {}) as Record<string, unknown>;
      if (!isNonEmptyString(id) || !isString(text) || !isBool(voiceOn)) return;
      if (
        emotion !== null &&
        (typeof emotion !== "string" || !EMOTION_IDS.has(emotion as EmotionId))
      )
        return;
      if (reconnect !== undefined && reconnect !== true) return;
      deliver({
        id,
        text,
        emotion: emotion as EmotionId | null,
        voiceOn,
        ...(reconnect === true ? { reconnect: true as const } : {}),
      });
    },
  },
  /** The settings window's Stop press for one Try id, filtered by preset id. */
  FillerPreviewStop: {
    name: "yui://filler-preview-stop",
    scope: "preset",
    read(v: unknown, deliver: (stop: FillerPreviewStop) => void) {
      const { id } = (v ?? {}) as { id?: unknown };
      if (isNonEmptyString(id)) deliver({ id });
    },
  },
  /** The pet window's one answer to a Try press, filtered by preset id. */
  FillerPreviewEnded: {
    name: "yui://filler-preview-ended",
    scope: "preset",
    read(v: unknown, deliver: (ended: FillerPreviewEnded) => void) {
      const { id, result, noVoiceDirection } = (v ?? {}) as Record<string, unknown>;
      if (!isNonEmptyString(id) || !isFillerPreviewResult(result)) return;
      if (noVoiceDirection !== undefined && noVoiceDirection !== true) return;
      deliver({
        id,
        result,
        ...(noVoiceDirection === true ? { noVoiceDirection: true as const } : {}),
      });
    },
  },
  /** The pet window's receipt for a Try press, filtered by preset id. */
  FillerPreviewReceived: {
    name: "yui://filler-preview-received",
    scope: "preset",
    read(v: unknown, deliver: (received: FillerPreviewReceived) => void) {
      const { id } = (v ?? {}) as { id?: unknown };
      if (isNonEmptyString(id)) deliver({ id });
    },
  },
  /** The user relation slider sends both ends of each crossing, including its final value on release. */
  RelationPreview: {
    name: "yui://relation-preview",
    scope: "preset",
    read: (v: unknown, deliver: (preview: RelationPreview) => void) => {
      const { from, to } = (v ?? {}) as { from?: unknown; to?: unknown };
      if ((from === "none" || isAttitude(from)) && (to === "none" || isAttitude(to))) {
        deliver({ from, to });
      }
    },
  },
  VoiceSet: {
    name: "yui://voice-set",
    scope: "shared",
    read: (v: boolean, deliver: (on: boolean) => void) => deliver(!!v),
  },
  VoiceState: {
    name: "yui://voice-state",
    scope: "shared",
    read: (s: VoiceStateSnapshot, deliver: (snapshot: VoiceStateSnapshot) => void) => deliver(s),
  },
  /** Where the WebSocket client stands. Only the window that owns the socket emits it. */
  WebSocketState: {
    name: "yui://websocket-state",
    scope: "preset",
    read: (s: WebSocketClientState, deliver: (state: WebSocketClientState) => void) => deliver(s),
    mirror: {
      ask: "WebSocketStateAsk" as const,
      initial: { kind: "disconnected" } as WebSocketClientState,
    },
  },
  /** A window with no socket of its own asking the owner to state where it stands. */
  WebSocketStateAsk: { name: "yui://websocket-state-ask", scope: "preset" },
  /** A window with no socket of its own asking the owner to start a new conversation. */
  WebSocketReset: { name: "yui://websocket-reset", scope: "preset" },
  /** A window closed the preset's running conversation; that preset's pet window greets. */
  SessionReset: {
    name: "yui://session-reset",
    scope: "preset",
    read(presetId, deliver: (presetId: string) => void) {
      if (typeof presetId === "string") deliver(presetId);
    },
  },
  /** The Connection tab connected; this preset's pet window greets. */
  FirstConversationConnected: { name: "yui://first-conversation-connected", scope: "preset" },
  /** General's First conversation row asked for a replay; this preset's pet window replays the first conversation. */
  FirstConversationReplay: { name: "yui://first-conversation-replay", scope: "preset" },
  /** A window with no socket of its own asking the owner to open the socket now. */
  WebSocketReconnect: { name: "yui://websocket-reconnect", scope: "preset" },
  /** The delegations list the WebSocket client last fed. Only the window that owns the socket emits it. */
  Delegations: {
    name: "yui://delegations",
    scope: "preset",
    read: (items: DelegationItem[], deliver: (items: DelegationItem[]) => void) =>
      deliver(Array.isArray(items) ? items : []),
    mirror: { ask: "DelegationsAsk" as const, initial: [] as DelegationItem[] },
  },
  /** A window with no socket of its own asking the owner to send the current list. */
  DelegationsAsk: { name: "yui://delegations-ask", scope: "preset" },
  /** The reasoning state the WebSocket client last fed. Only the window that owns the socket emits it. */
  Reasoning: {
    name: "yui://reasoning",
    scope: "preset",
    read(state, deliver: (state: ReasoningState) => void) {
      if (state === null || typeof state !== "object") return;
      const s = state as Partial<ReasoningState>;
      if (typeof s.text !== "string" || typeof s.live !== "boolean") return;
      deliver(s as ReasoningState);
    },
    mirror: { ask: "ReasoningAsk" as const, initial: { text: "", live: false } as ReasoningState },
  },
  /** A window with no socket of its own asking the owner to send the current reasoning state. */
  ReasoningAsk: { name: "yui://reasoning-ask", scope: "preset" },
  /** The push-to-talk accelerator the OS refused; main publishes it and the settings window mirrors it. */
  PushToTalkRefused: {
    name: "yui://push-to-talk-refused",
    scope: "shared",
    read(value, deliver: (value: string | null) => void) {
      if (value === null || isString(value)) deliver(value);
    },
    mirror: { ask: "PushToTalkRefusedAsk" as const, initial: null as string | null },
  },
  /** A settings window asking main for the refused push-to-talk accelerator. */
  PushToTalkRefusedAsk: { name: "yui://push-to-talk-refused-ask", scope: "shared" },
  /** A window with no input source of its own asking the pet window to submit a guide request. */
  HelpGuide: {
    name: "yui://help-guide",
    scope: "preset",
    read(request, deliver: (request: HelpGuideRequest) => void) {
      const r = (request ?? {}) as Partial<HelpGuideRequest>;
      if (isGuideKey(r.guide) && typeof r.text === "string")
        deliver({ guide: r.guide, text: r.text });
    },
  },
  /** The active preset after a window edited the registry; a window booted on another one reloads. Settles once sent. */
  PresetChanged: {
    name: "yui://preset-changed",
    scope: "shared",
    settled: true,
    read(change, deliver: (change: PresetChange) => void) {
      const active = (change as Partial<PresetChange> | null)?.active;
      if (typeof active === "string" && active) deliver({ active });
    },
  },
  PetWindowsChanged: { name: "yui://pet-windows-changed", scope: "shared", settled: true },
  /** A character's reply named this preset; delivered to every window, receivers filter on `to`. */
  CharacterAddressed: {
    name: "yui://character-addressed",
    scope: "shared",
    read(event, deliver: (event: CharacterAddressed) => void) {
      if (event === null || typeof event !== "object") return;
      const e = event as Partial<CharacterAddressed>;
      if (
        typeof e.from === "string" &&
        typeof e.name === "string" &&
        typeof e.to === "string" &&
        typeof e.text === "string" &&
        typeof e.ts === "number"
      ) {
        deliver({
          from: e.from,
          name: e.name,
          to: e.to,
          text: e.text,
          ts: e.ts,
          ...(typeof e.user_message === "string" ? { user_message: e.user_message } : {}),
        });
      }
    },
  },
  /** The unified chat window's message for one preset; delivered to every window, receivers filter on `to`. */
  UserTurnRouted: {
    name: "yui://user-turn-routed",
    scope: "shared",
    read(event, deliver: (event: UserTurnRouted) => void) {
      if (event === null || typeof event !== "object") return;
      const e = event as Partial<UserTurnRouted>;
      if (typeof e.sendId !== "string" || typeof e.to !== "string" || typeof e.text !== "string")
        return;
      const mention = e.mention === "character" || e.mention === "everyone" ? e.mention : undefined;
      if (e.mention !== undefined && mention === undefined) return;
      if (e.via !== undefined && e.via !== "voice") return;
      const threads = e.threads === undefined ? undefined : attachedThreads(e.threads);
      if (e.threads !== undefined && threads === undefined) return;
      const skill = e.skill === undefined ? undefined : skillCall(e.skill);
      if (e.skill !== undefined && skill === undefined) return;
      deliver({
        sendId: e.sendId,
        to: e.to,
        text: e.text,
        ...(mention ? { mention } : {}),
        ...(e.via ? { via: e.via } : {}),
        ...(threads ? { threads } : {}),
        ...(skill ? { skill } : {}),
      });
    },
  },
  /** Main's recognized speech while the unified chat window shows; that window routes it. */
  VoiceSegment: {
    name: "yui://voice-segment",
    scope: "shared",
    read(event, deliver: (event: VoiceSegment) => void) {
      const text = (event as Partial<VoiceSegment> | null)?.text;
      if (isString(text) && text) deliver({ text });
    },
  },
  /** A pet window's user turn for one send id is over; the unified chat window advances its sequence. */
  UserTurnDone: {
    name: "yui://user-turn-done",
    scope: "shared",
    read(event, deliver: (event: UserTurnDone) => void) {
      if (event === null || typeof event !== "object") return;
      const e = event as Partial<UserTurnDone>;
      if (typeof e.sendId === "string" && typeof e.preset === "string") {
        deliver({ sendId: e.sendId, preset: e.preset });
      }
    },
  },
  /** The Character menu window's opens, closes and picks; delivered to every window, receivers filter on `id`. */
  CharacterMenu: {
    name: "yui://character-menu",
    scope: "shared",
    read(message, deliver: (message: CharacterMenu) => void) {
      const valid = characterMenu(message);
      if (valid) deliver(valid);
    },
  },
} satisfies Record<string, Channel>;

export type SettingsBridge = ChannelMethods<typeof channels> & {
  /** Settles once every listener registered so far is in place. */
  listening(): Promise<void>;
  dispose(): void;
};

export function createSettingsBridge(
  transport: BridgeTransport | undefined,
  opts: { windowKind: WindowKind },
): SettingsBridge {
  const core = createBridgeCore(transport, opts.windowKind);
  return {
    ...createChannelMethods(core, channels),
    listening: core.listening,
    dispose: core.dispose,
  };
}
