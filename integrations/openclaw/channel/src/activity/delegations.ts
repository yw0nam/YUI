// Each chat's delegation list: the sub-agents its session started, sent as a full `delegations` frame after `ready` and whenever it changes.
import type { Frame } from "../transport/frames.js";

const MAX_ITEMS = 50;
const TITLE_MAX = 120;

type Item = { id: string; title: string; started_at: number; state: "running" | "done"; ended_at?: number; status?: string };

/** The frame's `status` for what OpenClaw reports a sub-agent ended with. */
const STATUS: Record<string, string> = { ok: "ok", error: "error", timeout: "error", killed: "error" };

/** The first line of the task or label, cut to the title limit by code points. */
function titleOf(text: string | undefined, agentId: string): string {
  const line = (text ?? "").trim().split("\n")[0] || agentId;
  return [...line].slice(0, TITLE_MAX).join("");
}

export class Delegations {
  private readonly lists = new Map<string, Item[]>();

  constructor(private readonly send: (chatId: string, frame: Frame) => void) {}

  open(chatId: string, key: string, text: string | undefined, agentId: string): void {
    const list = this.lists.get(chatId) ?? [];
    this.lists.set(chatId, list);
    if (list.some((item) => item.id === key)) return;
    list.push({ id: key, title: titleOf(text, agentId), started_at: Date.now(), state: "running" });
    // Past the cap the oldest finished delegation goes, and with none finished the oldest of all.
    while (list.length > MAX_ITEMS) {
      const finished = list.findIndex((item) => item.state === "done");
      list.splice(finished < 0 ? 0 : finished, 1);
    }
    this.announce(chatId);
  }

  /** Ends the running delegation `key`, whichever chat holds it; one already ended or unknown is left as it is. */
  close(key: string, outcome: string | undefined): void {
    for (const [chatId, list] of this.lists) {
      const item = list.find((held) => held.id === key && held.state === "running");
      if (!item) continue;
      Object.assign(item, { state: "done", ended_at: Date.now(), status: STATUS[outcome ?? ""] ?? "unknown" });
      this.announce(chatId);
      return;
    }
  }

  /** The chat's delegated work ends with its conversation; a chat that listed none hears nothing. */
  clear(chatId: string): void {
    if (this.lists.delete(chatId)) this.announce(chatId);
  }

  /** Sends the chat's list, empty or not. */
  announce(chatId: string): void {
    this.send(chatId, { type: "delegations", items: (this.lists.get(chatId) ?? []).map((item) => ({ ...item })) });
  }
}
