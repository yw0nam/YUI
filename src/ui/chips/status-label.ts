/**
 * Status label — the capture, voice, tool and Rest tells in one label at the top of the character window.
 *
 * Pure renderer — firing ≠ judgment: it draws what the screenshot setting, the voice status, a
 * failed turn's notice and the backend's tool calls report. No brain, persona, or mode branching lives here.
 */

import "./status-label.css";
import { isMicErrorCode } from "../../io/voice/mic-error";
import type { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import type { RestState } from "../../settings/rest/rest-choices";
import { clockOf, minutesLeft } from "../../settings/rest/rest-end";
import { subscribe as subscribeLocale, t } from "../i18n";
import { afterFadeOut } from "../notices/fade-out";
import { getToolLabel } from "./tool-labels";
import type { TurnNoticeStore } from "./turn-notice";
import type { VoiceInputStatus, VoiceInputStatusSnapshot } from "./voice-input-status";

export interface ToolStatus {
  /** Show the running tool segment for tool_id (label from tool-labels lookup, humanized if unmapped). */
  showTool(toolId: string): void;
  /** Turn the running segment to done (check) or failed, then clear it after the hold. Ignored if none. */
  finishTool(failed?: boolean): void;
  /** Clear the tool segment immediately. */
  hideTool(): void;
}

export interface StatusLabel extends ToolStatus {
  el: HTMLElement;
  dispose(): void;
}

interface StatusLabelOptions {
  mount: HTMLElement;
  /** The screenshot setting behind the capture segment; without it the segment is absent. */
  settings?: Pick<ReturnType<typeof createScreenshotSettings>, "get" | "subscribe">;
  voice: VoiceInputStatus;
  /** Opens the settings panel from the capture button. */
  onOpenSettings?: () => void;
  /** Opens the system's microphone privacy pane beside a blocked mic; without it the label offers none. */
  onOpenMicSettings?: () => void;
  /** A failed turn's notice and its action; without it the label carries none. */
  notice?: Pick<TurnNoticeStore, "get" | "subscribe" | "clear">;
  /** Makes the voice button a toggle that stops the listening; without it the button is a plain tell. */
  onToggleVoice?: () => void;
  /** What holds her own turns, behind the still moon segment; without it the segment is absent. */
  rest?: { rest(): RestState | null; subscribeRest(cb: () => void): () => void };
}

const TOOL_DONE_HOLD_MS = 1500;

/** The moon segment's text: the Rest, Focus or quiet span and its end. */
function restTextOf(state: RestState): string {
  if (state.kind === "focus" && state.endsAt !== undefined)
    return t("status.focus_left", { n: minutesLeft(state.endsAt, Date.now()) });
  const time = state.endsAt === undefined ? undefined : clockOf(state.endsAt);
  if (state.kind === "quiet") return time ? t("status.quiet_until", { time }) : t("status.quiet");
  return time ? t("status.resting_until", { time }) : t("status.resting");
}

function voiceLabelOf(snapshot: VoiceInputStatusSnapshot): string {
  if (snapshot.state === "error" && snapshot.message) return snapshot.message;
  if (snapshot.state === "error" && isMicErrorCode(snapshot.detail)) {
    return t(`voice.error.${snapshot.detail}`);
  }
  return t(`voice.state.${snapshot.state}`);
}

export function createStatusLabel({
  mount,
  settings,
  voice,
  onOpenSettings,
  onOpenMicSettings,
  notice,
  onToggleVoice,
  rest,
}: StatusLabelOptions): StatusLabel {
  const el = document.createElement("div");
  el.className = "yui-status";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.hidden = true;
  el.innerHTML = `
    ${
      settings
        ? `
    <button class="yui-status__capture" type="button" hidden>
      <svg class="yui-status__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
        <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />
        <circle cx="12" cy="12" r="2.4" />
      </svg>
      <span class="yui-status__capture-dot" aria-hidden="true"></span>
    </button>`
        : ""
    }
    <button class="yui-status__voice" type="button" hidden tabindex="-1">
      <svg class="yui-status__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
      </svg>
    </button>
    <span class="yui-status__turn" hidden aria-hidden="true">
      <svg class="yui-status__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V16h-1A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5Z" />
      </svg>
    </span>
    <span class="yui-status__sep" hidden aria-hidden="true"></span>
    <span class="yui-status__dot" hidden aria-hidden="true"></span>
    <span class="yui-status__label" hidden></span>
    <button class="yui-status__action" type="button" hidden><span class="yui-status__action-label"></span><svg class="yui-status__action-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><circle cx="8" cy="8" r="2.2" /><path d="M8 1.3v1.9M8 12.8v1.9M14.7 8h-1.9M3.2 8H1.3M12.74 3.26l-1.34 1.34M4.6 11.4l-1.34 1.34M12.74 12.74l-1.34-1.34M4.6 4.6L3.26 3.26" /></svg></button>
    <span class="yui-status__sep" data-dnd hidden aria-hidden="true"></span>
    <span class="yui-status__dnd" hidden><svg class="yui-status__icon" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
      stroke-linejoin="round" aria-hidden="true"><path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7Z"
      /></svg><span class="yui-status__dnd-label"></span></span>
  `;
  const captureBtn = el.querySelector<HTMLButtonElement>(".yui-status__capture");
  const voiceBtn = el.querySelector<HTMLButtonElement>(".yui-status__voice")!;
  const turnEl = el.querySelector<HTMLElement>(".yui-status__turn")!;
  const sepEl = el.querySelector<HTMLElement>(".yui-status__sep")!;
  const dotEl = el.querySelector<HTMLElement>(".yui-status__dot")!;
  const labelEl = el.querySelector<HTMLElement>(".yui-status__label")!;
  const actionEl = el.querySelector<HTMLButtonElement>(".yui-status__action")!;
  const actionLabelEl = el.querySelector<HTMLElement>(".yui-status__action-label")!;
  const actionGlyphEl = el.querySelector<SVGElement>(".yui-status__action-glyph")!;
  const dndSepEl = el.querySelector<HTMLElement>(".yui-status__sep[data-dnd]")!;
  const dndEl = el.querySelector<HTMLElement>(".yui-status__dnd")!;
  const dndLabelEl = el.querySelector<HTMLElement>(".yui-status__dnd-label")!;
  mount.appendChild(el);

  let tool: { state: "running" | "done" | "failed"; label: string } | null = null;
  let toolHoldTimer: ReturnType<typeof setTimeout> | null = null;
  let showFrame: number | null = null;
  let cancelFade: (() => void) | null = null;
  let disposed = false;
  let action: (() => void) | null = null;

  function render(): void {
    const captureOn = settings ? settings.get().enabled : false;
    const snapshot = voice.get();
    const restState = rest?.rest() ?? null;
    const dndOn = restState !== null;
    const turnNotice = notice?.get() ?? null;
    const shown = captureOn || snapshot.visible || tool !== null || dndOn || turnNotice !== null;
    // A leaving status label keeps its last content through the fade, but no longer offers its action.
    if (!shown) {
      action = null;
      actionEl.tabIndex = -1;
      voiceBtn.tabIndex = -1;
      setShown(false);
      return;
    }
    const voiceLabel = voiceLabelOf(snapshot);

    if (captureBtn) {
      captureBtn.hidden = !captureOn;
      captureBtn.setAttribute("aria-label", t("capture.watching"));
    }

    voiceBtn.hidden = !snapshot.visible;
    voiceBtn.dataset.voice = snapshot.state;
    voiceBtn.setAttribute("aria-label", t("aria.voice_input", { label: voiceLabel }));

    delete dotEl.dataset.tool;
    delete dotEl.dataset.voice;
    let label = "";
    if (tool) {
      dotEl.dataset.tool = tool.state;
      label = tool.label;
    } else if (turnNotice) {
      dotEl.dataset.voice = "error";
      label = turnNotice.message;
    } else if (snapshot.visible) {
      dotEl.dataset.voice = snapshot.state;
      label = voiceLabel;
    }
    const segment = label !== "";
    // A typed turn has no mic to lead its notice, so the notice brings its own mark.
    const turnMark = turnNotice !== null && !tool && !snapshot.visible;
    turnEl.hidden = !turnMark;
    labelEl.textContent = label;
    labelEl.hidden = !segment;
    dotEl.hidden = !segment;
    sepEl.hidden = !segment || !(captureOn || snapshot.visible || turnMark);
    // A still segment: no dot, no pulse; it follows the other tells after its own separator.
    dndEl.hidden = !dndOn;
    if (restState) dndLabelEl.textContent = restTextOf(restState);
    dndSepEl.hidden = !dndOn || !(captureOn || snapshot.visible || segment);

    // The notice's action, or beside a blocked mic the privacy pane, whichever owns the label.
    const openMic =
      !tool && !turnNotice && snapshot.state === "error" && snapshot.detail === "mic_denied"
        ? onOpenMicSettings
        : undefined;
    const micBlocked = openMic !== undefined;
    const offered = tool
      ? undefined
      : openMic
        ? { label: t("voice.action_mic_settings"), onClick: openMic }
        : turnNotice?.action;
    // The notice's action is its last step: once taken, the notice has nothing left to say.
    action =
      offered && offered === turnNotice?.action
        ? () => {
            notice?.clear();
            offered.onClick();
          }
        : (offered?.onClick ?? null);
    actionEl.hidden = !offered;
    actionEl.tabIndex = offered ? 0 : -1;
    actionGlyphEl.toggleAttribute("hidden", !micBlocked);
    if (offered) actionLabelEl.textContent = offered.label;

    // A server message or a notice widens the label to the window's width less its gutters.
    const messaged =
      !tool && (turnNotice !== null || (snapshot.state === "error" && Boolean(snapshot.message)));
    if (messaged) el.dataset.message = "true";
    else delete el.dataset.message;
    const toggleOffered = onToggleVoice !== undefined && snapshot.visible;
    voiceBtn.classList.toggle("is-toggle", toggleOffered);
    voiceBtn.tabIndex = toggleOffered ? 0 : -1;

    setShown(true);
  }

  // A webview stops painting while occluded, so a queued frame can land long after a hide.
  function clearShowFrame(): void {
    if (showFrame !== null) {
      cancelAnimationFrame(showFrame);
      showFrame = null;
    }
  }

  function setShown(shown: boolean): void {
    if (shown) {
      // A re-show must cancel an in-flight dismissal outright; its stale settle would hide the label.
      cancelFade?.();
      cancelFade = null;
      if (!el.hidden && el.classList.contains("is-visible")) return;
      el.hidden = false;
      if (showFrame !== null) return;
      showFrame = requestAnimationFrame(() => {
        showFrame = null;
        el.classList.add("is-visible");
      });
      return;
    }
    clearShowFrame();
    if (el.hidden || cancelFade) return;
    el.classList.remove("is-visible");
    // Leave the a11y tree only once the fade ends, so hidden=true never cuts the transition.
    cancelFade = afterFadeOut(el, () => {
      cancelFade = null;
      el.hidden = true;
    });
  }

  function clearToolHold(): void {
    if (toolHoldTimer !== null) {
      clearTimeout(toolHoldTimer);
      toolHoldTimer = null;
    }
  }

  function showTool(toolId: string): void {
    if (disposed) return;
    clearToolHold();
    tool = { state: "running", label: getToolLabel(toolId) };
    render();
  }

  function finishTool(failed?: boolean): void {
    if (disposed || !tool) return;
    clearToolHold();
    tool.state = failed === true ? "failed" : "done";
    render();
    toolHoldTimer = setTimeout(() => {
      toolHoldTimer = null;
      hideTool();
    }, TOOL_DONE_HOLD_MS);
  }

  function hideTool(): void {
    if (disposed) return;
    clearToolHold();
    tool = null;
    render();
  }

  function handleClick(e: MouseEvent): void {
    if (captureBtn?.contains(e.target as Node)) {
      onOpenSettings?.();
      return;
    }
    if (actionEl.contains(e.target as Node)) {
      action?.();
      return;
    }
    if (onToggleVoice && voiceBtn.contains(e.target as Node)) onToggleVoice();
  }

  render();
  const unsubscribeSettings = settings?.subscribe(render) ?? ((): void => {});
  const unsubscribeVoice = voice.subscribe(render);
  const unsubscribeDnd = rest?.subscribeRest(render) ?? ((): void => {});
  const unsubscribeNotice = notice?.subscribe(render) ?? ((): void => {});
  const unsubscribeLocale = subscribeLocale(render);
  el.addEventListener("click", handleClick);

  function dispose(): void {
    disposed = true;
    clearToolHold();
    clearShowFrame();
    cancelFade?.();
    cancelFade = null;
    unsubscribeSettings();
    unsubscribeVoice();
    unsubscribeDnd();
    unsubscribeNotice();
    unsubscribeLocale();
    el.removeEventListener("click", handleClick);
    el.remove();
  }

  return { el, showTool, finishTool, hideTool, dispose };
}
