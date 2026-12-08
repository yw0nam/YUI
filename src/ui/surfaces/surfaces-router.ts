/**
 * One Surfaces selects the local pet or remote message window for speech and input. While the
 * unified chat window shows, the character's chat — its lines, asides, quotes and input — goes to
 * the speech stream instead, and only notices stay on the character's own bubble. Tool status, the
 * feet anchor and the overlay element stay local because they belong to the character. Submit and
 * stop callbacks register once and fire from whichever side the user types on.
 */

import type { AttachedFile, AttachedThread, SkillCall } from "../../../contract";
import type { RemoteSurfaces } from "../../io/bridge/message/message-remote";
import type { MessageWindowMode } from "../../settings/panels/message-window-settings";
import type { UnifiedShown } from "../../settings/unified/unified-shown";
import type { DraftSurfaces, Surfaces } from "./surfaces";

interface SurfacesRouterOptions {
  local: DraftSurfaces;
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
  | "pushSpeech"
  | "endSpeech"
  | "finishSpeech"
  | "hideSpeech"
  | "quoteUser"
  | "quoteSignals"
  | "quoteTrigger"
  | "settleQuote"
  | "clearQuote"
>;

type LineSide = Pick<
  Surfaces,
  "beginSpeech" | "pushSpeech" | "endSpeech" | "finishSpeech" | "hideSpeech"
>;

export function createSurfacesRouter({
  local,
  remote,
  stream,
  getMode,
  subscribeMode,
  shown,
}: SurfacesRouterOptions): Surfaces {
  type GateResult = { ok: true; files: AttachedFile[] } | { ok: false; message: string };
  let gate: (() => Promise<GateResult> | null) | null = null;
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
    pushSpeech() {},
    endSpeech() {},
    finishSpeech() {},
    hideSpeech() {},
  };
  const line = (): LineSide =>
    lineSide === "stream" ? stream : lineSide === "pet" ? speech() : noLine;
  const quote = (): SpeechSide => (shown.get() ? stream : speech());

  const submitHandlers: Array<(
    text: string,
    images: string[],
    threads: AttachedThread[],
    skill: SkillCall | undefined,
    files: AttachedFile[],
  ) => void> = [];
  let submitWired = false;
  const wireSubmit = (): void => {
    if (submitWired) return;
    submitWired = true;
    local.onSubmit(submit);
    remote.onSubmit(submit);
  };
  const submit = (
    text: string,
    images: string[],
    threads: AttachedThread[],
    skill?: SkillCall,
  ): void => {
    const deliver = (): void => {
      for (const cb of submitHandlers) cb(text, images, threads, skill, []);
    };
    if (!gate) {
      deliver();
      return;
    }
    const result = gate();
    if (result === null) {
      void Promise.resolve().then(deliver);
      return;
    }
    void result.catch(() => {});
    deliver();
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
    lastMode = mode;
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
    // Her cards answer in her Ask window; the plate on either side and the chip on her pet window show that one waits.
    setAsks(frames) {
      local.setAsks(frames);
      remote.setWaiting(frames.length > 0);
    },

    beginSpeech(...args) {
      chatLine = args[0] !== undefined || args[1]?.aside === true;
      lineSide = shown.get() && chatLine ? "stream" : "pet";
      line().beginSpeech(...args);
    },
    pushSpeech: (...args) => line().pushSpeech(...args),
    endSpeech: (...args) => line().endSpeech(...args),
    finishSpeech: () => line().finishSpeech(),
    hideSpeech: () => line().hideSpeech(),
    // Her own bubble leans toward her Ask window; the message window has no such neighbour.
    leanTail: local.leanTail,
    showSpeechActions: (actions) => speech().showSpeechActions(actions),
    quoteUser: (q) => quote().quoteUser(q),
    quoteSignals: (lines) => quote().quoteSignals(lines),
    quoteTrigger: (text) => quote().quoteTrigger(text),
    settleQuote: () => quote().settleQuote(),
    clearQuote: () => quote().clearQuote(),

    showTool: local.showTool,
    finishTool: local.finishTool,
    hideTool: local.hideTool,

    // The unified composer is always open, so it takes the summons, the errors and a failed send; there is nothing to dismiss.
    summonInput: () => (shown.get() ? stream : input()).summonInput(),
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
    setSubmitGate(next) {
      gate = next;
    },
    onStop(cb) {
      local.onStop(cb);
      remote.onStop(cb);
    },

    setInputAnchor: local.setInputAnchor,

    dispose() {
      unsubscribeMode();
      unsubscribeShown();
      remote.dispose();
      local.dispose();
    },
  };
}
