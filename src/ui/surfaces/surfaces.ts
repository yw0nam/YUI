/**
 * YUI interaction surfaces — speech bubble · text input, forwarding tool status.
 *
 * Mounts the two surfaces as one system (DESIGN.md "The Hearthlight") and
 * composes their independent controllers behind one API. The API is a **state
 * renderer** — firing ≠ judgment: it only *draws* the state the backend decides.
 * Judgment (whether/what to speak) is the backend's; speech triggers come from
 * dispatcher/chat-client. No brain, persona, or mode branching lives here.
 *
 * createSurfaces owns DOM/transitions/state; production data is fed in by
 * chat-client and speech-playback calling this API, and the dev-only mock
 * driver (mock.ts) drives it the same way for the screenshot verification loop.
 */

import "./surfaces.css";
import type { PlaybackOutcome, SentencePlayback, UtteranceIdentity } from "../../contract";
import type {
  CommandReplyState,
  SourceLine,
  UserQuote,
} from "../../io/bridge/message/message-bridge";
import type { SpeechAction, SpeechActionOptions } from "../../io/bridge/message/message-remote";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { BackendCommand } from "../../io/chat/websocket/websocket-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";
import type { ToolStatus } from "../chips/status-label";
import { mountCloudFrame } from "../cloud/cloud-frame";
import type { SkillSubmitHandler } from "../commands/command-input";
import { createCommandReply } from "../commands/command-reply";
import { createSurfaceCommands } from "../commands/surface-commands";
import { createTextInput, type TextInput, type TextInputOptions } from "../input/text-input";
import { type BacklogSource, createBacklog } from "../message/backlog";
import { createMessagePlate, type MessagePlate } from "../message/message-plate";
import { withPlateState } from "../message/plate-state";
import { createQuoteSlot } from "../message/quote-slot";
import { createReasoningDisclosure, type ReasoningSource } from "../message/reasoning-disclosure";
import { createSignalSourceLines } from "../message/signal-source-lines";
import { type BubbleLook, createSpeechBubble, type SpeechBubble } from "../message/speech-bubble";
import { createTriggerLine } from "../message/trigger-line";
import { createUserQuote } from "../message/user-quote";
import { anchorWithInputSlots, attachAskChipClearance } from "./input-slots";
import type { PopoverHost } from "./popover-host";

export interface Surfaces extends Omit<TextInput, "interceptSubmit" | "onSubmit" | "takeDraft"> {
  /** The cards waiting in her Ask window, oldest first. */
  setAsks(frames: AskWindowFrame[]): void;
  /** Register a submit callback: the TextInput's, and a Skill command's typed text with its skill. */
  onSubmit(cb: SkillSubmitHandler): void;
  setCommands(list: BackendCommand[]): void;
  setSkills(list: SkillCommand[]): void;
  onCommand(cb: (name: string, args: string) => boolean): void;
  onCommandReplyClose(cb: () => void): void;
  showCommandReply(reply: CommandReplyState): void;
  /** overlay root (.yui-ui) */
  readonly el: HTMLElement;
  /** Where the chips beside the avatar mount, signal chips first and the delegation chip after. */
  readonly chipColumn: HTMLElement;
  /** Where the Ask chip mounts, above the input on its line. */
  readonly askChipSlot: HTMLElement;

