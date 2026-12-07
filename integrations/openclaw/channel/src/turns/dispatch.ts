// One message into a YUI chat's own OpenClaw session: route, ingress, context, dispatch.
import type { OpenClawConfig, PluginRuntime } from "openclaw/plugin-sdk/core";
import { resolveAgentRoute } from "openclaw/plugin-sdk/routing";
import { toTarget } from "../channel/target.js";
import type { TurnMedia } from "./images.js";

/** The full channel runtime the gateway hands a channel at startup. */
export type ChannelRuntime = PluginRuntime["channel"];
type DispatchParams = Parameters<ChannelRuntime["inbound"]["dispatch"]>[0];
export type ReplyOptions = NonNullable<DispatchParams["replyOptions"]>;
export type Delivery = DispatchParams["delivery"];
export type ChatRoute = ReturnType<typeof resolveAgentRoute>;

/** Each YUI chat has a session of its own, never the agent's main one. */
export function chatRoute(cfg: OpenClawConfig, accountId: string, chatId: string): ChatRoute {
  return resolveAgentRoute({
    cfg,
    channel: "yui",
    accountId,
    peer: { kind: "direct", id: chatId },
    dmScope: "per-account-channel-peer",
  });
}

export type Message = {
  runtime: ChannelRuntime;
  cfg: OpenClawConfig;
  accountId: string;
  chatId: string;
  route: ChatRoute;
  messageId: string;
  text: string;
  /** The turn's images, saved in the media store. */
  media?: TurnMedia[];
  /** A command the socket's key authorizes, such as the reset trigger; other text is never read as a command. */
  command: boolean;
  replyOptions: ReplyOptions;
  delivery: Delivery;
  log?: { warn?: (message: string) => void };
};

/** The dispatch result, or null when channel ingress refused the message. */
export async function dispatchMessage(message: Message) {
  const { runtime, cfg, accountId, chatId, route, messageId, text, media } = message;
  // The socket's key already authenticated the chat, so the chat is its own allowlist.
  const ingress = await runtime.inbound.ingress.resolveStable({
    channelId: "yui",
    accountId,
    cfg,
    identity: { key: "sender", entryIdPrefix: "yui-entry" },
    subject: { stableId: chatId },
    conversation: { kind: "direct", id: chatId },
    contextBinding: { agentId: route.agentId, sessionKey: route.sessionKey, messageId, inboundEventKind: "user_request" },
    dmPolicy: "allowlist",
    allowFrom: [chatId],
  });
  if (ingress.ingress.admission !== "dispatch") {
    message.log?.warn?.(`yui: channel ingress refused a message chat=${chatId} admission=${ingress.ingress.admission}`);
    return null;
  }
  const target = toTarget(chatId);
  const ctxPayload = runtime.inbound.buildContext({
    channel: "yui",
    accountId: route.accountId ?? accountId,
    messageId,
    messageIdFull: messageId,
    timestamp: Date.now(),
    from: target,
    sender: { id: chatId, name: "YUI" },
    conversation: { kind: "direct", id: chatId, label: "YUI" },
    route: {
      agentId: route.agentId,
      dmScope: route.dmScope,
      accountId: route.accountId,
      routeSessionKey: route.sessionKey,
      dispatchSessionKey: route.sessionKey,
    },
    reply: { to: target, originatingTo: target, nativeChannelId: chatId },
    message: { body: text, bodyForAgent: text, rawBody: text, commandBody: text },
    ...(media?.length ? { media } : {}),
    channelIngress: ingress,
    ...(message.command
      ? { access: { commands: { authorized: true } } }
      : { extra: { CommandInterpretationSuppressed: true } }),
  });
  return runtime.inbound.dispatch({
    cfg,
    channel: "yui",
    accountId,
    route: { agentId: route.agentId, dmScope: route.dmScope, sessionKey: route.sessionKey },
    ctxPayload,
    // Only `final` replies are rendered, so block replies stay off.
    replyOptions: { ...message.replyOptions, disableBlockStreaming: true },
    delivery: message.delivery,
  });
}
