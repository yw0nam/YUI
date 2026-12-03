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
import type { UtteranceIdentity } from "../../contract";
import type {
  CommandReplyState,
  SourceLine,
  UserQuote,
} from "../../io/bridge/message/message-bridge";
import type { SpeechAction } from "../../io/bridge/message/message-remote";
import type { BackendCommand } from "../../io/chat/push/push-frames";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { ToolStatus } from "../chips/status-label";
import { mountCloudFrame } from "../cloud/cloud-frame";
import type { SkillSubmitHandler } from "../commands/command-input";
import { createCommandReply } from "../commands/command-reply";
import { createSurfaceCommands } from "../commands/surface-commands";
import { subscribe as subscribeLocale, t } from "../i18n";
import { POP_ICON_PATHS } from "../input/pop-icon";
import { createTextInput, type TextInput } from "../input/text-input";
import { type BacklogSource, createBacklog } from "../message/backlog";
import { createMessagePlate, type MessagePlate } from "../message/message-plate";
import { withPlateState } from "../message/plate-state";
import { createReasoningDisclosure, type ReasoningSource } from "../message/reasoning-disclosure";
import { createSignalSourceLines } from "../message/signal-source-lines";
import { createSpeechBubble } from "../message/speech-bubble";
import { createTriggerLine } from "../message/trigger-line";
import { createUserQuote } from "../message/user-quote";
import { anchorWithInputSlots, attachAskChipClearance, liftWithInputSlots } from "./input-slots";

