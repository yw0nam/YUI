/** Pure segment builder for the status label: maps tell states to icon draws and failure metadata. */

import { isMicErrorCode } from "../../io/voice/mic-error";
import type { SettingsFocus, SettingsTab } from "../../settings/panels/settings-tabs";
import { isRunning, type RestState } from "../../settings/rest/rest-choices";
import { clockOf, minutesLeft } from "../../settings/rest/rest-end";
import type { FocusBreak } from "../../settings/rest/rest-settings";
import { t } from "../i18n";
import { formatLastPicture, type NoticingLastPicture, type NoticingTell } from "./noticing-tell";
import type { StatusSegmentKey } from "./status-disclosure";
import type { StatusSegmentDraw, ToolMark } from "./status-label-view";
import type { TurnNotice } from "./turn-notice";
import type { VoiceInputStatusSnapshot } from "./voice-input-status";

export interface ActiveFailure {
  token: string | TurnNotice;
  message: string;
  closed?: boolean;
  action?: { label: string; onClick: () => void };
}

export interface FailureInputs {
  offErrNotice: TurnNotice | null;
  offErrId: number | null;
  clearOffErr: () => void;
  turnNotice: TurnNotice | null;
  clearTurnNotice?: () => void;
  voice: VoiceInputStatusSnapshot;
  onOpenMicSettings?: () => void;
}

export type CaptureSegmentMode = "off" | "display" | "window" | "turned_off" | "picture";

export interface StatusSegmentsInput {
  /** The noticing feature's notebook; null while it is off. */
  noticing: NoticingTell | null;
  onNoticingPress: (button: HTMLElement) => void;
  allCommandsOn: boolean;
  turnOffAllCommands: () => void;
  screenOn: boolean;
  capture: CaptureSegmentMode;
  /** The recent noticing picture shown while capture is `"picture"`. */
  pictureCue?: NoticingLastPicture | null;
  onTurnOffCapture?: (keyboard?: boolean) => void;
  onUndoCapture?: (keyboard?: boolean) => void;
  voice: VoiceInputStatusSnapshot;
  tool: { state: ToolMark; label: string } | null;
  /** Her voice is off while a Focus runs. */
  voiceOff: boolean;
  onTurnVoiceOn: () => void;
  restState: RestState | null;
  /** The break after a Focus, drawn in place of a quiet span. */
  focusBreak: Pick<FocusBreak, "endsAt"> | null;
  passthroughOn: boolean;
  activeFailure: ActiveFailure | null;
  /** The neutral notice; the caller passes null while a failure shows. */
  activeInfo: ActiveFailure | null;
  expanded: StatusSegmentKey | null;
  onOpenSettings?: (page?: SettingsTab, focus?: SettingsFocus) => void;
  onToggleVoice?: () => void;
  onEndRest?: () => void;
}

