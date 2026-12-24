// The YUI WebSocket: the hello handshake, then each chat's frames.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { type WebSocket, WebSocketServer } from "openclaw/plugin-sdk/websocket-runtime";
import type { Chats } from "./chats.js";
import { type Frame, inboundFrameCap, MAX_TURN_BYTES } from "./frames.js";

const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_NO_HELLO = 1008;
// The interval of the ws README's broken-connection check, and of the Hermes adapter.
const PING_INTERVAL_MS = 30_000;
// The Tauri webview origins and loopback http(s) on any port.
const ALLOWED_ORIGIN =
  /^(?:tauri:\/\/localhost|https?:\/\/tauri\.localhost|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?)$/i;

export type SocketOptions = {
  host: string;
  port: number;
  key: string;
  chats: Chats;
  /** Every frame after the handshake except `vocabulary` and `tools`, which the chat keeps. */
  onFrame: (chatId: string, frame: Frame) => void;
  log?: { warn?: (message: string) => void };
};

function parse(data: string): Frame | null {
  try {
    const frame = JSON.parse(data);
    return frame && typeof frame === "object" && typeof frame.type === "string" ? frame : null;
  } catch {
    return null;
  }
}

function sameKey(given: unknown, key: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(typeof given === "string" ? given : ""), digest(key));
}

// A browser page on another origin could otherwise open the loopback socket.
function allowedOrigin(req: IncomingMessage): boolean {
  if (req.headers["sec-websocket-origin"] !== undefined) return false;
  const origins = req.headersDistinct.origin;
  return origins === undefined || (origins.length === 1 && ALLOWED_ORIGIN.test(origins[0]));
}

export async function serveSockets(options: SocketOptions): Promise<{ close: () => Promise<void> }> {
  const { chats, key, log } = options;
  const server = new WebSocketServer({
    host: options.host,
    port: options.port,
    path: "/ws",
    maxPayload: MAX_TURN_BYTES,
    verifyClient: (
      { req }: { req: IncomingMessage },
      done: (accepted: boolean, code?: number, message?: string) => void,
    ) => {
      if (allowedOrigin(req)) return done(true);
      log?.warn?.(`yui: refused a socket from origin ${JSON.stringify(req.headers.origin ?? null)}`);
      done(false, 403, "Forbidden");
    },
  });
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  server.on("error", (error: Error) => log?.warn?.(`yui: socket server error: ${error.message}`));

  /** The chat a first frame opens, or "" after closing a socket that did not say a valid hello. */
  const greet = (socket: WebSocket, frame: Frame | null): string => {
    if (frame?.type !== "hello") {
      socket.close(CLOSE_NO_HELLO, "hello first");
      return "";
    }
    const chatId = typeof frame.chat_id === "string" ? frame.chat_id.trim() : "";
    if (!chatId || !sameKey(frame.key, key)) {
      log?.warn?.(`yui: refused a hello for chat ${JSON.stringify(chatId)}`);
      socket.close(CLOSE_UNAUTHORIZED, "unauthorized");
      return "";
    }
    chats.greet(chatId, socket, frame);
    return chatId;
  };

  // A half-open socket reads as open and swallows every frame, so one that stays silent after a ping is ended and its chat holds again.
  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const socket of server.clients) {
      if (alive.delete(socket)) socket.ping();
      else socket.terminate();
    }
  }, PING_INTERVAL_MS);

  server.on("connection", (socket: WebSocket, req: IncomingMessage) => {
    let chatId = "";
    alive.add(socket);
    // Any byte counts, a pong included: a pong cannot pass a large frame the client is still sending.
    req.socket.on("data", () => alive.add(socket));
    socket.on("error", (error: Error) => log?.warn?.(`yui: socket error: ${error.message}`));
    socket.on("close", () => {
      if (chatId) chats.leave(chatId, socket);
    });
    socket.on("message", (data: Buffer, isBinary: boolean) => {
      const frame = isBinary ? null : parse(String(data));
      if (frame && data.byteLength > inboundFrameCap(frame)) {
        log?.warn?.(`yui: dropped an oversize ${frame.type} frame (${data.byteLength} bytes)`);
        return;
      }
      if (!chatId) chatId = greet(socket, frame);
      else if (frame?.type === "vocabulary" || frame?.type === "tools") chats.declare(chatId, frame);
      else if (frame) options.onFrame(chatId, frame);
    });
  });

  return {
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const client of server.clients) client.terminate();
        server.close(() => resolve());
      }),
  };
}