// Arrows-out: moves speech into the message window. Stroke width comes from each button's CSS.
const POP_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${POP_ICON_PATHS}</svg>`;

export interface Surfaces extends Omit<TextInput, "interceptSubmit" | "onSubmit"> {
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
   */
  beginSpeech(identity?: UtteranceIdentity, opts?: { aside?: boolean }): void;
  /** Append a streaming delta. */
  pushSpeech(delta: string, identity?: UtteranceIdentity): void;
  /**
   * Caret OFF. By default, auto-fades after dwell (also used when the full text arrives at once).
   * When defer=true, the fade is held — the bubble stays until TTS playback ends and finishSpeech() is called.
   */
  endSpeech(opts?: { defer?: boolean }, identity?: UtteranceIdentity): void;
  /** Release a deferred bubble (endSpeech defer) into dwell→fade. No-op if not deferred/hidden. */
  finishSpeech(): void;
  /** Hide the bubble immediately (ignoring dwell). */
  hideSpeech(): void;
  /** Leans the bubble's tail toward the side of her a window sits on; right until told otherwise. */
  leanTail(side: "left" | "right"): void;
  /** Offers in-place buttons under the current speech; an empty list drops the ones shown. */
  showSpeechActions(actions: readonly SpeechAction[]): void;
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

  dispose(): void;
}

interface SurfacesOptions {
  mount: HTMLElement;
  /** Where tool status is drawn; the surfaces render no tool tell of their own. */
  tool: ToolStatus;
  /** dwell (config value) override. Default = --yui-dwell token. */
  dwellMs?: number;
  /** When it returns true, speech holds until the bubble's close button (or new speech) dismisses it. */
  keepBubbleUntilDismissed?: () => boolean;
  /** Called when a pop-out button — on the bubble or on the input row — is pressed; without it both are hidden. */
  onPop?: () => void;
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
}

/** Surfaces asked for a name plate carry it. */
export function createSurfaces(
  options: SurfacesOptions & { namePlate: true },
): Surfaces & { readonly plate: MessagePlate };
export function createSurfaces(options: SurfacesOptions): Surfaces;
export function createSurfaces({
  mount,
  tool,
  dwellMs,
  keepBubbleUntilDismissed,
  onPop,
  onInputOpenChange,
  reasoning,
  namePlate,
  startDragging,
  backlog: backlogSource,
  onAllShown,
  onShown,
  quoteLead,
}: SurfacesOptions): Surfaces {
  const el = document.createElement("div");
  el.className = "yui-ui";
  el.innerHTML = `
    <div class="yui-bubble" hidden>
      <div class="yui-bubble__clearance">
        <div class="yui-bubble__float">
          <div class="yui-bubble__tools">
            <button class="yui-bubble__pop" type="button">${POP_ICON}</button>
            <button class="yui-bubble__close" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18"/>
              </svg>
            </button>
          </div>
          <div class="yui-bubble__frame">
            <div class="yui-bubble__box"><div class="yui-bubble__scroll"><div class="yui-bubble__quote" hidden></div><span class="yui-bubble__text"></span><span class="yui-bubble__caret" aria-hidden="true">|</span></div><span class="yui-bubble__speech-action" hidden></span></div>
            <span class="yui-bubble__next" aria-hidden="true" hidden>▼</span>
          </div>
        </div>
      </div>
    </div>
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
  const disposeAskChipClearance = attachAskChipClearance(
    askChipSlot,
    bubbleEl,
    el.querySelector<HTMLElement>(".yui-bubble__clearance")!,
  );
  const bubbleFrame = el.querySelector<HTMLDivElement>(".yui-bubble__frame")!;
  const bubbleBox = el.querySelector<HTMLDivElement>(".yui-bubble__box")!;
  const cloud = mountCloudFrame(bubbleBox);
  const bubbleScroll = el.querySelector<HTMLDivElement>(".yui-bubble__scroll")!;
  const bubbleNext = el.querySelector<HTMLSpanElement>(".yui-bubble__next")!;
  const bubbleQuote = el.querySelector<HTMLDivElement>(".yui-bubble__quote")!;
  const bubbleText = el.querySelector<HTMLSpanElement>(".yui-bubble__text")!;
  const bubbleAction = el.querySelector<HTMLSpanElement>(".yui-bubble__speech-action")!;
  const bubbleSr = el.querySelector<HTMLSpanElement>(".yui-bubble__sr")!;
  const bubbleClose = el.querySelector<HTMLButtonElement>(".yui-bubble__close")!;
  const bubblePop = el.querySelector<HTMLButtonElement>(".yui-bubble__pop")!;

  const bubble = createSpeechBubble(
    {
      root: el,
      bubbleEl,
      bubbleBox,
      bubbleScroll,
      bubbleNext,
      bubbleQuote,
      bubbleText,
      bubbleAction,
      bubbleSr,
      bubbleClose,
    },
    { dwellMs, keepUntilDismissed: keepBubbleUntilDismissed, onAllShown },
  );
  const unsubscribeShown = onShown ? bubble.onShown(onShown) : () => {};
  const backlog = backlogSource && createBacklog({ mount: bubbleFrame, ...backlogSource, bubble });
  // A reasoning cycle's first delta shows the bubble and holds off its fade until the cycle ends; the end hands
  // a bubble with no speech in flight to the dwell, or hides it when nothing is left to show.
  const think = reasoning
    ? createReasoningDisclosure({ before: bubbleText, source: reasoning, bubble })
    : null;
  const quote = createUserQuote({ el: bubbleQuote, bubble, lead: quoteLead });
  const sources = createSignalSourceLines({ el: bubbleQuote, bubble });
  const trigger = createTriggerLine({ el: bubbleQuote, bubble });
  const input = createTextInput(
    { mount: el, images: true, pop: true },
    liftWithInputSlots(el, bubble),
    onInputOpenChange,
  );

  const commandInput = createSurfaceCommands({ field: input.field, form: input.form, input });
  input.interceptSubmit(commandInput.interceptSubmit);

  const plate = namePlate ? createMessagePlate({ mount: bubbleFrame, startDragging }) : undefined;

  const popButtons = [bubblePop, input.pop!];
  for (const button of popButtons) button.hidden = onPop === undefined;

  // The bubble isn't remounted on a locale switch, so its labels are (re)applied here.
  function applyLocaleLabels(): void {
    bubblePop.setAttribute("aria-label", t("aria.pop_message"));
    bubblePop.setAttribute("title", t("aria.pop_message"));
  }
  applyLocaleLabels();
  const unsubscribeLocale = subscribeLocale(applyLocaleLabels);

  const onPopClick = (): void => onPop?.();
  for (const button of popButtons) button.addEventListener("click", onPopClick);

  function dispose(): void {
    unsubscribeLocale();
    for (const button of popButtons) button.removeEventListener("click", onPopClick);
    unsubscribeShown();
    think?.dispose();
    plate?.dispose();
    backlog?.dispose();
    cloud.dispose();
    quote.dispose();
    disposeAskChipClearance();
    bubble.dispose();
    commandInput.dispose();
    input.dispose();
    commandReply.dispose();
    el.remove();
  }

  const surfaces: Surfaces = {
    el,
    chipColumn,
    askChipSlot,
    // The name plate follows the cards waiting (withPlateState); they show in her Ask window.
    setAsks() {},
    beginSpeech: bubble.beginSpeech,
    pushSpeech: bubble.pushSpeech,
    endSpeech: bubble.endSpeech,
    finishSpeech: bubble.finishSpeech,
    hideSpeech: bubble.hideSpeech,
    leanTail: cloud.setTail,
    showSpeechActions: bubble.showSpeechActions,
    quoteUser: quote.show,
    quoteSignals: sources.show,
    quoteTrigger: trigger.show,
    settleQuote: quote.settle,
    clearQuote: quote.clear,
    showTool: tool.showTool,
    finishTool: tool.finishTool,
    hideTool: tool.hideTool,
    summonInput: input.summonInput,
    dismissInput: input.dismissInput,
    isInputOpen: input.isInputOpen,
    onSubmit: commandInput.onSubmit,
    setCommands: commandInput.setCommands,
    setSkills: commandInput.setSkills,
    onCommand: commandInput.onCommand,
    onCommandReplyClose: commandReply.onClose,
    showCommandReply: commandReply.show,
    onStop: input.onStop,
    setBusy: commandInput.setBusy,
    showInputError: input.showInputError,
    setAttachmentLimits: input.setAttachmentLimits,
    restoreInput: input.restoreInput,
    setThreads: input.setThreads,
    onThreadRemove: input.onThreadRemove,
    setInputAnchor: anchorWithInputSlots(el, input.setInputAnchor),
    dispose,
  };
  return plate ? withPlateState(plate, { ...surfaces, plate }) : surfaces;
}
