/** A Local access request: the user's decision on folder or command access, waiting in the window's Ask queue. */

import type {
  LocalAccessRequestDecision,
  LocalAccessRequestResult,
  RequestLocalAccess,
} from "../../../../contract/local-access";
import { NOTE_MAX } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskOwner, AskQueue } from "./ask-queue";

export type { LocalAccessRequestResult, RequestLocalAccess };

/** How long the card waits from its arrival. */
const WAIT_MS = 60_000;

/** The bridge checks only a decision's type and id, so one from the popped window may hold anything. */
const wellFormed = ({ allow, note }: LocalAccessRequestDecision): boolean =>
  typeof allow === "boolean" && (note === undefined || typeof note === "string");

export function createLocalAccessRequest(deps: {
  asks: Pick<AskQueue, "put" | "remove">;
  /** The character's name, as the card's title shows it. */
  name: () => string;
}): RequestLocalAccess {
  return (request, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve("no answer");
        return;
      }
      let done = false;
      const finish = (result: LocalAccessRequestResult): void => {
        if (done) return;
        done = true;
        signal?.removeEventListener("abort", withdraw);
        resolve(result);
      };
      const owner: AskOwner<LocalAccessRequestDecision> = {
        waitMs: WAIT_MS,
        answer: (decision) => {
          if (done || !wellFormed(decision)) return false;
          const note = [...(decision.note?.trim() ?? "")].slice(0, NOTE_MAX).join("");
          finish({
            allow: decision.allow,
            ...(note ? { note } : {}),
          });
          return true;
        },
        expired: () => finish("no answer"),
      };
      const withdraw = (): void => {
        deps.asks.remove(owner);
        finish("no answer");
      };
      signal?.addEventListener("abort", withdraw);
      deps.asks.put(owner, {
        type: "local_access_request",
        request_id: crypto.randomUUID(),
        name: deps.name(),
        kind: request.kind,
        folder_path: request.folder_path,
        ...(request.command !== undefined ? { command: request.command } : {}),
        ...(request.why !== undefined ? { why: request.why } : {}),
      });
    });
}
