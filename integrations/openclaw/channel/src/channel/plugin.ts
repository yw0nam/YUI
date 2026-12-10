// The YUI channel plugin: account config, the delivery target, outbound sends and the gateway that runs the socket.
import type { ChannelPlugin } from "openclaw/plugin-sdk/core";
import { sendPayload, sendText } from "../gateway/outbound.js";
import { startAccount } from "../gateway/start-account.js";
import { DEFAULT_ACCOUNT_ID, inspectAccount, resolveAccount, type YuiAccount } from "./account.js";
import { approvalCapability } from "./approval-capability.js";
import { speakingRules } from "./speaking-rules.js";
import { looksLikeTarget } from "./target.js";

export const yuiPlugin: ChannelPlugin<YuiAccount> = {
  id: "yui",
  meta: {
    id: "yui",
    label: "YUI",
    selectionLabel: "YUI",
    docsPath: "https://github.com/yw0nam/YUI/tree/main/integrations/openclaw",
    blurb: "Talk to the agent through a YUI desktop character over a local WebSocket.",
  },
  capabilities: { chatTypes: ["direct"] },
  config: {
    listAccountIds: () => [DEFAULT_ACCOUNT_ID],
    resolveAccount,
    inspectAccount,
    isConfigured: (account) => account.configured,
  },
  messaging: {
    targetResolver: { looksLikeId: looksLikeTarget, hint: "yui:<chat_id>" },
  },
  agentPrompt: { inboundFormattingHints: speakingRules, questionInputMode: "buttons" },
  approvalCapability,
  outbound: { deliveryMode: "direct", sendText, sendPayload },
  gateway: { startAccount },
};
