/**
 * Status label — the screen-watch, capture, voice, tool and Rest tells in one label at the top of the character window.
 *
 * Pure renderer — firing ≠ judgment: it draws what the screen-watch and screenshot settings, the voice status, a
 * failed turn's notice and the backend's tool calls report. No brain, persona, or mode branching lives here.
 */

import "./status-label.css";
import { createElement } from "react";
import type { ToolStatus as TurnToolStatus } from "../../contract";
import { isMicErrorCode } from "../../io/voice/mic-error";
import type { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import type { SettingsPage } from "../../settings/panels/settings-pages";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import type { RestState } from "../../settings/rest/rest-choices";
import { clockOf, minutesLeft } from "../../settings/rest/rest-end";
import { afterFadeOut } from "../fade-out/fade-out";
import { subscribe as subscribeLocale, t } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type StatusLabelDraw, StatusLabelView, type ToolMark } from "./status-label-view";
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
  /** Makes the voice button a toggle that stops the listening; without it the button is a plain tell. */
  onToggleVoice?: () => void;
  /** What holds her own turns, behind the still moon segment; without it the segment is absent. */
  rest?: { rest(): RestState | null; subscribeRest(cb: () => void): () => void };
  /** Session-wide yui_exec Allow all commands mode; without it the standing cue is absent. */
  allCommands?: { on(): boolean; subscribe(cb: () => void): () => void; turnOff(): Promise<void> };
  /** The window's Click-through flag behind the still passthrough segment; without it the segment is absent. */
  clickThrough?: Pick<FlagSettingsStore, "get" | "subscribe">;
}

const TOOL_DONE_HOLD_MS = 1500;
const DEFAULT_DWELL_MS = 5000;

