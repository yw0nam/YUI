// Starts the OpenClaw channel plugin's socket against a hand-written fake of the OpenClaw runtime and drives it with a real WebSocket client.
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import {
  CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY,
  createChannelApprovalHandlerFromCapability,
  type ChannelApprovalHandler,
} from "openclaw/plugin-sdk/approval-handler-runtime";
import type { ChannelRuntimeContextKey } from "openclaw/plugin-sdk/channel-runtime-context";
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import { WebSocket } from "openclaw/plugin-sdk/websocket-runtime";
import { expect } from "vitest";
import entry from "../index.js";
import { approvalGateway } from "./gateway.js";

export type Frame = Record<string, any> & { type: string };
export type DispatchParams = Record<string, any>;
type Dispatch = (params: DispatchParams) => unknown;

export const fixtures: {
  client: Record<string, Frame>;
  backend: Record<string, Frame>;
  optional: string[];
  voice_examples: { schema: Record<string, unknown>; accept: Record<string, unknown>[]; reject: unknown[] }[];
} = JSON.parse(readFileSync(new URL("../../../../../src/contract/websocket-frames.json", import.meta.url), "utf8"));

/** The channel's own release; a fixture hello is a same-release hello, so no case gains a warning. */
export const VERSION: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
fixtures.client.hello.version = VERSION;
fixtures.backend.ready.version = VERSION;

export const CHAT = "yui-3f9a2c1d";
/** The key every test YUI account serves with unless it passes its own. */
export const KEY = "test-key";
// The session OpenClaw gives a YUI chat under dmScope "per-account-channel-peer" (measured on 2026.11.12).
export const SESSION = `agent:main:yui:default:direct:${CHAT}`;
export const HELLO = { type: "hello", chat_id: CHAT, key: KEY, accepts: ["error"] };
export const READY = { type: "ready", chat_id: CHAT, max_turn_bytes: 4_194_304, version: VERSION };
/** The list a chat with no sub-agent gets after `ready`. */
export const NO_DELEGATIONS: Frame = { type: "delegations", items: [] };
/** The first id the OpenClaw channel plugin mints for a run it started on its own: `openclaw-<gateway start ms>-1`. */
export const MINTED: unknown = expect.stringMatching(/^openclaw-\d{13}-1$/);

export function turn(turnId: string, text = "Hello?", images?: string[]): Frame {
  return { type: "turn", turn_id: turnId, client_context: "", text, ...(images ? { images } : {}) };
}

export function render(turnId: unknown, speech: string[]): Frame {
  return { type: "render", turn_id: turnId, source: "openclaw", segments: speech.map((s) => ({ cues: [], speech: s })) };
}

export function speech(turnId: string, sentence: string): Frame {
  return { type: "speech", turn_id: turnId, segments: [{ cues: [], speech: sentence }] };
}

export function turnEnd(turnId: unknown): Frame {
  return { type: "turn_end", turn_id: turnId };
}

/** Every field the contract's canonical frame of that type carries, with the same JSON type; optional fields may be absent. */
export function expectContractShape(frame: Frame): void {
  expect(Object.keys(fixtures.backend)).toContain(frame.type);
  for (const [key, value] of Object.entries(fixtures.backend[frame.type])) {
    if (!fixtures.optional.includes(key)) expect(typeof frame[key], `${frame.type}.${key}`).toBe(typeof value);
  }
}

