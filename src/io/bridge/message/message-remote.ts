/**
 * The message window as the pet window sees it — the bubble and input half of
 * `Surfaces`, backed by the bridge instead of local DOM.
 *
 * An action's callback cannot cross the wire, so only its label travels and the
 * click comes back as `input-error-action` / `speech-action`. The sender built from
 * `surfaceOps` holds the replayed ops, so a window created after the fact can ask
 * for them with `ready` and catch up.
 */

import type { AttachmentLimits } from "../../../config/validators/guardrails";
import {
  type AttachedThread,
  type DroppedItem,
  isSameUtterance,
  type PlaybackOutcome,
  type SentencePlayback,
  type SkillCall,
  type UtteranceIdentity,
} from "../../../contract";
import { createLogger } from "../../../logger";
import type { BackendCommand } from "../../chat/websocket/websocket-frames";
import type {
  CommandReplyState,
  InputDraft,
  MessageBridge,
  SourceLine,
  UserQuote,
} from "./message-bridge";
import { createSurfaceSender } from "./surface-ops";
import type { ThingsAvailability, ThingsPick } from "./things";

/** In-place fix offered next to an inline error (e.g. "Open Advanced" on an unconfigured backend). */
export interface InputErrorAction {
  label: string;
  onClick(): void;
}

/** What an inline error offers: a fix button that opens settings, or the composer resending its own draft. */
export type InputErrorOffer = InputErrorAction | "retry";

/** In-place fix offered under the speech text (e.g. "Open Connection" on an unconfigured backend). */
export interface SpeechAction {
  label: string;
  /** Shows disabled while its work runs; a click does nothing. */
  busy?: boolean;
  onClick(): void;
}

/** Which line speech actions belong to, and how long they stay. */
export interface SpeechActionOptions {
  /** Shows them only while the bubble holds this utterance's line; an empty list then removes only that line's. */
  for?: UtteranceIdentity;
  /** The same for a side whose lines carry no identity: they belong to the line it shows, or to the one an aside covers. */
  tied?: boolean;
  /** Drops them after this long, and the bubble takes its dwell. */
  expiresMs?: number;
}

/** What the user sent from the message window: the text, images and Threads, and the Skill command it ran. */
type SubmitCallback = (
  text: string,
  images: string[],
  threads: AttachedThread[],
  skill?: SkillCall,
) => void;

/** The half of `Surfaces` the message window owns, plus the dock request it can raise. */
export interface RemoteSurfaces {
  /** A card waits in her Ask window: the message window's plate shows it. */
  setWaiting(waiting: boolean): void;
  setCommands(list: BackendCommand[]): void;
  showCommandReply(reply: CommandReplyState): void;
  onCommand(cb: (name: string, args: string) => boolean): void;
  onCommandReplyClose(cb: () => void): void;
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
  ): void;
  /** Shows the line a parking beginSpeech set aside, fully revealed, with its deferred state. No-op with none parked. */
  restoreSpeech(): void;
  /** One closed sentence, with the number the voice gave it; the identity stays on her side. */
  pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void;
  endSpeech(opts?: { defer?: boolean }): void;
  finishSpeech(outcome?: PlaybackOutcome): void;
  /** One sentence of the line started playing, ended, or was skipped unheard. */
  speechPlayback(event: SentencePlayback): void;
  hideSpeech(): void;
  /** Opens the message window's bubble with the user's message quoted on its first line. */
  quoteUser(quote: UserQuote): void;
  /** Shows the turn's signal groups as source lines on the message window's bubble. */
  quoteSignals(lines: SourceLine[]): void;
  /** Shows why she spoke on the message window's bubble: a self-started turn's trigger line. */
  quoteTrigger(text: string): void;
  /** Hands the quoted turn's bubble to its dwell. */
  settleQuote(): void;
  /** Drops the quoted line from the message window's bubble. */
  clearQuote(): void;
  /** Opens the message window's input, and replaces its draft when one is given. Held until the window reports its input open. */
  summonInput(draft?: InputDraft): void;
  dismissInput(): void;
  /** Asks the message window for its draft; it answers an open or opening input against this id. */
  handOverInput(id: number): void;
  /** Empties the message window's draft, open or closed. */
  clearInput(): void;
  /** A hand-over's answer: the request id it answers, and its draft or null when it held none. */
  onInputDraft(cb: (reply: { id: number; draft: InputDraft | null }) => void): void;
  /** The last open state the message window reported. */
  isInputOpen(): boolean;
  setBusy(busy: boolean): void;
  /** The character window's Things to do availability, for the message window's list. */
  setThingsAvailability(value: ThingsAvailability): void;
  /** Opens the Things to do list beside the message window's input once that input is open. */
  openThings(): void;
  /** A Things to do pick the message window sent. */
  onThingsPick(cb: (pick: ThingsPick) => void): void;
  /** The character's name the message window's plate and backlog show. */
  setName(name: string): void;
  showInputError(message: string, action?: InputErrorOffer): void;
  /** Offers in-place buttons under the current speech; an empty list drops the ones shown. */
  showSpeechActions(actions: readonly SpeechAction[], opts?: SpeechActionOptions): void;
  setAttachmentLimits(limits: AttachmentLimits): void;
  /** Puts a sent message back into the message window's composer when it is open and empty. */
  restoreInput(text: string, images: string[]): void;
  /** Main's attached Threads, drawn as chips in the message window's composer. */
  setThreads(threads: AttachedThread[]): void;
  /** The character window's dropped items, drawn as pills in the message window's composer. */
  setFilePills(items: DroppedItem[]): void;
  /** A drop pill's × in the message window, answered in the character window. */
  onFileRemove(cb: (token: string) => void): void;
  onSubmit(cb: SubmitCallback): void;
  onStop(cb: () => void): void;
  /** The message window's composer composing state; returns an unsubscribe function. */
  onComposingChange(cb: (composing: boolean) => void): () => void;
  /** The dock button on the message window's plate. */
  onDock(cb: () => void): void;
  /** A surface in the message window asking for the settings panel. */
  onOpenSettings(cb: () => void): void;
  dispose(): void;
}

