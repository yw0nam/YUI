// The channel's approval capability: exec and plugin approvals delivered to a YUI chat as Asks.
import { createChannelApprovalNativeRuntimeAdapterAsync } from "openclaw/plugin-sdk/approval-handler-runtime";
import type { ExecApprovalRequest, PluginApprovalRequest } from "openclaw/plugin-sdk/approval-runtime";
import type { ChannelApprovalCapability } from "openclaw/plugin-sdk/channel-contract";
import { openApprovalAsk, isApprovalKind } from "../asks/approval-ask.js";
import { buildApprovalAsk, type ApprovalAsk } from "../asks/approval-frame.js";
import { Asks } from "../asks/asks.js";
import { runningAccount } from "../gateway/running.js";
import { DEFAULT_ACCOUNT_ID, refusal, resolveAccount } from "./account.js";
import { chatOf, toTarget } from "./target.js";

type Request = ExecApprovalRequest | PluginApprovalRequest;
type PreparedTarget = { chatId: string };
type DeliveredEntry = { chatId: string; approvalId: string };
/** What the account registers for its approval callbacks. */
type ApprovalContext = { asks: Asks; log?: { warn?: (message: string) => void } };

const contextOf = (value: unknown): ApprovalContext | undefined =>
  typeof value === "object" && value !== null && (value as { asks?: unknown }).asks instanceof Asks
    ? (value as ApprovalContext)
    : undefined;

const aimed = (request: Request, accountId?: string | null): string | null => {
  const facts = request.request;
  if (facts.turnSourceChannel !== "yui") return null;
  const to = typeof facts.turnSourceTo === "string" ? facts.turnSourceTo.trim() : "";
  const chatId = to ? chatOf(to) : "";
  if (!chatId) return null;
  if (accountId && (facts.turnSourceAccountId ?? DEFAULT_ACCOUNT_ID) !== accountId) return null;
  return chatId;
};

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
      if (!isApprovalKind(approvalKind)) return false;
      const chatId = aimed(request as Request, accountId);
      if (!chatId) return false;
      const account = contextOf(context);
      if (!account?.asks.accepts(chatId)) {
        account?.log?.warn?.(`yui: approval ${request.id} is aimed at chat ${chatId}, which does not accept ask`);
        return false;
      }
      return true;
    },
  },
  presentation: {
    buildPendingPayload: ({ request, approvalKind, view }) => {
      if (!isApprovalKind(approvalKind)) throw new Error(`yui: approval ${request.id} has no native route`);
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
      const account = contextOf(context);
      if (!account || !isApprovalKind(approvalKind)) return null;
      const opened = await openApprovalAsk({
        asks: account.asks,
        cfg,
        accountId,
        chatId: preparedTarget.chatId,
        request: request as Request,
        kind: approvalKind,
        ask: pendingPayload,
      });
      if (!opened) {
        account.log?.warn?.(`yui: approval ${request.id} could not open an Ask chat=${preparedTarget.chatId}`);
        return null;
      }
      return { chatId: preparedTarget.chatId, approvalId: request.id };
    },
    deleteEntry: async ({ context, entry }) => {
      contextOf(context)?.asks.finish(entry.chatId, entry.approvalId, "closed");
    },
  },
  interactions: {
    cancelDelivered: ({ context, entry }) => {
      contextOf(context)?.asks.finish(entry.chatId, entry.approvalId, "cancelled");
    },
  },
}) as ChannelApprovalCapability["nativeRuntimeAsync"];

export const approvalCapability: ChannelApprovalCapability = {
  delivery: {
    shouldSuppressForwardingFallbackAsync: async ({ approvalKind, target, request }) => {
      if (!isApprovalKind(approvalKind)) return false;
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
    if (!isApprovalKind(approvalKind)) return { authorized: false, reason: "YUI does not approve this kind here." };
    const refused = { authorized: false, reason: "❌ You are not authorized to approve this request on YUI." };
    if (approvalKind === "plugin") {
      const chatId = request ? aimed(request as Request, accountId) : null;
      return chatId !== null && chatId === senderId ? { authorized: true } : refused;
    }
    // Core withholds the request for exec; the open Ask in the sender's chat is its record.
    const asks = runningAccount(accountId ?? DEFAULT_ACCOUNT_ID)?.asks;
    return asks?.holdsApproval(senderId ?? "", "exec") ? { authorized: true } : refused;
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