export function gate(): { promise: Promise<void>; open: () => void } {
  let open = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

export function aborted(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
}

/** Waits for a condition; a condition that never holds lets the test's own assertion fail. */
export async function until(condition: () => boolean, waitMs = 1500): Promise<void> {
  const deadline = Date.now() + waitMs;
  while (!condition() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
}

type Tool = { name: string; description?: string; parameters: unknown; catalogMode?: string; execute: (id: string, params: unknown, signal?: AbortSignal) => Promise<any> };
type ToolFactory = (ctx: Record<string, unknown>) => Tool | Tool[] | null | undefined;

/** The context OpenClaw gives a run in the YUI chat's own session. */
export const YUI_RUN = { messageChannel: "yui", nativeChannelId: CHAT, agentAccountId: "default" };

/** The client tools the entry's factories build for one run, as the host would ask for them. */
export function toolsFor(ctx: Record<string, unknown> = YUI_RUN): Tool[] {
  const factories: ToolFactory[] = [];
  entry.register({
    registrationMode: "full",
    runtime: {},
    registerChannel: () => {},
    registerTool: (factory: ToolFactory) => factories.push(factory),
    on: () => {},
  } as never);
  return factories.flatMap((factory) => factory(ctx) ?? []);
}

export function toolNamed(name: string): Tool | undefined {
  return toolsFor().find((tool) => tool.name === name);
}

export type Client = {
  send: (frame: Frame) => Promise<void>;
  /** Sends the next part of one message that never ends, as a long upload does. */
  sendPart: (part: string) => Promise<void>;
  /** The next `count` frames, or fewer when they do not arrive within the wait. */
  take: (count: number, waitMs?: number) => Promise<Frame[]>;
  closed: Promise<number>;
  close: () => void;
};

function connect(port: number, hello: Frame | null, options: { autoPong?: boolean } = {}): Client {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, options);
  const frames: Frame[] = [];
  let ended = false;
  ws.on("error", () => {});
  ws.on("message", (data: Buffer) => frames.push(JSON.parse(String(data))));
  const closed = new Promise<number>((resolve) =>
    ws.on("close", (code: number) => {
      ended = true;
      resolve(code);
    }),
  );
  const opened = new Promise<void>((resolve) => {
    ws.on("open", () => {
      if (hello) ws.send(JSON.stringify(hello));
      resolve();
    });
    void closed.then(() => resolve());
  });
  return {
    send: async (frame) => {
      await opened;
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
    },
    sendPart: async (part) => {
      await opened;
      if (ws.readyState === WebSocket.OPEN) ws.send(part, { fin: false });
    },
    take: async (count, waitMs = 1500) => {
      await until(() => frames.length >= count || ended, waitMs);
      const taken = frames.splice(0, count);
      for (const frame of taken) expectContractShape(frame);
      return taken;
    },
    closed,
    close: () => ws.close(),
  };
}

/** One handshake's outcome: the HTTP status a refused upgrade got, or the first frame's type. */
export type Handshake = { status: number } | { type: string };

function handshake(
  port: number,
  headers: Record<string, string | string[]> | undefined,
  hello: Frame,
): Promise<Handshake> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, headers ? { headers } : undefined);
    ws.on("error", () => {});
    ws.on("unexpected-response", (request: { destroy: () => void }, response: { statusCode?: number }) => {
      request.destroy();
      resolve({ status: response.statusCode ?? 0 });
    });
    ws.on("open", () => ws.send(JSON.stringify(hello)));
    ws.on("message", (data: Buffer) => {
      resolve({ type: JSON.parse(String(data)).type });
      ws.close();
    });
  });
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  return typeof address === "object" && address ? address.port : 0;
}

export type Yui = Awaited<ReturnType<typeof startYui>>;