export interface StatusSegmentsOutput {
  segments: StatusSegmentDraw[];
  wrapFailure: boolean;
  messaged: boolean;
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

/** Resolves the highest-priority active failure notice and its stable arrival token. */
export function resolveFailure({
  offErrNotice,
  offErrId,
  clearOffErr,
  turnNotice,
  clearTurnNotice,
  voice,
  onOpenMicSettings,
}: FailureInputs): ActiveFailure | null {
  if (offErrNotice) {
    return {
      token: `allCommands:${offErrId}`,
      message: offErrNotice.message,
      action: offErrNotice.action
        ? {
            label: offErrNotice.action.label,
            onClick: () => {
              clearOffErr();
              offErrNotice.action!.onClick();
            },
          }
        : undefined,
    };
  }
  if (turnNotice) {
    return {
      token: turnNotice,
      message: turnNotice.message,
      closed: turnNotice.closed,
      action: turnNotice.action
        ? {
            label: turnNotice.action.label,
            // The notice's action is its last step: once taken, the notice has nothing left to say.
            onClick: () => {
              clearTurnNotice?.();
              turnNotice.action!.onClick();
            },
          }
        : undefined,
    };
  }
  if (voice.state === "error" && voice.detail === "mic_denied") {
    return {
      token: "mic_denied",
      message: t("voice.error.mic_denied"),
      action: onOpenMicSettings
        ? {
            label: t("voice.action_mic_settings"),
            onClick: onOpenMicSettings,
          }
        : undefined,
    };
  }
  return null;
}

/** The neutral notice with its action, which clears the notice and then runs. */
export function resolveInfo(notice: TurnNotice | null, clear: () => void): ActiveFailure | null {
  if (notice === null) return null;
  return {
    token: notice,
    message: notice.message,
    action: notice.action
      ? {
          label: notice.action.label,
          onClick: () => {
            clear();
            notice.action!.onClick();
          },
        }
      : undefined,
  };
}

/** Returns the set of active segment keys for disclosure pruning. */
export function activeSegmentKeys(state: {
  noticingOn: boolean;
  allCommandsOn: boolean;
  screenOn: boolean;
  captureOn: boolean;
  voiceVisible: boolean;
  hasTool: boolean;
  voiceOff: boolean;
  dndOn: boolean;
  passthroughOn: boolean;
  hasFailure: boolean;
  hasInfo: boolean;
}): Set<StatusSegmentKey> {
  const keys = new Set<StatusSegmentKey>();
  if (state.noticingOn) keys.add("noticing");
  if (state.allCommandsOn) keys.add("allCommands");
  if (state.screenOn) keys.add("screen");
  if (state.captureOn) keys.add("capture");
  if (state.voiceVisible) keys.add("voice");
  if (state.hasTool) keys.add("tool");
  if (state.voiceOff) keys.add("voiceOff");
  if (state.dndOn) keys.add("rest");
  if (state.passthroughOn) keys.add("passthrough");
  if (state.hasFailure) keys.add("failure");
  if (state.hasInfo) keys.add("info");
  return keys;
}

/** Maps active status tells and the expanded segment key to view draw payloads. */
export function buildStatusSegments({
  noticing,
  onNoticingPress,
  allCommandsOn,
  turnOffAllCommands,
  screenOn,
  capture,
  pictureCue,
  onTurnOffCapture,
  onUndoCapture,
  voice,
  tool,
  voiceOff,
  onTurnVoiceOn,
  restState,
  focusBreak,
  passthroughOn,
  activeFailure,
  activeInfo,
  expanded,
  onOpenSettings,
  onToggleVoice,
  onEndRest,
}: StatusSegmentsInput): StatusSegmentsOutput {
  const voiceLabel = voiceLabelOf(voice);
  const segments: StatusSegmentDraw[] = [];

  if (allCommandsOn) {
    const label = t("status.allow_all_on");
    segments.push({
      key: "allCommands",
      ariaLabel: label,
      detail: label,
      expanded: expanded === "allCommands",
      tabIndex: 0,
      actions: [
        {
          label: t("status.turn_off"),
          onClick: turnOffAllCommands,
          className: "yui-status__allow-all-off",
        },
      ],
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
      actions: onOpenSettings
        ? [
            {
              label: t("screen.action_open_page"),
              onClick: () => onOpenSettings("talk"),
            },
          ]
        : undefined,
    });
  }
  if (noticing !== null) {
    segments.push({
      key: "noticing",
      // A trouble's words are its detail, so the live region does not read them twice.
      ariaLabel: noticing.look === "trouble" ? t("noticing.sign_trouble") : noticing.text,
      detail: noticing.text,
      expanded: expanded === "noticing" && !noticing.menuOpen,
      tabIndex: 0,
      look: noticing.look,
      menuOpen: noticing.menuOpen,
      onIconClick: onNoticingPress,
      actions: noticing.action ? [noticing.action] : undefined,
    });
  }
  if (capture !== "off") {
    if (capture === "picture") {
      if (pictureCue) {
        const label = formatLastPicture(pictureCue);
        segments.push({
          key: "capture",
          ariaLabel: label,
          detail: label,
          expanded: expanded === "capture",
          tabIndex: 0,
          captureDot: false,
          liveOff: true,
        });
      }
    } else {
      const openConn = onOpenSettings
        ? {
            label: t("capture.action_open_page"),
            onClick: () => onOpenSettings("connection", "permissions"),
          }
        : null;
      const label =
        capture === "turned_off"
          ? t("capture.turned_off")
          : capture === "window"
            ? t("capture.watching_window")
            : t("capture.watching");
      const actions =
        capture === "turned_off"
          ? onUndoCapture
            ? [{ label: t("status.undo"), onClick: onUndoCapture }]
            : []
          : [
              ...(capture === "window" && onTurnOffCapture
                ? [{ label: t("status.turn_off"), onClick: onTurnOffCapture }]
                : []),
              ...(openConn ? [openConn] : []),
            ];
      segments.push({
        key: "capture",
        ariaLabel: label,
        detail: label,
        expanded: expanded === "capture",
        tabIndex: 0,
        captureDot: capture !== "turned_off",
        actions: actions.length > 0 ? actions : undefined,
      });
    }
  }
  if (voice.visible) {
    segments.push({
      key: "voice",
      ariaLabel: t("aria.voice_input", { label: voiceLabel }),
      detail: voiceLabel,
      expanded: expanded === "voice",
      tabIndex: 0,
      voiceState: voice.state,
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
  if (voiceOff) {
    const label = t("status.voice_off");
    segments.push({
      key: "voiceOff",
      ariaLabel: label,
      detail: label,
      expanded: expanded === "voiceOff",
      tabIndex: 0,
      actions: [{ label: t("status.voice_turn_on"), onClick: onTurnVoiceOn }],
    });
  }
  const restText = focusBreak
    ? t("status.break_left", { n: minutesLeft(focusBreak.endsAt, Date.now()) })
    : restState && restTextOf(restState);
  if (restText !== null) {
    segments.push({
      key: "rest",
      ariaLabel: restText,
      detail: restText,
      onBreak: focusBreak !== null,
      expanded: expanded === "rest",
      tabIndex: 0,
      actions:
        (focusBreak !== null || isRunning(restState)) && onEndRest
          ? [{ label: t("character_menu.rest_end"), onClick: onEndRest }]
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
      ariaLabel: t("status.failure_icon"),
      detail: activeFailure.message,
      expanded: expanded === "failure",
      tabIndex: 0,
      actions: activeFailure.action ? [activeFailure.action] : undefined,
    });
  }

  if (activeInfo !== null) {
    segments.push({
      key: "info",
      ariaLabel: t("status.notice_icon"),
      detail: activeInfo.message,
      expanded: expanded === "info",
      tabIndex: 0,
      actions: activeInfo.action ? [activeInfo.action] : undefined,
    });
  }

  const wrapFailure =
    (expanded === "noticing" && noticing?.look === "trouble" && !noticing.menuOpen) ||
    (expanded === "capture" && capture === "turned_off") ||
    (expanded === "failure" && activeFailure !== null) ||
    (expanded === "info" && activeInfo !== null);
  const messaged =
    wrapFailure || (expanded === "voice" && voice.state === "error" && Boolean(voice.message));
  return { segments, wrapFailure, messaged };
}
