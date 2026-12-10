// The channel's approval capability: exec and plugin approvals delivered to a YUI chat as Asks.
import { resolveApprovalOverGateway } from "openclaw/plugin-sdk/approval-gateway-runtime";
import { createChannelApprovalNativeRuntimeAdapterAsync } from "openclaw/plugin-sdk/approval-handler-runtime";
import type { ExecApprovalRequest, PluginApprovalRequest } from "openclaw/plugin-sdk/approval-runtime";
import type { ChannelApprovalCapability } from "openclaw/plugin-sdk/channel-contract";
import { approvalDecision, buildApprovalAsk, type ApprovalAsk } from "../asks/approval-frame.js";
import type { Asks } from "../asks/asks.js";
import { runningAccount } from "../gateway/running.js";
import { DEFAULT_ACCOUNT_ID, refusal, resolveAccount } from "./account.js";
import { chatOf, toTarget } from "./target.js";

type Request = ExecApprovalRequest | PluginApprovalRequest;
type PreparedTarget = { chatId: string };
type DeliveredEntry = { chatId: string; approvalId: string };
/** What the account registers for its approval callbacks. */
type ApprovalContext = { asks: Asks; log?: { warn?: (message: string) => void } };

const aimed = (request: Request, accountId?: string | null): string | null => {
  const facts = request.request;
  if (facts.turnSourceChannel !== "yui") return null;
  const to = typeof facts.turnSourceTo === "string" ? facts.turnSourceTo.trim() : "";
  const chatId = to ? chatOf(to) : "";
  if (!chatId) return null;
  if (accountId && (facts.turnSourceAccountId ?? DEFAULT_ACCOUNT_ID) !== accountId) return null;
  return chatId;
};

const asksOf = (context: unknown): Asks | undefined => (context as ApprovalContext | undefined)?.asks;
const logOf = (context: unknown): ApprovalContext["log"] => (context as ApprovalContext | undefined)?.log;

const configured = (cfg: Parameters<typeof resolveAccount>[0], accountId?: string | null): boolean => {
  const account = resolveAccount(cfg, accountId);
  return account.configured && !refusal(account);
};

// The adapter's typed payload narrows at the capability's erased boundary.
const nativeRuntimeAsync = createChannelApprovalNativeRuntimeAdapterAsync<ApprovalAsk, PreparedTarget, DeliveredEntry>({
  eventKinds: ["exec", "plugin"],
  availability: {
    isConfigured: ({ cfg, accountId }) => configured(cfg, accountId),
    shouldHandle: ({ accountId, approvalKind, request, context }) => {
      if (approvalKind !== "exec" && approvalKind !== "plugin") return false;
      const chatId = aimed(request as Request, accountId);
      return Boolean(chatId && asksOf(context)?.accepts(chatId));
    },
  },
  presentation: {
    buildPendingPayload: ({ request, approvalKind, view }) => {
      if (approvalKind !== "exec" && approvalKind !== "plugin") throw new Error(`yui: approval ${request.id} has no native route`);
      const ask = buildApprovalAsk(request as Request, approvalKind, view);
      if (!ask) throw new Error(`yui: approval ${request.id} offers no decision`);
      return ask;
    },
    buildResolvedResult: () => ({ kind: "delete" }),
    buildExpiredResult: () => ({ kind: "delete" }),
  },
  transport: {
    prepareTarget: ({ plannedTarget, request }) => {
      const chatId = chatOf(plannedTarget.target.to);
      return chatId ? { dedupeKey: `yui:${chatId}:${request.id}`, target: { chatId } } : null;
    },
    deliverPending: async ({ cfg, accountId, context, preparedTarget, request, approvalKind, pendingPayload }) => {
      const asks = asksOf(context);
      if (!asks || (approvalKind !== "exec" && approvalKind !== "plugin")) return null;
      const { frame, decisions } = pendingPayload;
      const approvalId = request.id;
      const opened = await asks.open(preparedTarget.chatId, approvalId, async () => ({
        frame,
        deadline: request.expiresAtMs,
        resolve: async (answers) => {
          const decision = approvalDecision(decisions, answers);
          if (!decision) return "keep";
          const result = await resolveApprovalOverGateway({
            cfg,
            approvalId,
            approvalKind,
            decision,
            channel: "yui",
            accountId: accountId ?? DEFAULT_ACCOUNT_ID,
            senderId: preparedTarget.chatId,
          });
          return result.applied ? "close" : "end";
        },
      }));
      if (!opened) {
        logOf(context)?.warn?.(`yui: approval ${approvalId} was suppressed for the text fallback but could not open an Ask chat=${preparedTarget.chatId}`);
        return null;
      }
      return { chatId: preparedTarget.chatId, approvalId };
    },
    deleteEntry: async ({ context, entry }) => {
      asksOf(context)?.finish(entry.chatId, entry.approvalId, "closed");
    },
  },
  interactions: {
    cancelDelivered: ({ context, entry }) => {
      asksOf(context)?.finish(entry.chatId, entry.approvalId, "cancelled");
    },
  },
}) as ChannelApprovalCapability["nativeRuntimeAsync"];

export const approvalCapability: ChannelApprovalCapability = {
  delivery: {
    shouldSuppressForwardingFallbackAsync: async ({ cfg, approvalKind, target, request }) => {
      if (approvalKind !== "exec" && approvalKind !== "plugin") return false;
      if ((target.channel ?? "").toLowerCase() !== "yui") return false;
      const chatId = chatOf(target.to);
      const accountId = target.accountId?.trim() || DEFAULT_ACCOUNT_ID;
      if (!chatId || aimed(request as Request, accountId) !== chatId) return false;
      const asks = runningAccount(accountId)?.asks;
      const ask = buildApprovalAsk(request as Request, approvalKind);
      return Boolean(asks && ask && asks.canSend(chatId, ask.frame));
    },
  },
  authorizeActorActionAsync: async ({ accountId, senderId, approvalKind, request }) => {
    if (approvalKind !== "exec" && approvalKind !== "plugin") return { authorized: false, reason: "YUI does not approve this kind here." };
    const chatId = request ? aimed(request as Request, accountId) : null;
    return chatId !== null && chatId === senderId
      ? { authorized: true }
      : { authorized: false, reason: "❌ You are not authorized to approve this request on YUI." };
  },
  nativeAsync: {
    describeDeliveryCapabilities: async ({ cfg, accountId, request }) => {
      const enabled = configured(cfg, accountId) && aimed(request as Request, accountId) !== null;
      return {
        enabled,
        preferredSurface: "origin",
        supportsOriginSurface: enabled,
        supportsApproverDmSurface: false,
      };
    },
    resolveOriginTarget: ({ accountId, request }) => {
      const chatId = aimed(request as Request, accountId);
      return chatId ? { to: toTarget(chatId) } : null;
    },
  },
  nativeRuntimeAsync,
};