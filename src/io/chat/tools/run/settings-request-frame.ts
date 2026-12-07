/** A Settings request as the Ask window carries it, and the user's decision on it, beside the push Ask and its Answer. */

import type { AskAnswer } from "../../../../contract";
import type {
  LocalAccessRequestDecision,
  LocalAccessRequestFrame,
} from "../../../../contract/local-access";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import type { AskFrame } from "../../push/push-frames";
import type { PluginRequestDecision, PluginRequestFrame } from "./plugin-request-frame";

/** A Settings request as the Ask window draws it: the client raises it, so it never crosses the push transport. */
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

/** The user's pick on one Settings request: the paths they allowed (empty on Deny), and their trimmed note. */
export interface SettingsRequestDecision {
  type: "settings_request";
  request_id: string;
  allow: string[];
  note?: string;
}

/** What the Ask window shows: a push Ask, a Settings request, a Local access request or a Plugin request. */
export type AskWindowFrame =
  | AskFrame
  | SettingsRequestFrame
  | LocalAccessRequestFrame
  | PluginRequestFrame;
/** What the Ask window answers: an Ask's Answer, matched by ask_id, or a request's decision, matched by its type and request_id. */
export type AskWindowAnswer =
  | AskAnswer
  | SettingsRequestDecision
  | LocalAccessRequestDecision
  | PluginRequestDecision;
