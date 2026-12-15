/** The cards one pet window holds open, the WebSocket client's Asks and the client's Settings and Plugin requests, oldest first: the user's pick on any of them goes to its owner. */

import type { AskAnswer, LocalAccessRequestFrame } from "../../../../contract";
import type {
  PluginRequestDecision,
  PluginRequestFrame,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import type {
  AskWindowAnswer,
  AskWindowFrame,
  SettingsRequestDecision,
  SettingsRequestFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";

/** Who raised a frame: it takes the user's pick and may give the frame a deadline from its arrival. */
export interface AskOwner<A extends AskWindowAnswer = AskWindowAnswer> {
  /** Takes the user's pick on its frame; true closes the frame, false keeps it open. A `put` of the same frame id from inside it replaces the frame, and the queue keeps that replacement open. */
  answer(answer: A): boolean;
  /** Milliseconds the frame stays from its arrival; without it the frame's own `expires_at` holds. */
  waitMs?: number;
  /** One of its frames closed unanswered: its deadline passed or the queue was disposed. */
  expired?(id: string): void;
}

export interface AskQueue {
  /** Appends a frame, or replaces this owner's frame of the same id in place; once disposed, closes it unanswered. */
  put(owner: AskOwner<AskAnswer>, frame: AskFrame): void;
  put(owner: AskOwner<SettingsRequestDecision>, frame: SettingsRequestFrame): void;
  put(owner: AskOwner<PluginRequestDecision>, frame: PluginRequestFrame): void;
  put(owner: AskOwner, frame: LocalAccessRequestFrame): void;
  /** Closes this owner's frame of `id`, or every frame it owns when `id` is omitted. */
  remove(owner: AskOwner, id?: string): void;
  /** Closes the Plugin request of `id` while it shows a failure; any other frame stays. */
  dismiss(id: string): void;
  dispose(): void;
}

const idOf = (frame: AskWindowFrame): string =>
  frame.type === "ask" ? frame.ask.ask_id : frame.request_id;

/** A Plugin or Local access request past its answer: its owner removes it, and it takes no answer. */
const phased = (frame: AskWindowFrame): boolean =>
  (frame.type === "plugin_request" || frame.type === "local_access_request") &&
  frame.phase !== undefined;

export function createAskQueue({
  surfaces,
  now = Date.now,
}: {
  /** Where the open frames show and the user's picks come from. */
  surfaces: {
    setAsks(frames: AskWindowFrame[]): void;
    onAskAnswer(cb: (answer: AskWindowAnswer) => boolean): void;
  };
  now?: () => number;
}): AskQueue {
  let open: { owner: AskOwner; frame: AskWindowFrame }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let expiring = false;

  function publish(): void {
    if (expiring) return;
    clearTimeout(timer);
    const time = now();
    const expired = open.filter(
      ({ frame }) =>
        frame.type !== "local_access_request" &&
        frame.expires_at !== undefined &&
        frame.expires_at <= time,
    );
    // Owners hear first, so a same-id put from `expired` replaces the frame in its place.
    expiring = true;
    for (const { owner, frame } of expired) owner.expired?.(idOf(frame));
    expiring = false;
    open = open.filter((entry) => !expired.includes(entry));
    surfaces.setAsks(open.map((entry) => entry.frame));
    const deadlines = open.flatMap(({ frame }) =>
      frame.type === "local_access_request" || frame.expires_at === undefined
        ? []
        : [frame.expires_at],
    );
    if (deadlines.length) timer = setTimeout(publish, Math.min(...deadlines) - time);
  }

  // An answer reaches the open frame of its own kind and id, before its deadline and outside a phase.
  surfaces.onAskAnswer((answer) => {
    const [kind, id] =
      "ask_id" in answer ? ["ask", answer.ask_id] : [answer.type, answer.request_id];
    const entry = open.find(({ frame }) => frame.type === kind && idOf(frame) === id);
    if (!entry || phased(entry.frame)) return false;
    if (entry.frame.expires_at !== undefined && entry.frame.expires_at <= now()) return false;
    const taken = entry.owner.answer(answer);
    if (taken) open = open.filter((other) => other !== entry);
    publish();
    return taken;
  });

  function put(owner: AskOwner, arrived: AskWindowFrame): void {
    if (disposed) {
      owner.expired?.(idOf(arrived));
      return;
    }
    const index = open.findIndex(
      (entry) => entry.owner === owner && idOf(entry.frame) === idOf(arrived),
    );
    // A client request's deadline counts from its first arrival; a phased frame has none.
    const frame =
      owner.waitMs === undefined || phased(arrived)
        ? arrived
        : { ...arrived, expires_at: open[index]?.frame.expires_at ?? now() + owner.waitMs };
    if (index < 0) open.push({ owner, frame });
    else open[index] = { owner, frame };
    publish();
  }

  return {
    put,
    remove(owner, id) {
      open = open.filter(
        (entry) => entry.owner !== owner || (id !== undefined && idOf(entry.frame) !== id),
      );
      publish();
    },
    dismiss(id) {
      open = open.filter(
        ({ frame }) =>
          frame.type !== "plugin_request" || frame.request_id !== id || frame.phase !== "failed",
      );
      publish();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      const left = open;
      open = [];
      surfaces.setAsks([]);
      for (const { owner, frame } of left) owner.expired?.(idOf(frame));
    },
  };
}
