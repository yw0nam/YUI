// Stub: the approval capability takes its real shape in the feature commit.
import { createChannelApprovalNativeRuntimeAdapterAsync } from "openclaw/plugin-sdk/approval-handler-runtime";
import type { ChannelApprovalCapability } from "openclaw/plugin-sdk/channel-contract";

export const approvalCapability: ChannelApprovalCapability = {
  delivery: { shouldSuppressForwardingFallbackAsync: async () => false },
  nativeAsync: {
    describeDeliveryCapabilities: async () => ({
      enabled: true,
      preferredSurface: "origin",
      supportsOriginSurface: true,
      supportsApproverDmSurface: false,
    }),
    resolveOriginTarget: () => ({ to: "yui:stub" }),
  },
  nativeRuntimeAsync: createChannelApprovalNativeRuntimeAdapterAsync<unknown, unknown, unknown>({
    eventKinds: ["exec", "plugin"],
    availability: { isConfigured: () => true, shouldHandle: () => true },
    presentation: {
      buildPendingPayload: () => ({}),
      buildResolvedResult: () => ({ kind: "delete" }),
      buildExpiredResult: () => ({ kind: "delete" }),
    },
    transport: {
      prepareTarget: () => ({ dedupeKey: "stub", target: {} }),
      deliverPending: () => null,
    },
  }),
};