  // ── speech bubble (output) ──
  /**
   * Reveal the bubble (empty) + caret ON. Called before streaming starts.
   * An aside is a client phrase spoken in the character's voice (filler, a failure apology), routed like the character's lines.
   * A written line is not spoken, so it shows even in Voice only.
   */
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
  ): void;
  /** Shows the line a parking beginSpeech set aside, fully revealed, with its deferred state. No-op with none parked. */
  restoreSpeech(): void;
  /** Append one closed sentence: its raw markdown text, and the number the voice gave it. */
  pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void;
  /**
   * Caret OFF. By default, auto-fades after dwell (also used when the full text arrives at once).
   * When defer=true, the fade is held — the bubble stays until TTS playback ends and finishSpeech() is called.
   */
  endSpeech(opts?: { defer?: boolean }, identity?: UtteranceIdentity): void;
  /** Release a deferred bubble (endSpeech defer) into dwell→recede. No-op if not deferred/hidden. */
  finishSpeech(outcome?: PlaybackOutcome): void;
  /** One sentence of the line started playing, ended, or was skipped unheard. */
  speechPlayback(event: SentencePlayback): void;
  /** Hide the bubble immediately (ignoring dwell). */
  hideSpeech(): void;
  /** Leans the bubble's tail toward the side of her a window sits on; right until told otherwise. */
  leanTail(side: "left" | "right"): void;
  /** Offers in-place buttons under the current speech; an empty list drops the ones shown. */
  showSpeechActions(actions: readonly SpeechAction[], opts?: SpeechActionOptions): void;
  /** A turn the user started was admitted: the bubble opens with the message quoted on its first line and holds through the turn. */
  quoteUser(quote: UserQuote): void;
  /** A turn ran with signal groups and its first utterance opened: the groups show as source lines on the bubble's first lines. */
  quoteSignals(lines: SourceLine[]): void;
  /** A turn she started opened its first utterance: why she spoke shows on the bubble's first line. */
  quoteTrigger(text: string): void;
  /** The quoted turn is over: the line stays and the bubble takes its dwell, or hides when it shows nothing else. */
  settleQuote(): void;
  /** The quoted turn ended before any reply: the line goes and the bubble hides when it shows nothing else. */
  clearQuote(): void;

  // ── tool status (observing backend tools), forwarded to the ToolStatus the surfaces were given ──
  showTool(toolId: string): void;
  finishTool(failed?: boolean): void;
  hideTool(): void;
  /** Draws no tool segment while true, keeping its tool state for when it is shown again. */
  setToolHidden(hidden: boolean): void;

  dispose(): void;
}

interface SurfacesOptions {
  mount: HTMLElement;
  /** Where tool status is drawn; the surfaces render no tool tell of their own. */
  tool: ToolStatus;
  /** dwell (config value) override. Default = --yui-dwell token. */
  dwellMs?: number;
  /** Bubble display mode ("recede" | "keep" | "voice_only"). Default = "recede". */
  bubbleDisplay?: () => BubbleDisplay;
  /** Bubble look ("cloud" | "paper"). Default = "cloud". */
  look?: () => BubbleLook;
  /** Subscribes to display mode changes so a change applies at once to the bubble on screen. */
  subscribeBubbleDisplay?: (cb: () => void) => () => void;
  /** Whether a working voice is available for Voice only; false reveals the bubble. */
  voiceAvailable?: () => boolean;
  /** Called when a pop-out button — on the bubble or on the input row — is pressed; without it both are hidden. */
  onPop?: () => void;
  /** The input's first button, which opens the window's list beside the input. */
  leadingButton?: TextInputOptions["leadingButton"];
  /** Called whenever the input's open state settles. */
  onInputOpenChange?: (open: boolean) => void;
  /** The backend's reasoning, folded at the top of the bubble under the quoted line. */
  reasoning?: ReasoningSource;
  /** Mounts a name plate on the bubble's edge: responding while speech streams, thinking while busy. */
  namePlate?: boolean;
  /** Makes the name plate the grab target the OS window drag starts from. */
  startDragging?: () => void;
  /** The current session's lines, opened above the box by a toggle under it. */
  backlog?: BacklogSource;
  /** Called each time a line's typing reports all of it shown. */
  onAllShown?: () => void;
  /** Called true when the bubble shows a line or other content, false on every hide. */
  onShown?: (shown: boolean) => void;
  /** The label that leads a quoted user line; "You" without it. */
  quoteLead?: (quote: UserQuote) => string;
  /** Character-window bubble variant: compact cloud arcs, receding dwell, and pill-only receded state. */
  compact?: boolean;
  /** Prepares a picked image for attachment; defaults to the browser downscale + JPEG encode. */
  downscaleToJpeg?: (file: File) => Promise<string>;
}

/** The surfaces' input half plus the draft they can hand over and the bubble's line and shown state. */
export type DraftSurfaces = Surfaces &
  Pick<TextInput, "takeDraft"> &
  Pick<SpeechBubble, "onLineChange" | "onShown" | "isOnScreen">;

/** The popover host beside the leading button; null without the leading-button option. */
export interface SurfacesPopover {
  readonly popover: PopoverHost | null;
}

