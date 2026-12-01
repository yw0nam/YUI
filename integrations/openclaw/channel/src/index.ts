// The OpenClaw channel plugin entry: registers the YUI channel.
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/core";

export default defineChannelPluginEntry({
  id: "yui",
  name: "YUI",
  description: "Serves YUI's push transport.",
  plugin: {
    id: "yui",
    config: {
      listAccountIds: () => ["default"],
      resolveAccount: (cfg: { channels?: { yui?: object } }) => cfg.channels?.yui ?? {},
    },
    gateway: {
      startAccount: async (ctx: { accountId: string; abortSignal: AbortSignal; setStatus: (s: object) => void }) => {
        ctx.setStatus({ accountId: ctx.accountId, running: true });
        await new Promise((resolve) => ctx.abortSignal.addEventListener("abort", resolve, { once: true }));
      },
    },
    outbound: {
      deliveryMode: "direct",
      sendText: async () => ({ channel: "yui", messageId: "" }),
    },
  },
});
