// Client tool calls on a chat's socket: one `tool_call` at a time per chat, each waiting for its `tool_result` or settled at once when the chat can no longer answer.
import { randomUUID } from "node:crypto";
import type { Chats } from "../transport/chats.js";
import type { Frame } from "../transport/frames.js";

export type ToolResult = { text: string; images: string[] };

const DISCONNECTED = "error: client disconnected";
const TURN_STOPPED = "error: turn stopped";

// The client bounds its own run (15 s body_action and show_artifact, 2 s rate_relation, set_mood and address_character, 75 s yui_look_screen, 70 s yui_read_file, yui_search_files, yui_write_file and yui_edit_file, 130 s yui_exec, 121 s yui_run); the adapter waits past each.
const WAITS_MS: Record<string, number> = {
  body_action: 20_000,
  show_artifact: 20_000,
  yui_look_screen: 80_000,
  rate_relation: 7_000,
  set_mood: 7_000,
  address_character: 7_000,
  yui_read_file: 75_000,
  yui_search_files: 75_000,
  yui_write_file: 75_000,
  yui_edit_file: 75_000,
  yui_exec: 135_000,
  yui_run: 125_000,
};
const DEFAULT_WAIT_MS = 20_000;

type Pending = { turnId: string; settle: (result: ToolResult) => void };

const text = (message: string): ToolResult => ({ text: message, images: [] });

export class ToolCalls {
  private readonly pending = new Map<string, Map<string, Pending>>();
  /** Settles once the chat's newest call has settled; the next call goes out after it. */
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(private readonly chats: Chats) {}

  /** Sends one call once the chat's earlier calls have settled, and waits for its answer. */
  call(chatId: string, turnId: string, name: string, args: unknown, signal?: AbortSignal): Promise<ToolResult> {
    const id = `c-${randomUUID()}`;
    const calls = this.pending.get(chatId) ?? new Map<string, Pending>();
    this.pending.set(chatId, calls);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    let resolve: (result: ToolResult) => void = () => {};
    const answered = new Promise<ToolResult>((settle) => {
      resolve = settle;
    });
    const settle = (result: ToolResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      calls.delete(id);
      signal?.removeEventListener("abort", stopped);
      resolve(result);
    };
    const stopped = () => settle(text(TURN_STOPPED));
    calls.set(id, { turnId, settle });
    if (signal?.aborted) stopped();
    else signal?.addEventListener("abort", stopped, { once: true });

    const previous = this.tails.get(chatId) ?? Promise.resolve();
    const tail = previous.then(() => answered);
    this.tails.set(chatId, tail);
    void tail.then(() => {
      if (this.tails.get(chatId) === tail) this.tails.delete(chatId);
    });
    void previous.then(() => {
      if (done) return;
      const frame = { type: "tool_call", id, turn_id: turnId, name, arguments: args ?? {} };
      if (!this.chats.trySend(chatId, frame)) return settle(text(DISCONNECTED));
      const wait = WAITS_MS[name] ?? DEFAULT_WAIT_MS;
      timer = setTimeout(() => settle(text(`error: no reply from the client within ${wait / 1000} s`)), wait);
    });
    return answered;
  }

  /** A `tool_result` answers its call; a `stop` settles the calls of the turns it names, a `reset` every call. */
  handle(chatId: string, frame: Frame): void {
    const calls = this.pending.get(chatId);
    if (frame.type === "tool_result" && typeof frame.id === "string") {
      const images = Array.isArray(frame.images) ? frame.images.filter((url): url is string => typeof url === "string") : [];
      calls?.get(frame.id)?.settle({ text: String(frame.result ?? ""), images });
    } else if (frame.type === "stop" && Array.isArray(frame.turn_ids)) {
      for (const call of [...(calls?.values() ?? [])]) if (frame.turn_ids.includes(call.turnId)) call.settle(text(TURN_STOPPED));
    } else if (frame.type === "reset") {
      for (const call of [...(calls?.values() ?? [])]) call.settle(text(TURN_STOPPED));
    }
  }

  /** The chat's client is gone, so no call of it can be answered. */
  gone(chatId: string): void {
    for (const call of [...(this.pending.get(chatId)?.values() ?? [])]) call.settle(text(DISCONNECTED));
  }
}
