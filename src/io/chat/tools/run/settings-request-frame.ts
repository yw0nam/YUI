/** A Settings request as the Ask window carries it, and the user's decision on it, beside the WebSocket Ask and its Answer. */

import type { AskAnswer, LocalAccessRequestFrame } from "../../../../contract";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import type { AskFrame } from "../../websocket/websocket-frames";
import type { PluginRequestDecision, PluginRequestFrame } from "./plugin-request-frame";

/** A Settings request as the Ask window draws it: the client raises it, so it never crosses the WebSocket transport. */
export interface SettingsRequestFrame {
  type: "settings_request";
  request_id: string;
  /** The character's name, as the card's title shows it. */
  name: string;
  changes: SettingsChange[];
  why?: string;
  /** Epoch ms; set when the frame heads the queue. */
  expires_at?: number;
}

/** Code points a decision's note keeps, the cap the why has on the card. */
export const NOTE_MAX = 200;

/** Code points a why keeps on the card, matching the WebSocket placeholder cap. */
export const WHY_MAX = 200;

/** How long an expired or stopped request card stays visible before it leaves the Ask window. */
export const ASK_LINGER_MS = 2_200;

/** The user's pick on one Settings request: the paths they allowed (empty on Deny), and their trimmed note. */
export interface SettingsRequestDecision {
  type: "settings_request";
  request_id: string;
  allow: string[];
  note?: string;
}

/** What the Ask window shows: a WebSocket Ask, a Settings request, a Plugin request, or a folder access request. */
export type AskWindowFrame =
  | AskFrame
  | SettingsRequestFrame
  | PluginRequestFrame
  | LocalAccessRequestFrame;
/** What the Ask window answers through the bridge: an Ask's Answer or a settings/plugin decision. */
export type AskWindowAnswer = AskAnswer | SettingsRequestDecision | PluginRequestDecision;

/** The Ask window's key for one frame: an Ask's ask id, or the frame's type and request id. */
export const askFrameKey = (frame: AskWindowFrame): string =>
  frame.type === "ask" ? `ask:${frame.ask.ask_id}` : `${frame.type}:${frame.request_id}`;

/** Whether a card still takes the user's answer: an Ask, or a request outside a phase. */
export function takesAnswer(frame: AskWindowFrame): boolean {
  return (
    (frame.type !== "plugin_request" && frame.type !== "local_access_request") ||
    frame.phase === undefined
  );
}
