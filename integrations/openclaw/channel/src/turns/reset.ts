// A chat's reset: the session's own reset trigger, dispatched as a command the socket's key authorizes, its acknowledgement unspoken.
import { clearDelegations } from "../activity/hub.js";
import { dispatchMessage, type Message } from "./dispatch.js";

export function resetSession(chat: Omit<Message, "messageId" | "text" | "command" | "replyOptions" | "delivery">): void {
  clearDelegations(chat.chatId);
  const trigger = chat.cfg.session?.resetTriggers?.[0] ?? "/new";
  dispatchMessage({
    ...chat,
    messageId: `reset-${Date.now()}`,
    text: trigger,
    command: true,
    replyOptions: {},
    delivery: { deliver: async () => {} },
  }).catch((error: unknown) =>
    chat.log?.warn?.(`yui: reset failed chat=${chat.chatId}: ${error instanceof Error ? error.message : String(error)}`),
  );
}