export async function startYui(options: { key?: string; dispatch?: Dispatch; accountId?: string } = {}) {
  const accountId = options.accountId ?? "default";
  const port = await freePort();
  // The loopback gateway the plugin's question client reads from the handed config.
  const cfg: OpenClawConfig = {
    channels: { yui: { port, key: options.key ?? KEY } },
    gateway: { port: 18799, auth: { mode: "token", token: "test-token" } },
  };
  const plugin = entry.channelPlugin as any;
  const dispatched: DispatchParams[] = [];
  const warns: string[] = [];
  // The runtime context the account registers, which the approval handler is built from, as core builds it.
  let context: unknown;
  let handler: ChannelApprovalHandler | null = null;
  const contextKey = (): ChannelRuntimeContextKey => ({
    channelId: "yui",
    accountId,
    capability: CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY,
  });
  const runtimeContexts = {
    register: (params: ChannelRuntimeContextKey & { context: unknown }) => {
      if (
        params.channelId !== "yui" ||
        params.accountId !== accountId ||
        params.capability !== CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY
      ) {
        return { dispose: () => {} };
      }
      context = params.context;
      return {
        dispose: () => {
          if (context !== params.context) return;
          context = undefined;
          handler = null;
        },
      };
    },
    get: (params: ChannelRuntimeContextKey) =>
      params.channelId === "yui" && params.accountId === accountId && params.capability === contextKey().capability
        ? context
        : undefined,
    watch: () => () => {},
  };
  const channelRuntime = {
    runtimeContexts,
    inbound: {
      ingress: { resolveStable: async () => ({ ingress: { admission: "dispatch" } }) },
      buildContext: (facts: DispatchParams) => facts,
      dispatch: async (params: DispatchParams) => {
        dispatched.push(params);
        const result = await options.dispatch?.(params);
        return result ?? { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: {} };
      },
    },
  };
  const stop = new AbortController();
  const up = gate();
  const running = plugin.gateway.startAccount({
    cfg,
    accountId,
    account: plugin.config.resolveAccount(cfg, accountId),
    runtime: {},
    abortSignal: stop.signal,
    getStatus: () => ({ accountId }),
    setStatus: (status: { running?: boolean }) => {
      if (status.running) up.open();
    },
    channelRuntime,
    log: { warn: (message: string) => warns.push(message) },
  });
  await Promise.race([up.promise, running]);
  const registered = runtimeContexts.get(contextKey());
  handler =
    registered === undefined
      ? null
      : await createChannelApprovalHandlerFromCapability({
          capability: plugin.approvalCapability,
          label: "yui/test",
          clientDisplayName: "YUI Test",
          channel: "yui",
          channelLabel: "YUI",
          cfg,
          accountId,
          context: registered,
        });
  const handlerOrThrow = (): ChannelApprovalHandler => {
    if (!handler) throw new Error("yui: no approval handler registered");
    return handler;
  };
  approvalGateway.authorize = (params) =>
    plugin.approvalCapability.authorizeActorActionAsync(params as never) as Promise<{ authorized: boolean }>;
  return {
    cfg,
    dispatched,
    warns,
    /** The approval handler core builds from the capability and the account's registered context. */
    approvals: {
      request: async (request: Record<string, any>) => {
        approvalGateway.pending.set(String(request.id), request);
        return handlerOrThrow().handleRequested(request as never);
      },
      resolve: async (resolved: Record<string, any>) => handlerOrThrow().handleResolved(resolved as never),
      expire: async (approvalId: string) => handlerOrThrow().handleExpired(approvalId),
      capability: plugin.approvalCapability,
    },
    connect: (hello: Frame | null = HELLO) => connect(port, hello),
    handshake: (headers?: Record<string, string | string[]>, hello: Frame = HELLO) =>
      handshake(port, headers, hello),
    /** A connected client whose `ready` and delegation list have been read. */
    ready: async (hello: Frame = HELLO, options?: { autoPong?: boolean }) => {
      const client = connect(port, hello, options);
      await client.take(2);
      return client;
    },
    sendText: (text: string, sessionKey?: string) =>
      plugin.outbound.sendText({ cfg, to: `yui:${CHAT}`, text, accountId, sessionKey }),
    sendPayload: (payload: Record<string, unknown>, sessionKey?: string) => {
      const adapter = (plugin.outbound as { sendPayload?: unknown }).sendPayload;
      expect(adapter, "the plugin declares outbound.sendPayload").toBeTypeOf("function");
      return (
        adapter as (ctx: unknown) => Promise<{ channel: string; messageId: string }>
      )({
        cfg,
        to: `yui:${CHAT}`,
        text: typeof payload.text === "string" ? payload.text : "",
        payload,
        accountId,
        sessionKey,
      });
    },
    close: async () => {
      stop.abort();
      await running;
    },
  };
}
