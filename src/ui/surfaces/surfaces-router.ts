/**
 * One Surfaces selects the local pet or remote message window for speech and input. While the
 * unified chat window shows, the character's chat — its lines, asides, quotes and input — goes to
 * the speech stream instead, and only notices stay on the character's own bubble. Tool status, the
 * feet anchor and the overlay element stay local because they belong to the character. Submit and
 * stop callbacks register once and fire from whichever side the user types on.
 */

import type { SentencePlayback } from "../../contract";
import type { RemoteSurfaces } from "../../io/bridge/message/message-remote";
import type { ThingsAvailability, ThingsPick } from "../../io/bridge/message/things";
import { skillCommandName } from "../../io/mcp-host/skill-commands";
import type { MessageWindowMode } from "../../settings/panels/message-window-settings";
import type { UnifiedShown } from "../../settings/unified/unified-shown";
import type { SkillSubmitHandler } from "../commands/command-input";
import type { BubbleLook } from "../message/speech-bubble";
import { createSubmitGateRunner, type GatedSubmitHandler, type SubmitGate } from "./submit-gate";
import type { DraftSurfaces, Surfaces, SurfacesPopover } from "./surfaces";

/** The surfaces router adds the send gate and its gated submit to the composer's `Surfaces`. */
export interface RoutedSurfaces extends Omit<Surfaces, "onSubmit"> {
  /** Register a submit callback that also receives the files its send activated. */
  onSubmit(cb: GatedSubmitHandler): void;
  /** Set the send gate that activates the held files before a submit, or drop it. */
  setSubmitGate(gate: SubmitGate | null): void;
  /** Subscribes to the line occupying the character window's own bubble; returns the unsubscribe. */
  onLineChange(listener: (line: { look: BubbleLook } | null) => void): () => void;
  /** Calls back true when the character window's own bubble shows something, false on every hide; returns the unsubscribe. */
  onShown(listener: (shown: boolean) => void): () => void;
  /** Whether the character window's own bubble is on the screen now. */
  isOnScreen(): boolean;
  /** The pet input's popover host, when the window's input has a leading button. */
  readonly popover: SurfacesPopover["popover"];
  /** The character window's Things to do availability, for the message window's list. */
  setThingsAvailability(value: ThingsAvailability): void;
  /** Opens the input her chat uses with the Things to do list beside it; `openHere` opens the character window's list. Never asked while the unified window shows, whose composer has no list. */
  summonThings(openHere: () => void): void;
  /** Registers a listener for a Things to do pick the message window sends. */
  onThingsPick(cb: (pick: ThingsPick) => void): void;
}

interface SurfacesRouterOptions {
  local: DraftSurfaces & Partial<SurfacesPopover>;
  remote: RemoteSurfaces;
  /** The speech stream to the unified chat window. */
  stream: RemoteSurfaces;
  getMode(): MessageWindowMode;
  subscribeMode(cb: (mode: MessageWindowMode) => void): () => void;
  shown: UnifiedShown;
}

type SpeechSide = Pick<
  Surfaces,
  | "beginSpeech"
  | "restoreSpeech"
  | "pushSpeech"
  | "endSpeech"
  | "finishSpeech"
  | "speechPlayback"
  | "hideSpeech"
  | "quoteUser"
  | "quoteSignals"
  | "quoteTrigger"
  | "settleQuote"
  | "clearQuote"
>;

type LineSide = Pick<
  Surfaces,
  | "beginSpeech"
  | "restoreSpeech"
  | "pushSpeech"
  | "endSpeech"
  | "finishSpeech"
  | "speechPlayback"
  | "hideSpeech"
>;

