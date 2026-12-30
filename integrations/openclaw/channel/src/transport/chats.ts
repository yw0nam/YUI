// Each YUI chat's client: its socket, what its latest hello declared, and the frames held while it is away.
import { readFileSync } from "node:fs";
import type { WebSocket } from "openclaw/plugin-sdk/websocket-runtime";
import { type Frame, fitFrame, MAX_FRAME_BYTES, MAX_TURN_BYTES, renderFrame } from "./frames.js";

// The channel's release, the `version` of the package.json two folders above `src/` and `dist/`.
const VERSION: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
// Held per chat while the client is away; past it the oldest goes.
const MAX_HELD = 40;
const CLOSE_REPLACED = 4409;
const OPEN = 1;

type Chat = {
  socket?: WebSocket;
  accepts: ReadonlySet<string>;
  vocabulary?: unknown;
  tools?: unknown;
  held: Frame[];
};

/** A value that is not a list of strings reads as absent. */
function accepted(value: unknown): ReadonlySet<string> {
  return new Set(Array.isArray(value) && value.every((name) => typeof name === "string") ? value : []);
}

export class Chats {
  private readonly chats = new Map<string, Chat>();

  constructor(
    private readonly log?: { warn?: (message: string) => void },
    /** The chat's socket closed or another socket took the chat. */
    private readonly onGone?: (chatId: string) => void,
    /** The chat is ready and its held frames went out. */
    private readonly onReady?: (chatId: string) => void,
  ) {}

  private chat(chatId: string): Chat {
    let chat = this.chats.get(chatId);
    if (!chat) {
      chat = { accepts: new Set(), held: [] };
      this.chats.set(chatId, chat);
    }
    return chat;
  }

  /** The hello's socket takes the chat: `ready`, the socket it replaced closed, then the held frames in order. */
  greet(chatId: string, socket: WebSocket, hello: Frame): void {
    const chat = this.chat(chatId);
    const replaced = chat.socket;
    chat.socket = socket;
    chat.accepts = accepted(hello.accepts);
    this.declare(chatId, { type: "vocabulary", vocabulary: hello.vocabulary });
    this.declare(chatId, { type: "tools", tools: hello.tools });
    if (typeof hello.version === "string" && hello.version !== VERSION) {
      this.log?.warn?.(`yui: client is on release ${hello.version}, this channel is ${VERSION}`);
    }
    this.trySend(chatId, { type: "ready", chat_id: chatId, max_turn_bytes: MAX_TURN_BYTES, version: VERSION });
    if (replaced && replaced !== socket) {
      replaced.close(CLOSE_REPLACED, "replaced");
      this.onGone?.(chatId);
    }
    for (const frame of chat.held.splice(0)) this.send(chatId, frame);
    this.onReady?.(chatId);
  }

  /** A `vocabulary` or `tools` frame replaces what the chat declared. */
  declare(chatId: string, frame: Frame): void {
    const chat = this.chat(chatId);
    if (frame.type === "vocabulary") chat.vocabulary = frame.vocabulary;
    if (frame.type === "tools") chat.tools = frame.tools;
  }

  leave(chatId: string, socket: WebSocket): void {
    const chat = this.chats.get(chatId);
    if (chat && chat.socket === socket) {
      chat.socket = undefined;
      this.onGone?.(chatId);
    }
  }

  /** What the chat's latest hello, `vocabulary` and `tools` frames declared. */
  declared(chatId: string): { vocabulary?: unknown; tools?: unknown } {
    const chat = this.chats.get(chatId);
    return { vocabulary: chat?.vocabulary, tools: chat?.tools };
  }

  /** Whether the chat's latest hello accepts the frame type. */
  accepts(chatId: string, name: string): boolean {
    return this.chats.get(chatId)?.accepts.has(name) ?? false;
  }

  /** The chats whose client socket is open. */
  connectedIds(): string[] {
    return [...this.chats].filter(([, chat]) => chat.socket?.readyState === OPEN).map(([chatId]) => chatId);
  }

  /** Sends the frame now, or holds it for the chat's next `ready` while the chat has no open socket. */
  send(chatId: string, frame: Frame): void {
    const chat = this.chat(chatId);
    if (chat.socket?.readyState === OPEN) {
      this.trySend(chatId, frame);
      return;
    }
    chat.held.push(frame);
    if (chat.held.length > MAX_HELD) chat.held.shift();
  }

  /** Sends the frame now; false when the chat has no open socket or the frame cannot fit the size cap. */
  trySend(chatId: string, frame: Frame): boolean {
    const chat = this.chats.get(chatId);
    const socket = chat?.socket;
    if (!chat || socket?.readyState !== OPEN) return false;
    const body = fitFrame(wire(chat, frame));
    if (body === null) {
      this.log?.warn?.(`yui: dropped a ${frame.type} frame that cannot fit ${MAX_FRAME_BYTES} bytes chat=${chatId}`);
      return false;
    }
    socket.send(body);
    return true;
  }
}

/** A client whose latest hello does not accept `error` gets the failure as a rendered line. */
function wire(chat: Chat, frame: Frame): Frame {
  if (frame.type !== "error" || chat.accepts.has("error")) return frame;
  return renderFrame(frame.turn_id, [{ cues: [], speech: String(frame.message) }]);
}
