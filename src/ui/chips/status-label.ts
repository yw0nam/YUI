/**
 * Status label — the screen-watch, capture, voice, tool, voice-off, Rest, Click-through,
 * all-commands and failure tells in one icon-first label at the top of the character window.
 *
 * Pure renderer — firing ≠ judgment: it wires its stores, disclosure state and pure segment
 * builder into StatusLabelView. No brain, persona, or mode branching lives here.
 */

import "./status-label.css";
import { createElement } from "react";
import type { ToolStatus as TurnToolStatus } from "../../contract";
import type { SettingsFocus, SettingsTab } from "../../settings/panels/settings-tabs";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import type { RestState } from "../../settings/rest/rest-choices";
import type { FocusBreak } from "../../settings/rest/rest-settings";
import type { VoiceOutput } from "../../settings/voice/output/voice-output";
import { afterFadeOut } from "../fade-out/fade-out";
import { readDurationMs } from "../fade-out/read-duration-ms";
import { subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type AllCommandsCue, createAllCommandsCue } from "./all-commands-cue";
import { type CaptureCue, type CaptureSettingsPort, createCaptureCue } from "./capture-cue";
import type { NoticingTellSource } from "./noticing-tell";
import { createStatusDisclosure } from "./status-disclosure";
import { type StatusLabelDraw, StatusLabelView, type ToolMark } from "./status-label-view";
import {
  activeSegmentKeys,
  buildStatusSegments,
  resolveFailure,
  resolveInfo,
} from "./status-segments";
import { getToolLabel } from "./tool-labels";
import type { TurnNotice, TurnNoticeStore } from "./turn-notice";
import type { VoiceInputStatus } from "./voice-input-status";

export interface ToolStatus {
  /** Show the running tool segment for tool_id (label from tool-labels lookup, humanized if unmapped). */
  showTool(toolId: string): void;
  /** Turn the running segment to done (check) or failed, then clear it after the hold. Ignored if none. */
  finishTool(failed?: boolean): void;
  /** Clear the tool segment immediately. */
  hideTool(): void;
}

/** Puts a turn's tool status on the tool segment. */
export function applyToolStatus(label: ToolStatus, status: TurnToolStatus): void {
  if (status.state === "running") label.showTool(status.tool_id ?? "");
  else if (status.state === "done" || status.state === "failed")
    label.finishTool(status.state === "failed");
  else label.hideTool();
}

export interface StatusLabel extends ToolStatus {
  el: HTMLElement;
  /** Draws the notebook segment from `source` until the label is disposed. */
  setNoticing(source: NoticingTellSource): void;
  dispose(): void;
}

interface StatusLabelOptions {
  mount: HTMLElement;
  /** The screenshot setting behind the capture segment; without it the segment is absent. */
  settings?: CaptureSettingsPort;
  /** The screen-watch setting behind the eye segment; without it the segment is absent. */
  screenSettings?: Pick<FlagSettingsStore, "get" | "subscribe">;
  voice: VoiceInputStatus;
  /** Opens the settings panel (or a specific page when named). */
  onOpenSettings?: (page?: SettingsTab, focus?: SettingsFocus) => void;
  /** Opens the system's microphone privacy pane beside a blocked mic; without it the label offers none. */
  onOpenMicSettings?: () => void;
  /** A failed turn's notice and its action; without it the label carries none. */
  notice?: Pick<TurnNoticeStore, "get" | "subscribe" | "clear">;
  /** A neutral notice and its action, drawn beside the tells but never as a failure; without it the label carries none. */
  info?: Pick<TurnNoticeStore, "get" | "subscribe" | "clear">;
  /** Toggles voice input on mic click; without it clicking the mic reveals its detail. */
  onToggleVoice?: () => void;
  /** What holds her own turns, behind the still moon segment, and the break after a Focus, behind its cup; without it the segment is absent. */
  rest?: {
    rest(): RestState | null;
    focusBreak(): Pick<FocusBreak, "endsAt"> | null;
    subscribeRest(cb: () => void): () => void;
  };
  /** Ends a running Rest, Focus or break early from Rest's revealed detail; without it no End now action shows. */
  onEndRest?: () => void;
  /** Whether her voice is on, behind the muted speaker of a Focus; without it the segment is absent. */
  voiceOutput?: Pick<VoiceOutput, "get" | "setEnabled" | "subscribe">;
  /** Session-wide yui_exec Allow all commands mode; without it the standing cue is absent. */
  allCommands?: AllCommandsCue;
  /** The window's Click-through flag behind the still passthrough segment; without it the segment is absent. */
  clickThrough?: Pick<FlagSettingsStore, "get" | "subscribe">;
}