/** Surfaces asked for a name plate carry it. */
export function createSurfaces(
  options: SurfacesOptions & { namePlate: true },
): DraftSurfaces & SurfacesPopover & { readonly plate: MessagePlate };
export function createSurfaces(options: SurfacesOptions): DraftSurfaces & SurfacesPopover;
export function createSurfaces({
  mount,
  tool,
  dwellMs,
  bubbleDisplay,
  look,
  subscribeBubbleDisplay,
  voiceAvailable,
  onPop,
  leadingButton,
  onInputOpenChange,
  reasoning,
  namePlate,
  startDragging,
  backlog: backlogSource,
  onAllShown,
  onShown,
  quoteLead,
  compact = false,
  downscaleToJpeg,
}: SurfacesOptions): Surfaces {
  const el = document.createElement("div");
  el.className = "yui-ui";
  el.innerHTML = `
    <div class="yui-bubble" hidden></div>
    <div class="yui-chip-column"></div>
    <span class="yui-bubble__sr" role="status" aria-live="polite"></span>
    <div class="yui-cmd-slot"></div>
    <div class="yui-askchip-slot"></div>
  `;
  mount.appendChild(el);

  const chipColumn = el.querySelector<HTMLDivElement>(".yui-chip-column")!;
  const commandSlot = el.querySelector<HTMLDivElement>(".yui-cmd-slot")!;
  const askChipSlot = el.querySelector<HTMLDivElement>(".yui-askchip-slot")!;
  const commandReply = createCommandReply({ mount: commandSlot });
  const bubbleEl = el.querySelector<HTMLDivElement>(".yui-bubble")!;
  const bubbleSr = el.querySelector<HTMLSpanElement>(".yui-bubble__sr")!;

  const bubble = createSpeechBubble(
    { root: el, bubbleEl, bubbleSr },
    {
      dwellMs,
      display: bubbleDisplay,
      look,
      subscribeDisplay: subscribeBubbleDisplay,
      voiceAvailable,
      onAllShown,
      compact,
    },
  );
  const unsubscribeShown = onShown ? bubble.onShown(onShown) : () => {};
  const clearance = attachAskChipClearance(
    askChipSlot,
    bubbleEl,
    bubbleEl.querySelector<HTMLElement>(".yui-bubble__clearance")!,
    el,
    bubble,
  );
  // Compact puff spacing and corner radius keep 22/20/18 text clear of the cloud's corner arcs in the character window.
  const cloud = mountCloudFrame(
    bubbleEl.querySelector<HTMLElement>(".yui-bubble__box")!,
    compact ? { spacing: 30, corner: 34 } : undefined,
  );
  const backlog = backlogSource && createBacklog({ mount: bubble.frame, ...backlogSource, bubble });
  if (backlog) bubble.setHasBacklog(backlog.syncToggle);
  // A reasoning cycle's first delta shows the bubble and holds off its fade until the cycle ends; the end hands
  // a bubble with no speech in flight to the dwell, or hides it when nothing is left to show.
  const think = reasoning
    ? createReasoningDisclosure({ before: bubble.text, source: reasoning, bubble })
    : null;
  const quoteSlot = createQuoteSlot(bubble.quote);
  const quote = createUserQuote({ slot: quoteSlot, bubble, lead: quoteLead });
  const sources = createSignalSourceLines({ slot: quoteSlot, bubble });
  const trigger = createTriggerLine({ slot: quoteSlot, bubble });
  const inputCloseHandlers: Array<() => void> = [];
  const notifyInputClose = (): void => {
    for (const cb of [...inputCloseHandlers]) cb();
  };
  const input = createTextInput(
    {
      mount: el,
      images: true,
      pop: true,
      leadingButton,
      downscaleToJpeg,
      onDismiss: notifyInputClose,
    },
    clearance,
    onInputOpenChange,
  );

  const listOpenHandlers: Array<() => void> = [];
  const commandInput = createSurfaceCommands({
    field: input.field,
    form: input.form,
    input,
    onOpen: () => {
      for (const cb of [...listOpenHandlers]) cb();
    },
  });
  input.interceptSubmit(commandInput.interceptSubmit);
  let popoverOpen = false;
  const aside = attachCommandAside(el, bubbleEl, clearance.cancel, () => popoverOpen);

  const plate = namePlate ? createMessagePlate({ mount: bubble.frame, startDragging }) : undefined;

  const popButtons = [bubble.pop, input.pop!];
  for (const button of popButtons) button.hidden = onPop === undefined;

  const onPopClick = (): void => onPop?.();
  for (const button of popButtons) button.addEventListener("click", onPopClick);

  function dispose(): void {
    for (const button of popButtons) button.removeEventListener("click", onPopClick);
    unsubscribeShown();
    think?.dispose();
    plate?.dispose();
    backlog?.dispose();
    cloud.dispose();
    quote.dispose();
    quoteSlot.dispose();
    aside.dispose();
    listOpenHandlers.length = 0;
    inputCloseHandlers.length = 0;
    clearance.dispose();
    bubble.dispose();
    commandInput.dispose();
    input.dispose();
    commandReply.dispose();
    el.remove();
  }

  const surfaces: DraftSurfaces = {
    el,
    chipColumn,
    askChipSlot,
    // The name plate follows the cards waiting (withPlateState); they show in her Ask window.
    setAsks() {},
    beginSpeech: bubble.beginSpeech,
    restoreSpeech: bubble.restoreSpeech,
    pushSpeech: bubble.pushSpeech,
    endSpeech: bubble.endSpeech,
    finishSpeech: bubble.finishSpeech,
    speechPlayback: bubble.speechPlayback,
    hideSpeech: bubble.hideSpeech,
    leanTail: cloud.setTail,
    showSpeechActions: bubble.showSpeechActions,
    onLineChange: bubble.onLineChange,
    onShown: bubble.onShown,
    isOnScreen: bubble.isOnScreen,
    quoteUser: quote.show,
    quoteSignals: sources.show,
    quoteTrigger: trigger.show,
    settleQuote: quote.settle,
    clearQuote: quote.clear,
    showTool: tool.showTool,
    finishTool: tool.finishTool,
    hideTool: tool.hideTool,
    setToolHidden: (hidden) => tool.setToolHidden?.(hidden),
    summonInput: input.summonInput,
    dismissInput: input.dismissInput,
    isInputOpen: input.isInputOpen,
    takeDraft: input.takeDraft,
    onSubmit: commandInput.onSubmit,
    setCommands: commandInput.setCommands,
    setSkills: commandInput.setSkills,
    onCommand: commandInput.onCommand,
    onCommandReplyClose: commandReply.onClose,
    showCommandReply: commandReply.show,
    onStop: input.onStop,
    onComposingChange: input.onComposingChange,
    setBusy: commandInput.setBusy,
    showInputError: input.showInputError,
    setAttachmentLimits: input.setAttachmentLimits,
    restoreInput: input.restoreInput,
    setThreads: input.setThreads,
    onThreadRemove: input.onThreadRemove,
    setFilePills: input.setFilePills,
    onFileRemove: input.onFileRemove,
    setInputAnchor: anchorWithInputSlots(el, input.setInputAnchor),
    dispose,
  };
  const leading = input.leading;
  const popover: PopoverHost | null =
    leading === null
      ? null
      : {
          form: input.form,
          button: leading,
          focusField: () => input.field.focus(),
          isBusy: commandInput.isBusy,
          onBusyChange: commandInput.onBusyChange,
          onCommandListOpen(cb) {
            listOpenHandlers.push(cb);
            return () => {
              const index = listOpenHandlers.indexOf(cb);
              if (index >= 0) listOpenHandlers.splice(index, 1);
            };
          },
          closeCommandList: commandInput.closeList,
          onInputClose(cb) {
            inputCloseHandlers.push(cb);
            return () => {
              const index = inputCloseHandlers.indexOf(cb);
              if (index >= 0) inputCloseHandlers.splice(index, 1);
            };
          },
          setOpen(open: boolean) {
            popoverOpen = open;
            aside.update();
          },
        };
  const withPopover = { ...surfaces, popover };
  return plate ? withPlateState(plate, { ...withPopover, plate }) : withPopover;
}