/** Reads the --yui-dwell token (ms), falling back to 5000 ms when stylesheets are absent. */
function readDwellMs(el: HTMLElement): number {
  const raw = getComputedStyle(el).getPropertyValue("--yui-dwell").trim();
  if (raw === "") return DEFAULT_DWELL_MS;
  const ms = raw.endsWith("ms")
    ? parseFloat(raw)
    : raw.endsWith("s")
      ? parseFloat(raw) * 1000
      : parseFloat(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_DWELL_MS;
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
  let passthroughOn = false;
  let passthroughHint = false;
  let passthroughHintTimer: ReturnType<typeof setTimeout> | null = null;
  let allCommandsOffErr = false;
  let turningOffAllCommands = false;
  let measuring = false;
  let showFrame: number | null = null;
  let cancelFade: (() => void) | null = null;
  let disposed = false;
  let action: (() => void) | null = null;

  function handleTurnOffAllCommands(): void {
    if (!allCommands || turningOffAllCommands || disposed) return;
    turningOffAllCommands = true;
    allCommandsOffErr = false;
    void allCommands
      .turnOff()
      .catch(() => {
        if (disposed) return;
        allCommandsOffErr = true;
        render();
      })
      .finally(() => {
        turningOffAllCommands = false;
      });
  }

  const draw = createDrawStore<StatusLabelDraw>({
    allCommands: allCommands
      ? { shown: false, compact: false, label: "", offLabel: "", ariaLabel: "", tabIndex: -1 }
      : null,
    allCommandsSeparator: false,
    screen: screenSettings ? { shown: false } : null,
    capture: settings ? { shown: false } : null,
    voice: { shown: false, tabIndex: -1, toggle: false },
    turn: false,
    separator: false,
    dot: { shown: false },
    label: { text: "", shown: false },
    action: { shown: false, tabIndex: -1, label: "", glyph: false },
    dnd: { shown: false, text: "", collapsed: false },
    dndSeparator: false,
    passthrough: { shown: false, text: "" },
    passthroughSeparator: false,
  });
  const view = mountReactRoot(
    el,
    createElement(StatusLabelView, {
      store: draw,
      onOpenSettings,
      onAction: () => action?.(),
      onToggleVoice,
      onTurnOffAllCommands: handleTurnOffAllCommands,
    }),
    { name: "status-label" },
  );
  mount.appendChild(el);

  function clearPassthroughHint(): void {
    if (passthroughHintTimer !== null) {
      clearTimeout(passthroughHintTimer);
      passthroughHintTimer = null;
    }
  }

  /** True when any visible segment label or the pill itself clips at the pill's width cap. */
  function overflows(): boolean {
    const lbl = el.querySelector<HTMLElement>(".yui-status__label");
    const dnd = el.querySelector<HTMLElement>(".yui-status__dnd");
    const dndLbl = el.querySelector<HTMLElement>(".yui-status__dnd-label");
    const ptLbl = el.querySelector<HTMLElement>(".yui-status__passthrough-label");
    const compact = el.classList.contains("is-compact-siblings");
    const lblVisible = lbl !== null && !lbl.hidden && !(compact && lbl.dataset.kind === "voice");
    const dndVisible = dnd !== null && !dnd.hidden && !compact;
    const clipped = (node: HTMLElement | null): boolean =>
      node !== null && !node.hidden && node.scrollWidth > node.clientWidth + 1;
    return (
      (lblVisible && clipped(lbl)) ||
      (dndVisible && clipped(dndLbl)) ||
      clipped(ptLbl) ||
      el.scrollWidth > el.clientWidth + 1
    );
  }

  /**
   * Fits Click-through within the pill cap in order: collapse voice/Rest text (keeping icons and
   * Rest's accessible name), drop the 5 s hint to the short label, then ellipsize Click-through
   * so notices and tool names stay visible.
   */
  function syncCompactSiblings(): void {
    if (measuring) return;
    measuring = true;
    try {
      el.classList.remove("is-compact-siblings", "is-truncate-passthrough");
      const current = draw.get();
      const fullPassthroughText = passthroughOn
        ? t(passthroughHint ? "status.click_through_long_hint" : "status.click_through")
        : current.passthrough.text;
      if (current.dnd.collapsed || current.passthrough.text !== fullPassthroughText) {
        draw.set({
          dnd: { ...current.dnd, collapsed: false },
          passthrough: { ...current.passthrough, text: fullPassthroughText },
        });
      }
      if (el.hidden || !passthroughOn || el.dataset.wrap === "true") return;
      if (!overflows()) return;

      const latest = draw.get();
      const canCollapseVoice = latest.label.shown && latest.label.kind === "voice";
      const canCollapseDnd = latest.dnd.shown;
      if (canCollapseVoice || canCollapseDnd) {
        el.classList.add("is-compact-siblings");
        if (canCollapseDnd) draw.set({ dnd: { ...latest.dnd, collapsed: true } });
        if (!overflows()) return;
      }

      if (passthroughHint) {
        const shortText = t("status.click_through");
        draw.set({ passthrough: { ...draw.get().passthrough, text: shortText } });
        if (!overflows()) return;
      }

      el.classList.add("is-truncate-passthrough");
    } finally {
      measuring = false;
    }
  }

  function render(): void {
    const screenOn = screenSettings ? screenSettings.get().enabled : false;
    const captureOn = settings ? settings.get().enabled : false;
    const snapshot = voice.get();
    const restState = rest?.rest() ?? null;
    const dndOn = restState !== null;
    const allCommandsOn = allCommands?.on() ?? false;
    if (!allCommandsOn) allCommandsOffErr = false;
    const nextPassthrough = clickThrough ? clickThrough.get().enabled : false;
    if (nextPassthrough && !passthroughOn) {
      passthroughOn = true;
      passthroughHint = true;
      clearPassthroughHint();
      passthroughHintTimer = setTimeout(() => {
        passthroughHintTimer = null;
        passthroughHint = false;
        render();
      }, readDwellMs(el));
    } else if (!nextPassthrough && passthroughOn) {
      passthroughOn = false;
      passthroughHint = false;
      clearPassthroughHint();
    }
    const turnNotice = notice?.get() ?? null;
    const offErrNotice: TurnNotice | null =
      allCommandsOn && allCommandsOffErr
        ? {
            message: t("status.allow_all_off_err"),
            action: { label: t("status.allow_all_try_again"), onClick: handleTurnOffAllCommands },
            wrap: true,
          }
        : null;
    const activeNotice = offErrNotice ?? turnNotice;
    const shown =
      allCommandsOn ||
      screenOn ||
      captureOn ||
      snapshot.visible ||
      tool !== null ||
      dndOn ||
      passthroughOn ||
      activeNotice !== null;
    // A leaving status label keeps its last content through the fade, but no longer offers its action.
    if (!shown) {
      action = null;
      const prevAll = draw.get().allCommands;
      draw.set({
        ...(prevAll ? { allCommands: { ...prevAll, tabIndex: -1 } } : {}),
        action: { ...draw.get().action, tabIndex: -1 },
        voice: { ...draw.get().voice, tabIndex: -1 },
      });
      setShown(false);
      return;
    }
    const voiceLabel = voiceLabelOf(snapshot);

    const mark: Pick<StatusLabelDraw["dot"], "tool" | "voice"> = tool
      ? { tool: tool.state }
      : activeNotice
        ? { voice: "error" }
        : snapshot.visible
          ? { voice: snapshot.state }
          : {};
    const label = tool
      ? tool.label
      : activeNotice
        ? activeNotice.message
        : snapshot.visible
          ? voiceLabel
          : "";
    const labelKind: StatusLabelDraw["label"]["kind"] = tool
      ? "tool"
      : activeNotice
        ? "notice"
        : snapshot.visible
          ? "voice"
          : undefined;
    const segment = label !== "";
    // A typed turn has no mic to lead its notice, so the notice brings its own mark; the off-error already leads with its warning triangle.
    const turnMark = turnNotice !== null && !offErrNotice && !tool && !snapshot.visible;

    // The notice's action, or beside a blocked mic the privacy pane, whichever owns the label.
    const openMic =
      !tool && !activeNotice && snapshot.state === "error" && snapshot.detail === "mic_denied"
        ? onOpenMicSettings
        : undefined;
    const micBlocked = openMic !== undefined;
    const offered = tool
      ? undefined
      : openMic
        ? { label: t("voice.action_mic_settings"), onClick: openMic }
        : activeNotice?.action;
    // The notice's action is its last step: once taken, the notice has nothing left to say.
    action =
      offered && offered === activeNotice?.action
        ? () => {
            if (offErrNotice) {
              allCommandsOffErr = false;
              render();
            } else {
              notice?.clear();
            }
            offered.onClick();
          }
        : (offered?.onClick ?? null);
    const toggleOffered = onToggleVoice !== undefined && snapshot.visible;
    const allCommandsCompact = tool !== null || activeNotice !== null;

    draw.set({
      allCommands: allCommands
        ? {
            shown: allCommandsOn,
            compact: allCommandsCompact,
            label: t("status.allow_all_on"),
            offLabel: t("status.allow_all_off"),
            ariaLabel: t("status.allow_all_off_aria"),
            tabIndex: allCommandsOn ? 0 : -1,
          }
        : null,
      allCommandsSeparator:
        allCommandsOn && (screenOn || captureOn || snapshot.visible || turnMark || segment),
      screen: screenSettings ? { shown: screenOn, label: t("screen.watching") } : null,
      capture: settings ? { shown: captureOn, label: t("capture.watching") } : null,
      voice: {
        shown: snapshot.visible,
        state: snapshot.state,
        label: t("aria.voice_input", { label: voiceLabel }),
        tabIndex: toggleOffered ? 0 : -1,
        toggle: toggleOffered,
      },
      turn: turnMark,
      separator: segment && (screenOn || captureOn || snapshot.visible || turnMark),
      dot: { shown: segment, ...mark },
      label: { text: label, shown: segment, kind: labelKind },
      action: {
        shown: offered !== undefined,
        tabIndex: offered ? 0 : -1,
        label: offered ? offered.label : draw.get().action.label,
        glyph: micBlocked,
      },
      // A still segment: no dot, no pulse; it follows the other tells after its own separator.
      dnd: {
        shown: dndOn,
        text: restState ? restTextOf(restState) : draw.get().dnd.text,
        collapsed: false,
      },
      dndSeparator:
        dndOn && (allCommandsOn || screenOn || captureOn || snapshot.visible || segment),
      // Still Click-through segment: 5 s onset exit hint, then short label; no dot, no pulse.
      passthrough: {
        shown: passthroughOn,
        text: passthroughOn
          ? t(passthroughHint ? "status.click_through_long_hint" : "status.click_through")
          : draw.get().passthrough.text,
      },
      passthroughSeparator:
        passthroughOn &&
        (allCommandsOn || screenOn || captureOn || snapshot.visible || segment || dndOn),
    });

    el.classList.toggle(
      "is-allow-all-only",
      allCommandsOn && !tool && (activeNotice === null || offErrNotice !== null),
    );
    // A server message or a notice widens the label to the window's width less its gutters.
    const messaged =
      !tool && (activeNotice !== null || (snapshot.state === "error" && Boolean(snapshot.message)));
    if (messaged) el.dataset.message = "true";
    else delete el.dataset.message;
    if (!tool && activeNotice?.wrap) el.dataset.wrap = "true";
    else delete el.dataset.wrap;

    setShown(true);
    syncCompactSiblings();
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
      el.classList.remove("is-compact-siblings", "is-truncate-passthrough", "is-allow-all-only");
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
  const resizeObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          if (!disposed && !el.hidden) syncCompactSiblings();
        })
      : null;
  resizeObserver?.observe(el);
  resizeObserver?.observe(mount);
  const unsubscribeScreenSettings = screenSettings?.subscribe(render) ?? ((): void => {});
  const unsubscribeSettings = settings?.subscribe(render) ?? ((): void => {});
  const unsubscribeVoice = voice.subscribe(render);
  const unsubscribeDnd = rest?.subscribeRest(render) ?? ((): void => {});
  const unsubscribeAllCommands = allCommands?.subscribe(render) ?? ((): void => {});
  const unsubscribeClickThrough = clickThrough?.subscribe(render) ?? ((): void => {});
  const unsubscribeNotice = notice?.subscribe(render) ?? ((): void => {});
  const unsubscribeLocale = subscribeLocale(render);

  function dispose(): void {
    disposed = true;
    clearToolHold();
    clearPassthroughHint();
    clearShowFrame();
    cancelFade?.();
    cancelFade = null;
    resizeObserver?.disconnect();
    unsubscribeScreenSettings();
    unsubscribeSettings();
    unsubscribeVoice();
    unsubscribeDnd();
    unsubscribeAllCommands();
    unsubscribeClickThrough();
    unsubscribeNotice();
    unsubscribeLocale();
    view.unmount();
    el.remove();
  }

  return { el, showTool, finishTool, hideTool, dispose };
}
