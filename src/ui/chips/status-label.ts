/**
 * Status label — the screen-watch, capture, voice, tool, Rest, Click-through, all-commands and
 * failure tells in one icon-first label at the top of the character window.
 *
 * Pure renderer — firing ≠ judgment: it draws what its settings, voice status, failed-turn notice
 * and backend tool calls report. No brain, persona, or mode branching lives here.
 */

import "./status-label.css";
import { createElement } from "react";
import type { ToolStatus as TurnToolStatus } from "../../contract";
import { isMicErrorCode } from "../../io/voice/mic-error";
import type { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import type { SettingsPage } from "../../settings/panels/settings-pages";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import { isRunning, type RestState } from "../../settings/rest/rest-choices";
import { clockOf, minutesLeft } from "../../settings/rest/rest-end";
import { afterFadeOut } from "../fade-out/fade-out";
import { subscribe as subscribeLocale, t } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type AllCommandsCue, createAllCommandsCue } from "./all-commands-cue";
import { createStatusDisclosure, type StatusSegmentKey } from "./status-disclosure";
import {
  type StatusLabelDraw,
  StatusLabelView,
  type StatusSegmentDraw,
  type ToolMark,
} from "./status-label-view";
import { getToolLabel } from "./tool-labels";
import type { TurnNotice, TurnNoticeStore } from "./turn-notice";
import type { VoiceInputStatus, VoiceInputStatusSnapshot } from "./voice-input-status";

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
  dispose(): void;
}

interface StatusLabelOptions {
  mount: HTMLElement;
  /** The screenshot setting behind the capture segment; without it the segment is absent. */
  settings?: Pick<ReturnType<typeof createScreenshotSettings>, "get" | "subscribe">;
  /** The screen-watch setting behind the eye segment; without it the segment is absent. */
  screenSettings?: Pick<FlagSettingsStore, "get" | "subscribe">;
  voice: VoiceInputStatus;
  /** Opens the settings panel (or a specific page when named). */
  onOpenSettings?: (page?: SettingsPage) => void;
  /** Opens the system's microphone privacy pane beside a blocked mic; without it the label offers none. */
  onOpenMicSettings?: () => void;
  /** A failed turn's notice and its action; without it the label carries none. */
  notice?: Pick<TurnNoticeStore, "get" | "subscribe" | "clear">;
  /** Toggles voice input on mic click; without it clicking the mic reveals its detail. */
  onToggleVoice?: () => void;
  /** What holds her own turns, behind the still moon segment; without it the segment is absent. */
  rest?: { rest(): RestState | null; subscribeRest(cb: () => void): () => void };
  /** Ends a running Rest or Focus early from Rest's revealed detail; without it no End now action shows. */
  onEndRest?: () => void;
  /** Session-wide yui_exec Allow all commands mode; without it the standing cue is absent. */
  allCommands?: AllCommandsCue;
  /** The window's Click-through flag behind the still passthrough segment; without it the segment is absent. */
  clickThrough?: Pick<FlagSettingsStore, "get" | "subscribe">;
}

const TOOL_DONE_HOLD_MS = 1500;
const DEFAULT_DWELL_MS = 5000;
const DEFAULT_HIDE_DELAY_MS = 200;

