/** A folder access request card in the Ask window; Allow and Deny answer Rust directly. */

import type { LocalAccessRequestFrame } from "../../../../contract";

export type LocalAccessAnswerPort = (
  requestId: string,
  allow: boolean,
  note?: string,
) => Promise<void> | void;

export const localAccessRequestTitle = (_frame: LocalAccessRequestFrame): string => "";

export interface LocalAccessRequestCardProps {
  frame: LocalAccessRequestFrame;
  answer: LocalAccessAnswerPort;
}

export function LocalAccessRequestCard(_props: LocalAccessRequestCardProps) {
  return <section className="yui-ask-card yui-settings-card" />;
}