export function createRemoteSurfaces(
  bridge: MessageBridge,
  opts?: { holdSummon?: boolean },
): RemoteSurfaces {
  const log = createLogger("message-remote");
  const submitHandlers: SubmitCallback[] = [];
  const stopHandlers: Array<() => void> = [];
  const composingHandlers: Array<(composing: boolean) => void> = [];
  const dockHandlers: Array<() => void> = [];
  const openSettingsHandlers: Array<() => void> = [];
  const commandReplyCloseHandlers: Array<() => void> = [];
  const commandHandlers: Array<(name: string, args: string) => boolean> = [];
  const fileRemoveHandlers: Array<(token: string) => void> = [];
  const thingsPickHandlers: Array<(pick: ThingsPick) => void> = [];
  const inputDraftHandlers: Array<(reply: { id: number; draft: InputDraft | null }) => void> = [];
  let inputOpen = false;
  // The last summon until the window reports its input open, or a dismiss, hand-over or clear drops it.
  let heldSummon: { draft: InputDraft | null } | null = null;
  let pendingErrorAction: (() => void) | null = null;
  let speechActionClicks: Array<() => void> = [];
  // The utterance of the line the message window shows, and of the one an aside line stands over.
  let shownLine: UtteranceIdentity | undefined;
  let parkedLine: UtteranceIdentity | undefined;
  // The line with buttons of its own there; an aside covers it and it comes back with them.
  let tiedLine: UtteranceIdentity | undefined;
  // The message window may report its input late, so its remote holds the last summon.
  const holdSummon = opts?.holdSummon ?? true;

  const sender = createSurfaceSender((op) => bridge.emitSurface(op));

  const unlisten = bridge.onControl((op) => {
    switch (op.op) {
      case "command-reply-close":
        for (const cb of commandReplyCloseHandlers) cb();
        break;
      case "command":
        for (const cb of commandHandlers) cb(op.name, op.args);
        break;
      case "submit":
        for (const cb of submitHandlers)
          cb(op.text, op.images, op.threads, ...(op.skill ? [op.skill] : []));
        break;
      case "stop":
        for (const cb of stopHandlers) cb();
        break;
      case "file-remove":
        if (typeof op.token === "string") for (const cb of fileRemoveHandlers) cb(op.token);
        break;
      case "composing":
        if (typeof op.composing === "boolean") for (const cb of composingHandlers) cb(op.composing);
        break;
      case "input-open":
        inputOpen = op.open;
        if (op.open) heldSummon = null;
        break;
      case "input-draft":
        for (const cb of inputDraftHandlers) cb({ id: op.id, draft: op.draft ?? null });
        break;
      case "input-error-action":
        pendingErrorAction?.();
        break;
      case "speech-action":
        speechActionClicks[op.index]?.();
        break;
      case "things":
        for (const cb of thingsPickHandlers) cb(op.pick);
        break;
      case "open-settings":
        for (const cb of openSettingsHandlers) cb();
        break;
      case "dock":
        for (const cb of dockHandlers) cb();
        break;
      case "ready":
        sender.replay();
        // A window that came late still gets the summon, after everything the sender replays.
        if (heldSummon) sender.methods.summonInput(heldSummon.draft ?? undefined);
        break;
      default: {
        const unhandled: never = op;
        void unhandled;
      }
    }
  });

  return {
    ...sender.methods,
    onFileRemove(cb) {
      fileRemoveHandlers.push(cb);
    },
    summonInput(draft) {
      sender.methods.summonInput(draft);
      // A summon with no draft keeps the draft a held summon already carries.
      if (holdSummon && !inputOpen) heldSummon = { draft: draft ?? heldSummon?.draft ?? null };
    },
    dismissInput() {
      heldSummon = null;
      sender.methods.dismissInput();
    },
    handOverInput(id) {
      if (heldSummon) {
        const { draft } = heldSummon;
        heldSummon = null;
        for (const cb of inputDraftHandlers) cb({ id, draft });
      }
      sender.methods.handOverInput(id);
    },
    clearInput() {
      heldSummon = null;
      sender.methods.clearInput();
    },
    onInputDraft(cb) {
      inputDraftHandlers.push(cb);
    },
    onCommandReplyClose(cb) {
      commandReplyCloseHandlers.push(cb);
    },
    onCommand(cb) {
      commandHandlers.push(cb);
    },
    beginSpeech(identity, opts) {
      if (opts?.aside !== true) tiedLine = undefined;
      if (tiedLine === undefined) speechActionClicks = [];
      if (opts?.parks !== "keep") parkedLine = opts?.parks === "new" ? shownLine : undefined;
      shownLine = identity;
      sender.methods.beginSpeech(identity, opts);
    },
    restoreSpeech() {
      shownLine = parkedLine;
      parkedLine = undefined;
      sender.methods.restoreSpeech();
    },
    hideSpeech() {
      speechActionClicks = [];
      shownLine = undefined;
      parkedLine = undefined;
      tiedLine = undefined;
      sender.methods.hideSpeech();
    },
    quoteUser(quote) {
      // The user's message clears her line there.
      shownLine = undefined;
      tiedLine = undefined;
      sender.methods.quoteUser(quote);
    },
    isInputOpen() {
      return inputOpen;
    },
    setBusy(value) {
      log.info("busy_emit", { busy: value });
      sender.methods.setBusy(value);
    },
    showInputError(message, action) {
      pendingErrorAction = typeof action === "object" ? action.onClick : null;
      sender.methods.showInputError(message, action);
    },
    showSpeechActions(actions, opts) {
      // The message window's lines carry no identity, so the line is checked on this side.
      const line = opts?.for;
      if (line && !isSameUtterance(shownLine, line) && !isSameUtterance(tiedLine, line)) return;
      tiedLine = actions.length > 0 ? line : undefined;
      speechActionClicks = actions.map((a) => a.onClick);
      sender.methods.showSpeechActions(actions, opts);
    },
    onSubmit(cb) {
      submitHandlers.push(cb);
    },
    onStop(cb) {
      stopHandlers.push(cb);
    },
    onComposingChange(cb) {
      composingHandlers.push(cb);
      return () => {
        const index = composingHandlers.indexOf(cb);
        if (index >= 0) composingHandlers.splice(index, 1);
      };
    },
    onDock(cb) {
      dockHandlers.push(cb);
    },
    onThingsPick(cb) {
      thingsPickHandlers.push(cb);
    },
    onOpenSettings(cb) {
      openSettingsHandlers.push(cb);
    },
    dispose() {
      unlisten();
      submitHandlers.length = 0;
      commandHandlers.length = 0;
      commandReplyCloseHandlers.length = 0;
      stopHandlers.length = 0;
      composingHandlers.length = 0;
      dockHandlers.length = 0;
      openSettingsHandlers.length = 0;
      pendingErrorAction = null;
      speechActionClicks = [];
      inputDraftHandlers.length = 0;
      fileRemoveHandlers.length = 0;
      thingsPickHandlers.length = 0;
      heldSummon = null;
    },
  };
}