const TOOL_DONE_HOLD_MS = 1500;
const DEFAULT_DWELL_MS = 5000;
const DEFAULT_HIDE_DELAY_MS = 200;

export function createStatusLabel({
  mount,
  settings,
  screenSettings,
  voice,
  onOpenSettings,
  onOpenMicSettings,
  notice,
  info,
  onToggleVoice,
  rest,
  onEndRest,
  voiceOutput,
  allCommands,
  clickThrough,
}: StatusLabelOptions): StatusLabel {
  const el = document.createElement("div");
  el.className = "yui-status";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.hidden = true;

  let tool: { state: ToolMark; label: string } | null = null;
  let toolHoldTimer: ReturnType<typeof setTimeout> | null = null;
  let prevFailureToken: string | TurnNotice | null = null;
  let prevInfoToken: string | TurnNotice | null = null;
  let prevPassthroughOn = false;
  let prevTrouble: string | null = null;
  let noticing: NoticingTellSource | null = null;
  let unsubscribeNoticing = (): void => {};
  /** The running Focus or break by an instant only it has, so its start is told from a window opened in its middle. */
  const blockNow = (): number | undefined => {
    const state = rest?.rest();
    return state?.kind === "focus" ? state.startedAt : rest?.focusBreak()?.endsAt;
  };
  let prevBlock = blockNow();
  let showFrame: number | null = null;
  let cancelFade: (() => void) | null = null;
  let disposed = false;

  // A zero token reads as absent, so a label never leaves the moment it opens.
  const dwellMs = (): number => readDurationMs(el, "--yui-dwell") || DEFAULT_DWELL_MS;

  let captureCue: CaptureCue | undefined;
  const disclosure = createStatusDisclosure({
    el,
    onChange: () => render(),
    readHideDelayMs: () => readDurationMs(el, "--yui-dur") || DEFAULT_HIDE_DELAY_MS,
    keepOpen: (key) => key === "capture" && (captureCue?.inUndo() ?? false),
    onHoldReleased: (key) => {
      if (key === "capture") captureCue?.onHoldReleased();
    },
  });
  captureCue = createCaptureCue({
    el,
    settings,
    disclosure,
    readDwellMs: dwellMs,
    onChange: () => render(),
  });
  const allCommandsCue = createAllCommandsCue(allCommands, () => render(), disclosure);

  const draw = createDrawStore<StatusLabelDraw>({ segments: [] });
  const view = mountReactRoot(
    el,
    createElement(StatusLabelView, {
      store: draw,
      disclosure: disclosure.handlers,
    }),
    { name: "status-label" },
  );
  mount.appendChild(el);

  function render(): void {
    const allCommandsOn = allCommandsCue.on();
    const tell = noticing?.get() ?? null;
    captureCue?.notePicture(tell?.lastPicture ?? null);
    const screenOn = (screenSettings?.get().enabled ?? false) && !tell?.coversScreen;
    const capture = captureCue?.mode() ?? "off";
    const captureOn = capture !== "off";
    const snapshot = voice.get();
    const restState = rest?.rest() ?? null;
    const focusBreak = rest?.focusBreak() ?? null;
    const voiceOff = restState?.kind === "focus" && voiceOutput?.get().enabled === false;
    const block = blockNow();
    const blockStarted = block !== undefined && block !== prevBlock;
    prevBlock = block;
    const passthroughOn = clickThrough ? clickThrough.get().enabled : false;
    const activeFailure = resolveFailure({
      offErrNotice: allCommandsCue.errorNotice(),
      offErrId: allCommandsCue.errorId(),
      clearOffErr: allCommandsCue.clearError,
      turnNotice: notice?.get() ?? null,
      clearTurnNotice: notice ? () => notice.clear() : undefined,
      voice: snapshot,
      onOpenMicSettings,
    });

    // A failure takes the label's one open segment; the neutral notice waits behind it.
    const activeInfo =
      activeFailure === null ? resolveInfo(info?.get() ?? null, () => info?.clear()) : null;

    const activeKeys = activeSegmentKeys({
      noticingOn: tell !== null,
      allCommandsOn,
      screenOn,
      captureOn,
      voiceVisible: snapshot.visible,
      hasTool: tool !== null,
      voiceOff,
      dndOn: restState !== null || focusBreak !== null,
      passthroughOn,
      hasFailure: activeFailure !== null,
      hasInfo: activeInfo !== null,
    });

    // A leaving status label keeps its last content through the fade, but no longer takes focus or actions.
    if (activeKeys.size === 0) {
      prevFailureToken = null;
      prevInfoToken = null;
      prevTrouble = null;
      prevPassthroughOn = false;
      disclosure.clearTimers();
      draw.set({
        segments: draw.get().segments.map((seg) => ({
          ...seg,
          tabIndex: -1,
          onIconClick: undefined,
          actions: seg.actions?.map((action) => ({ ...action, onClick: () => {} })),
        })),
      });
      setShown(false);
      return;
    }

    disclosure.prune(activeKeys);

    // An open failure notice keeps the slot; the block's icon still shows beside it.
    if (blockStarted && disclosure.expanded() !== "failure") {
      disclosure.autoReveal("rest", dwellMs());
    }

    // Click-through ignores OS cursor events, so its tray hint auto-reveals on onset for --yui-dwell.
    if (passthroughOn && !prevPassthroughOn) {
      disclosure.autoReveal("passthrough", dwellMs());
    }
    prevPassthroughOn = passthroughOn;

    // The notebook's trouble opens like a failure notice, and leaves the slot to one that is open.
    const trouble = tell?.look === "trouble" ? tell.text : null;
    if (trouble !== null && trouble !== prevTrouble && disclosure.expanded() !== "failure") {
      disclosure.autoReveal("noticing", dwellMs());
    }
    prevTrouble = trouble;

    // Failure notices auto-reveal on arrival and fold after --yui-dwell without resetting on unrelated renders.
    const nextFailureToken = activeFailure?.token ?? null;
    if (
      nextFailureToken !== null &&
      nextFailureToken !== prevFailureToken &&
      !activeFailure?.closed
    ) {
      disclosure.autoReveal("failure", dwellMs());
    }
    prevFailureToken = nextFailureToken;

    const nextInfoToken = activeInfo?.token ?? null;
    if (nextInfoToken !== null && nextInfoToken !== prevInfoToken) {
      disclosure.autoReveal("info", dwellMs());
    }
    prevInfoToken = nextInfoToken;

    const { segments, wrapFailure, messaged } = buildStatusSegments({
      noticing: tell,
      onNoticingPress: (button) => noticing?.onPress(button),
      allCommandsOn,
      turnOffAllCommands: allCommandsCue.turnOff,
      screenOn,
      capture,
      pictureCue: captureCue?.picture() ?? null,
      onTurnOffCapture: settings ? (keyboard) => captureCue?.turnOff(keyboard) : undefined,
      onUndoCapture: settings ? (keyboard) => captureCue?.undo(keyboard) : undefined,
      voice: snapshot,
      tool,
      voiceOff,
      onTurnVoiceOn: () => voiceOutput?.setEnabled(true),
      restState,
      focusBreak,
      passthroughOn,
      activeFailure,
      activeInfo,
      expanded: disclosure.expanded(),
      onOpenSettings,
      onToggleVoice,
      onEndRest,
    });

    draw.set({ segments });

    el.classList.toggle("has-failure", activeFailure !== null || tell?.danger === true);
    el.classList.toggle("is-allow-all-only", allCommandsOn && segments.length === 1);
    if (wrapFailure) el.dataset.wrap = "true";
    else delete el.dataset.wrap;
    if (messaged) el.dataset.message = "true";
    else delete el.dataset.message;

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
      el.classList.remove("has-failure", "is-allow-all-only");
      delete el.dataset.wrap;
      delete el.dataset.message;
      disclosure.close();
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

  function setNoticing(source: NoticingTellSource): void {
    if (disposed) return;
    unsubscribeNoticing();
    noticing = source;
    unsubscribeNoticing = source.subscribe(render);
    render();
  }

  render();
  const unsubscribeScreenSettings = screenSettings?.subscribe(render) ?? ((): void => {});
  const unsubscribeVoice = voice.subscribe(render);
  const unsubscribeDnd = rest?.subscribeRest(render) ?? ((): void => {});
  const unsubscribeVoiceOutput = voiceOutput?.subscribe(render) ?? ((): void => {});
  const unsubscribeClickThrough = clickThrough?.subscribe(render) ?? ((): void => {});
  const unsubscribeNotice = notice?.subscribe(render) ?? ((): void => {});
  const unsubscribeInfo = info?.subscribe(render) ?? ((): void => {});
  const unsubscribeLocale = subscribeLocale(render);

  function dispose(): void {
    disposed = true;
    clearToolHold();
    clearShowFrame();
    cancelFade?.();
    cancelFade = null;
    unsubscribeScreenSettings();
    captureCue?.dispose();
    unsubscribeVoice();
    unsubscribeDnd();
    unsubscribeVoiceOutput();
    allCommandsCue.dispose();
    disclosure.dispose();
    unsubscribeClickThrough();
    unsubscribeNotice();
    unsubscribeInfo();
    unsubscribeLocale();
    unsubscribeNoticing();
    view.unmount();
    el.remove();
  }

  return { el, showTool, finishTool, hideTool, setNoticing, dispose };
}
