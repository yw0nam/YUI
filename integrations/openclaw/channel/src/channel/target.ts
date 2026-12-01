// The chat a `yui:<chat_id>` delivery target names.
const PREFIX = /^yui:/i;

export function chatOfTarget(target: string): string {
  return target.trim().replace(PREFIX, "").trim();
}