/** Reads a CSS duration token in ms, falling back when stylesheets are absent. */
function readDurationMs(el: HTMLElement, token: string, fallback: number): number {
  const raw = getComputedStyle(el).getPropertyValue(token).trim();
  if (raw === "") return fallback;
  const ms = raw.endsWith("ms")
    ? parseFloat(raw)
    : raw.endsWith("s")
      ? parseFloat(raw) * 1000
      : parseFloat(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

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

interface ActiveFailure {
  token: string | TurnNotice;
  message: string;
  action?: { label: string; onClick: () => void; glyph?: boolean };
}

export function createStatusLabel({
  mount,
  settings,
  screenSettings,
  voice,
  onOpenSettings,
  onOpenMicSettings,
  notice,
  onToggleVoice,
  rest,
  onEndRest,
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
  let showFrame: number | null = null;
  let cancelFade: (() => void) | null = null;
  let disposed = false;

  const disclosure = createStatusDisclosure({
    el,
    onChange: () => render(),
    readHideDelayMs: () => readDurationMs(el, "--yui-dur", DEFAULT_HIDE_DELAY_MS),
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

  function resolveFailure(snapshot: VoiceInputStatusSnapshot): ActiveFailure | null {
    const offErrNotice = allCommandsCue.errorNotice();
    if (offErrNotice) {
      return {
        token: `allCommands:${allCommandsCue.errorId()}`,
        message: offErrNotice.message,
        action: offErrNotice.action
          ? {
              label: offErrNotice.action.label,
              onClick: () => {
                allCommandsCue.clearError();
                offErrNotice.action!.onClick();
              },
            }
          : undefined,
      };
    }
    const turnNotice = notice?.get() ?? null;
    if (turnNotice) {
      return {
        token: turnNotice,
        message: turnNotice.message,
        action: turnNotice.action
          ? {
              label: turnNotice.action.label,
              // The notice's action is its last step: once taken, the notice has nothing left to say.
              onClick: () => {
                notice?.clear();
                turnNotice.action!.onClick();
              },
            }
          : undefined,
      };
    }
    if (snapshot.state === "error" && snapshot.detail === "mic_denied") {
      return {
        token: "mic_denied",
        message: t("voice.error.mic_denied"),
        action: onOpenMicSettings
          ? {
              label: t("voice.action_mic_settings"),
              onClick: onOpenMicSettings,
              glyph: true,
            }
          : undefined,
      };
    }
    return null;
  }

  function render(): void {
    const allCommandsOn = allCommandsCue.on();
    const screenOn = screenSettings ? screenSettings.get().enabled : false;
    const captureOn = settings ? settings.get().enabled : false;
    const snapshot = voice.get();
    const restState = rest?.rest() ?? null;
    const dndOn = restState !== null;
    const passthroughOn = clickThrough ? clickThrough.get().enabled : false;
    const activeFailure = resolveFailure(snapshot);

    const activeKeys = new Set<StatusSegmentKey>();
    if (allCommandsOn) activeKeys.add("allCommands");
    if (screenOn) activeKeys.add("screen");
    if (captureOn) activeKeys.add("capture");
    if (snapshot.visible) activeKeys.add("voice");
    if (tool !== null) activeKeys.add("tool");
    if (dndOn) activeKeys.add("rest");
    if (passthroughOn) activeKeys.add("passthrough");
    if (activeFailure !== null) activeKeys.add("failure");

    // A leaving status label keeps its last content through the fade, but no longer takes focus or actions.
    if (activeKeys.size === 0) {
      prevFailureToken = null;
      disclosure.clearTimers();
      draw.set({
        segments: draw.get().segments.map((seg) => ({
          ...seg,
          tabIndex: -1,
          onIconClick: undefined,
          action: seg.action ? { ...seg.action, onClick: () => {} } : undefined,
        })),
      });
      setShown(false);
      return;
    }

    disclosure.prune(activeKeys);

    // Failure notices auto-reveal on arrival and fold after --yui-dwell without resetting on unrelated renders.
    const nextFailureToken = activeFailure?.token ?? null;
    if (nextFailureToken !== null && nextFailureToken !== prevFailureToken) {
      disclosure.autoReveal("failure", readDurationMs(el, "--yui-dwell", DEFAULT_DWELL_MS));
    }
    prevFailureToken = nextFailureToken;

    const expanded = disclosure.expanded();
    const voiceLabel = voiceLabelOf(snapshot);
    const segments: StatusSegmentDraw[] = [];

    if (allCommandsOn) {
      const label = t("status.allow_all_on");
      segments.push({
        key: "allCommands",
        ariaLabel: label,
        detail: label,
        expanded: expanded === "allCommands",
        tabIndex: 0,
        action: {
          label: t("status.allow_all_off"),
          onClick: allCommandsCue.turnOff,
          className: "yui-status__allow-all-off",
        },
      });
    }
    if (screenOn) {
      const label = t("screen.watching");
      segments.push({
        key: "screen",
        ariaLabel: label,
        detail: label,
        expanded: expanded === "screen",
        tabIndex: 0,
        onIconClick: () => onOpenSettings?.("react"),
      });
    }
    if (captureOn) {
      const label = t("capture.watching");
      segments.push({
        key: "capture",
        ariaLabel: label,
        detail: label,
        expanded: expanded === "capture",
        tabIndex: 0,
        onIconClick: () => onOpenSettings?.(),
      });
    }
    if (snapshot.visible) {
      segments.push({
        key: "voice",
        ariaLabel: t("aria.voice_input", { label: voiceLabel }),
        detail: voiceLabel,
        expanded: expanded === "voice",
        tabIndex: 0,
        voiceState: snapshot.state,
        voiceToggle: onToggleVoice !== undefined,
        onIconClick: onToggleVoice,
      });
    }
    if (tool !== null) {
      segments.push({
        key: "tool",
        ariaLabel: tool.label,
        detail: tool.label,
        expanded: expanded === "tool",
        tabIndex: 0,
        toolState: tool.state,
      });
    }
    if (restState !== null) {
      const text = restTextOf(restState);
      segments.push({
        key: "rest",
        ariaLabel: text,
        detail: text,
        expanded: expanded === "rest",
        tabIndex: 0,
        action:
          isRunning(restState) && onEndRest
            ? { label: t("character_menu.rest_end"), onClick: onEndRest }
            : undefined,
      });
    }
    if (passthroughOn) {
      const text = t("status.click_through");
      segments.push({
        key: "passthrough",
        ariaLabel: text,
        detail: text,
        expanded: expanded === "passthrough",
        tabIndex: 0,
      });
    }
    if (activeFailure !== null) {
      segments.push({
        key: "failure",
        ariaLabel: activeFailure.message,
        detail: activeFailure.message,
        expanded: expanded === "failure",
        tabIndex: 0,
        action: activeFailure.action,
      });
    }

    draw.set({ segments });

    el.classList.toggle("has-failure", activeFailure !== null);
    el.classList.toggle("is-allow-all-only", allCommandsOn && segments.length === 1);
    const wrapFailure = expanded === "failure" && activeFailure !== null;
    if (wrapFailure) el.dataset.wrap = "true";
    else delete el.dataset.wrap;
    const messaged =
      wrapFailure ||
      (expanded === "voice" && snapshot.state === "error" && Boolean(snapshot.message));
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

  render();
  const unsubscribeScreenSettings = screenSettings?.subscribe(render) ?? ((): void => {});
  const unsubscribeSettings = settings?.subscribe(render) ?? ((): void => {});
  const unsubscribeVoice = voice.subscribe(render);
  const unsubscribeDnd = rest?.subscribeRest(render) ?? ((): void => {});
  const unsubscribeClickThrough = clickThrough?.subscribe(render) ?? ((): void => {});
  const unsubscribeNotice = notice?.subscribe(render) ?? ((): void => {});
  const unsubscribeLocale = subscribeLocale(render);

  function dispose(): void {
    disposed = true;
    clearToolHold();
    clearShowFrame();
    cancelFade?.();
    cancelFade = null;
    unsubscribeScreenSettings();
    unsubscribeSettings();
    unsubscribeVoice();
    unsubscribeDnd();
    allCommandsCue.dispose();
    disclosure.dispose();
    unsubscribeClickThrough();
    unsubscribeNotice();
    unsubscribeLocale();
    view.unmount();
    el.remove();
  }

  return { el, showTool, finishTool, hideTool, dispose };
}
