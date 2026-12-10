// An exec or plugin approval as one Ask: its frame, its answer, and the Gateway decision it resolves.
import { resolveApprovalOverGateway } from "openclaw/plugin-sdk/approval-gateway-runtime";
import type { ChannelApprovalKind } from "openclaw/plugin-sdk/approval-handler-runtime";
import type { ExecApprovalRequest, PluginApprovalRequest } from "openclaw/plugin-sdk/approval-runtime";
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import { DEFAULT_ACCOUNT_ID } from "../channel/account.js";
import type { AskEntry, Asks } from "./asks.js";
import { approvalDecision, type ApprovalAsk } from "./approval-frame.js";

export type ApprovalKind = "exec" | "plugin";

/** Whether a Gateway approval kind is one this channel presents as an Ask. */
export const isApprovalKind = (kind: ChannelApprovalKind): kind is ApprovalKind => kind === "exec" || kind === "plugin";

/** Opens the approval as one Ask; false leaves it to the text fallback. */
export function openApprovalAsk(params: {
  asks: Asks;
  cfg: OpenClawConfig;
  accountId?: string | null;
  chatId: string;
  request: ExecApprovalRequest | PluginApprovalRequest;
  kind: ApprovalKind;
  ask: ApprovalAsk;
}): Promise<boolean> {
  const { asks, cfg, accountId, chatId, request, kind, ask } = params;
  const { frame, decisions } = ask;
  return asks.open(chatId, request.id, async (): Promise<AskEntry> => ({
    frame,
    deadline: request.expiresAtMs,
    approval: { kind },
    resolve: async (answers) => {
      const decision = approvalDecision(decisions, answers);
      if (!decision) return "keep";
      const result = await resolveApprovalOverGateway({
        cfg,
        approvalId: request.id,
        approvalKind: kind,
        decision,
        channel: "yui",
        accountId: accountId ?? DEFAULT_ACCOUNT_ID,
        senderId: chatId,
      });
      return result.applied ? "close" : "end";
    },
  }));
}