/**
 * Derives the bubble's step-aside state from the command list, the Command reply card
 * and the Things to do popover: one explicit surface-local attribute, so the stylesheet
 * and the hit-test read a boolean instead of a :has() over deep descendants. The bubble
 * alone goes inert; the composer keeps focus.
 */
function attachCommandAside(
  root: HTMLElement,
  bubbleEl: HTMLElement,
  onAside: () => void,
  isPopoverOpen: () => boolean,
): { update(): void; dispose(): void } {
  const list = root.querySelector<HTMLElement>(".yui-cmd-list");
  const reply = root.querySelector<HTMLElement>(".yui-cmd-reply");

  function update(): void {
    const aside =
      (list !== null && !list.hidden) || (reply !== null && !reply.hidden) || isPopoverOpen();
    const wasAside = bubbleEl.hasAttribute("data-cmd-aside");
    bubbleEl.toggleAttribute("data-cmd-aside", aside);
    bubbleEl.toggleAttribute("inert", aside);
    if (aside && !wasAside) onAside();
  }

  const observer = new MutationObserver(update);
  for (const el of [list, reply]) {
    if (el) observer.observe(el, { attributes: true, attributeFilter: ["hidden"] });
  }
  update();
  return { update, dispose: () => observer.disconnect() };
}