export function createSurfacesRouter({
  local,
  remote,
  stream,
  getMode,
  subscribeMode,
  shown,
}: SurfacesRouterOptions): RoutedSurfaces {
  const speech = (): SpeechSide & Pick<Surfaces, "showSpeechActions"> =>
    getMode() === "popped" ? remote : local;
  const input = (): Pick<
    Surfaces,
    "summonInput" | "dismissInput" | "isInputOpen" | "showInputError" | "restoreInput"
  > => (getMode() === "popped" ? remote : local);
  // The side the current line began on: the stream, the pet side (local or remote by the mode), or none once dropped.
  let lineSide: "stream" | "pet" | "none" = "pet";
  let chatLine = false;
  let commandSide: Pick<Surfaces, "showCommandReply"> | undefined;
  const noLine: LineSide = {
    beginSpeech() {},
    restoreSpeech() {},
    pushSpeech() {},
    endSpeech() {},
    finishSpeech() {},
    speechPlayback() {},
    hideSpeech() {},
  };
  const line = (): LineSide =>
    lineSide === "stream" ? stream : lineSide === "pet" ? speech() : noLine;
  const quote = (): SpeechSide => (shown.get() ? stream : speech());
  // The concrete side a parking begin drew on, kept apart from the line's side so restore reaches the same box.
  type ParkSide = "local" | "remote" | "stream";
  let parkSide: ParkSide | null = null;
  const sideFor = (side: ParkSide) =>
    side === "stream" ? stream : side === "remote" ? remote : local;
  // The one routing rule for a line: a chat line goes to the unified stream while it shows, else her side by the mode.
  const routeOf = (chat: boolean): ParkSide =>
    shown.get() && chat ? "stream" : getMode() === "popped" ? "remote" : "local";

  // Composing follows the same route as a chat line: only the live side's state reaches the renderer.
  let composing = false;
  const composingHandlers: Array<(composing: boolean) => void> = [];
  const emitComposing = (next: boolean): void => {
    if (next === composing) return;
    composing = next;
    for (const cb of composingHandlers) cb(next);
  };
  const onSideComposing =
    (side: ParkSide) =>
    (next: boolean): void => {
      if (routeOf(true) !== side) return;
      emitComposing(next);
    };
  const stopComposing = [
    local.onComposingChange(onSideComposing("local")),
    remote.onComposingChange(onSideComposing("remote")),
    stream.onComposingChange(onSideComposing("stream")),
  ];

  const submitHandlers: GatedSubmitHandler[] = [];
  const submitGate = createSubmitGateRunner();
  // The side that sent also takes the failure: its error line and its text back.
  const submitOn =
    (side: Pick<Surfaces, "showInputError" | "restoreInput">): SkillSubmitHandler =>
    (text, images, threads, skill) => {
      submitGate.submit(
        (files) => {
          for (const cb of submitHandlers) cb(text, images, threads, skill, files);
        },
        (message) => {
          side.showInputError(message);
          side.restoreInput(skill ? `/${skillCommandName(skill)} ${text}`.trimEnd() : text, images);
        },
      );
    };
  let submitWired = false;
  const wireSubmit = (): void => {
    if (submitWired) return;
    submitWired = true;
    local.onSubmit(submitOn(local));
    remote.onSubmit(submitOn(remote));
  };

  // Speech left behind on the side being abandoned would hang there with nothing to dismiss it,
  // and a typing session follows the user across rather than closing under them.
  // The store also carries the window position, so only a real mode change moves anything.
  // A dock's reply moves a draft only while its id is the awaited one.
  let nextInputDraftId = 1;
  let awaitedInputDraftId: number | null = null;
  remote.onInputDraft(({ id, draft }) => {
    if (id !== awaitedInputDraftId) return;
    awaitedInputDraftId = null;
    local.summonInput(draft ?? undefined);
  });
  let lastMode = getMode();
  const unsubscribeMode = subscribeMode((mode) => {
    if (mode === lastMode) return;
    // A break-off's parked line stays on the side it began on; leaving that side drops the restore.
    parkSide = null;
    lastMode = mode;
    emitComposing(false);
    // The unified window takes over the input, so nothing is carried across.
    if (shown.get()) return;
    (mode === "popped" ? local : remote).hideSpeech();
    if (mode === "popped") {
      // An awaited dock reply is dropped when the input heads the other way.
      awaitedInputDraftId = null;
      if (!local.isInputOpen()) return;
      const draft = local.takeDraft();
      local.dismissInput();
      remote.summonInput(draft ?? undefined);
      return;
    }
    // A dock opens the pet input at once, then asks the message window to hand its draft back.
    if (remote.isInputOpen()) local.summonInput();
    awaitedInputDraftId = nextInputDraftId++;
    remote.handOverInput(awaitedInputDraftId);
  });
  const unsubscribeShown = shown.subscribe((on) => {
    // The unified window takes the line over, so a parked pet line has no box to come back to.
    parkSide = null;
    emitComposing(false);
    if (!on) return;
    // A chat line already under way on the character's bubble shows from its next line, in the unified window.
    if (lineSide === "pet" && chatLine) lineSide = "none";
    // The unified window draws its own composer: both drafts are dropped, not moved.
    awaitedInputDraftId = null;
    local.hideSpeech();
    remote.hideSpeech();
    local.takeDraft();
    if (local.isInputOpen()) local.dismissInput();
    remote.clearInput();
  });

  return {
    el: local.el,
    chipColumn: local.chipColumn,
    askChipSlot: local.askChipSlot,
    popover: local.popover ?? null,
    setThingsAvailability: (value) => remote.setThingsAvailability(value),
    onThingsPick: (cb) => remote.onThingsPick(cb),
    // Her cards answer in her Ask window; the plate on either side and the chip on her pet window show that one waits.
    setAsks(frames) {
      local.setAsks(frames);
      remote.setWaiting(frames.length > 0);
    },

    beginSpeech(...args) {
      chatLine = args[0] !== undefined || args[1]?.aside === true || args[1]?.parks !== undefined;
      lineSide = routeOf(chatLine) === "stream" ? "stream" : "pet";
      if (args[1]?.parks === "new") parkSide = routeOf(chatLine);
      line().beginSpeech(...args);
    },
    restoreSpeech() {
      if (parkSide === null) return;
      if (routeOf(true) !== parkSide) return;
      sideFor(parkSide).restoreSpeech();
      parkSide = null;
    },
    pushSpeech: (...args) => line().pushSpeech(...args),
    endSpeech: (...args) => line().endSpeech(...args),
    finishSpeech: (...args) => line().finishSpeech(...args),
    speechPlayback: (event: SentencePlayback) => line().speechPlayback(event),
    hideSpeech: () => line().hideSpeech(),
    onLineChange: (listener) => local.onLineChange(listener),
    onShown: (listener) => local.onShown(listener),
    isOnScreen: () => local.isOnScreen(),
    // Her own bubble leans toward her Ask window; the message window has no such neighbour.
    leanTail: local.leanTail,
    showSpeechActions: (...args) => speech().showSpeechActions(...args),
    quoteUser: (q) => quote().quoteUser(q),
    quoteSignals: (lines) => quote().quoteSignals(lines),
    quoteTrigger: (text) => quote().quoteTrigger(text),
    settleQuote: () => quote().settleQuote(),
    clearQuote: () => quote().clearQuote(),

    showTool: local.showTool,
    finishTool: local.finishTool,
    hideTool: local.hideTool,
    setToolHidden: local.setToolHidden,

    // The unified composer is always open, so it takes the summons, the errors and a failed send; there is nothing to dismiss.
    summonInput: () => (shown.get() ? stream : input()).summonInput(),
    summonThings(openHere) {
      const isPopped = getMode() === "popped";
      input().summonInput();
      if (isPopped) remote.openThings();
      else openHere();
    },
    dismissInput() {
      if (!shown.get()) input().dismissInput();
    },
    isInputOpen: () => shown.get() || input().isInputOpen(),
    // Busy goes everywhere, so the side a mode flip reveals is current and a late unified window can ask for it.
    setBusy(busy) {
      local.setBusy(busy);
      remote.setBusy(busy);
      stream.setBusy(busy);
    },
    // The unified composer offers no Retry; a failed send's text comes back to it through restoreInput.
    showInputError: (message, action) =>
      shown.get()
        ? stream.showInputError(message, action === "retry" ? undefined : action)
        : input().showInputError(message, action),
    restoreInput: (text, images) => (shown.get() ? stream : input()).restoreInput(text, images),
    // Every composer draws the chips, so the one a mode change or the unified window reveals is current.
    setThreads(threads) {
      local.setThreads(threads);
      remote.setThreads(threads);
      stream.setThreads(threads);
    },
    // The other composers' × reach main over the settings bridge.
    onThreadRemove: local.onThreadRemove,
    // The character window holds the dropped items; its composer and the popped one both draw them.
    setFilePills(items) {
      local.setFilePills(items);
      remote.setFilePills(items);
    },
    onFileRemove(cb) {
      local.onFileRemove(cb);
      remote.onFileRemove(cb);
    },
    setAttachmentLimits(limits) {
      local.setAttachmentLimits(limits);
      remote.setAttachmentLimits(limits);
    },

    // The message and unified windows read the host's skills themselves.
    setSkills: local.setSkills,
    setCommands(list) {
      local.setCommands(list);
      remote.setCommands(list);
      stream.setCommands(list);
    },
    showCommandReply(reply) {
      const side = commandSide ?? (shown.get() ? stream : getMode() === "popped" ? remote : local);
      if (reply.kind !== "pending") commandSide = undefined;
      if (reply.kind === "clear") {
        for (const target of [local, remote, stream]) target.showCommandReply(reply);
      } else side.showCommandReply(reply);
    },
    onCommandReplyClose(cb) {
      for (const side of [local, remote, stream]) side.onCommandReplyClose(cb);
    },
    onCommand(cb) {
      for (const side of [local, remote, stream])
        side.onCommand((name, args) => {
          const previous = commandSide;
          commandSide = side;
          const accepted = cb(name, args);
          if (!accepted) commandSide = previous;
          return accepted;
        });
    },
    onSubmit(cb) {
      submitHandlers.push(cb);
      wireSubmit();
    },
    setSubmitGate(gate: SubmitGate | null) {
      submitGate.set(gate);
    },
    onStop(cb) {
      local.onStop(cb);
      remote.onStop(cb);
    },
    onComposingChange(cb) {
      composingHandlers.push(cb);
      return () => {
        const index = composingHandlers.indexOf(cb);
        if (index >= 0) composingHandlers.splice(index, 1);
      };
    },

    setInputAnchor: local.setInputAnchor,

    dispose() {
      unsubscribeMode();
      unsubscribeShown();
      for (const stop of stopComposing) stop();
      composingHandlers.length = 0;
      remote.dispose();
      local.dispose();
    },
  };
}
