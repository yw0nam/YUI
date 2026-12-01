// The `yui:<chat_id>` delivery target that names a YUI chat.
const PREFIX = /^yui:/i;

export function toTarget(chatId: string): string {
  return `yui:${chatId}`;
}

/** The chat a target names; a bare chat id names itself. */
export function chatOf(target: string): string {
  return target.trim().replace(PREFIX, "").trim();
}

export function looksLikeTarget(raw: string): boolean {
  return /^yui:\S+$/i.test(raw.trim());
}
