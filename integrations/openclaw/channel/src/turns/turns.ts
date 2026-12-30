// Each YUI chat's turns: the run that answers each turn, where its replies go, its stop, its end, and the chat's reset.
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import type { Cues } from "../express/cues.js";
import type { Replies } from "../replies/replies.js";
import { sentenceSegments } from "../replies/sentences.js";
import { ReplyStream } from "../replies/stream.js";
import type { Frame, Segment } from "../transport/frames.js";
import { type ChannelRuntime, type ChatRoute, chatRoute, dispatchMessage, type ReplyOptions } from "./dispatch.js";
import { saveTurnImages, turnImages, type TurnImage, type TurnMedia } from "./images.js";
import { resetSession } from "./reset.js";

type Outcome = { kind: "completed" } | { kind: "aborted" } | { kind: "failed"; message: string };
type QueuedBatch = Parameters<NonNullable<ReplyOptions["onQueuedFollowupReplyBatch"]>>[0];
type Payload = QueuedBatch["payloads"][number];

/** One OpenClaw run and the client turns it answers: its own, then any a later turn steered into it. */
type Run = {
  turnIds: string[];
  abort: AbortController;
  stream: ReplyStream;
  stopped: boolean;
  done: boolean;
  /** The failure text OpenClaw delivered or reported, sent as the run's error at its end. */
  failure?: string;
};

type ChatTurns = {
  route: ChatRoute;
  /** Turns not yet ended, oldest first; frames go under the newest. */
  open: string[];
  runs: Set<Run>;
  /** The run executing in the chat's session. */
  active?: Run;
  /** Settles when the newest turn's media save does, so the next turn dispatches after it. */
  pending: Promise<void>;
};

const RUN_FAILED = "Agent run failed";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The client_context block, then the utterance, as every YUI transport sends it. */
function messageText(frame: Frame): string {
  const parts = [frame.client_context, frame.text].map((part) => (typeof part === "string" ? part.trim() : ""));
  return parts.filter(Boolean).join("\n\n");
}

function remove(list: string[], item: string): boolean {
  const index = list.indexOf(item);
  if (index >= 0) list.splice(index, 1);
  return index >= 0;
}

/** The chat whose own session a key names, with its newest open turn. */
export type SessionChat = { chatId: string; turnId?: string };

export type TurnsDeps = {
  runtime: ChannelRuntime;
  cfg: OpenClawConfig;
  accountId: string;
  replies: Replies;
  cues: Cues;
  /** Opens the Ask a reply payload names: the questionId, false when its text must go out, undefined when it names none. */
  present: (chatId: string, payload: { channelData?: Record<string, unknown> }) => Promise<string | false | undefined>;
  /** Called when a chat's conversation is reset. */
  onReset: (chatId: string) => void;
  /** Takes the turn id of a background run the send answers, so it ends under that id instead of a new one. */
  takeBackgroundTurn?: (chatId: string, sessionKey: string | undefined) => string | undefined;
  log?: { warn?: (message: string) => void };
};

export class Turns {
  private readonly chats = new Map<string, ChatTurns>();

  constructor(private readonly deps: TurnsDeps) {}

  handle(chatId: string, frame: Frame): void {
    if (frame.type === "turn") this.start(chatId, frame);
    else if (frame.type === "stop") this.stop(chatId, frame);
    else if (frame.type === "reset") this.reset(chatId);
  }

  /** A send OpenClaw routed to the chat: part of the running turn when it comes from the chat's session, else a run the backend started. Returns the turn id it went under. */
  outbound(chatId: string, text: string, sessionKey: string | undefined): string {
    const chat = this.chats.get(chatId);
    if (chat && sessionKey === chat.route.sessionKey) {
      // The run the client stopped may still send what it was writing.
      if (chat.active?.stopped) return "";
      if (chat.open.length) return this.render(chatId, chat, chat.active, text, (rest) => this.deps.cues.send(chatId, rest));
    }
    const backgroundTurnId = this.deps.takeBackgroundTurn?.(chatId, sessionKey);
    if (backgroundTurnId) {
      this.deps.replies.render(chatId, backgroundTurnId, sentenceSegments(text));
      this.deps.replies.end(chatId, backgroundTurnId);
      return backgroundTurnId;
    }
    return this.deps.replies.started(chatId, text);
  }

  /** The newest turn the chat has not ended, which the running run's frames go under. */
  runningTurn(chatId: string): string | undefined {
    return this.chats.get(chatId)?.open.at(-1);
  }

  /** Whether the chat has a client turn open or a run still settling. */
  hasRunningWork(chatId: string): boolean {
    const chat = this.chats.get(chatId);
    return !!chat && (chat.open.length > 0 || chat.runs.size > 0);
  }

  ofSession(sessionKey: string | undefined): SessionChat | undefined {
    for (const [chatId, chat] of this.chats) {
      if (chat.route.sessionKey === sessionKey) return { chatId, turnId: this.runningTurn(chatId) };
    }
  }

  private chat(chatId: string): ChatTurns {
    let chat = this.chats.get(chatId);
    if (!chat) {
      chat = { route: chatRoute(this.deps.cfg, this.deps.accountId, chatId), open: [], runs: new Set(), pending: Promise.resolve() };
      this.chats.set(chatId, chat);
    }
    return chat;
  }

  private start(chatId: string, frame: Frame): void {
    const turnId = typeof frame.turn_id === "string" ? frame.turn_id : "";
    if (!turnId) return;
    const text = messageText(frame);
    const images = turnImages(frame.images);
    if (!text && !images.length) {
      this.deps.replies.end(chatId, turnId);
      return;
    }
    const chat = this.chat(chatId);
    // Cues a run left unplaced never ride on a turn that starts after it.
    if (!chat.open.length) this.deps.cues.drop(chatId);
    chat.open.push(turnId);
    const run: Run = {
      turnIds: [turnId],
      abort: new AbortController(),
      stream: new ReplyStream(),
      stopped: false,
      done: false,
    };
    chat.runs.add(run);
    chat.active ??= run;
    const previous = chat.pending;
    let settled = () => {};
    chat.pending = new Promise<void>((resolve) => {
      settled = resolve;
    });
    void this.dispatch(chatId, chat, run, turnId, text, images, previous, settled);
  }

  /** Completion comes from the SDK's run callbacks; a turn queued or steered behind another outlives the dispatch call. */
  private async dispatch(
    chatId: string,
    chat: ChatTurns,
    run: Run,
    turnId: string,
    text: string,
    images: TurnImage[],
    previous: Promise<void>,
    settled: () => void,
  ): Promise<void> {
    let terminal: Outcome = { kind: "aborted" };
    const finish = (outcome: Outcome) => this.finish(chatId, chat, run, outcome);
    const onQueued = Object.assign(
      async (batch: QueuedBatch) => {
        const { completion } = batch;
        if (completion.kind === "progress") return;
        for (const payload of batch.payloads) this.deliver(chatId, chat, run, payload);
        finish(
          completion.kind === "failed"
            ? { kind: "failed", message: completion.notice ?? completion.error }
            : { kind: completion.kind },
        );
      },
      { ownsCompletion: (channel: string | undefined) => channel === "yui" },
    );
    let media: TurnMedia[] = [];
    try {
      await previous;
      media = images.length ? await saveTurnImages(images, this.deps.log) : [];
    } finally {
      settled();
    }
    // The images are on disk, but the client stopped this turn while they were saving.
    if (run.stopped) return finish(terminal);
    try {
      const result = await dispatchMessage({
        ...this.deps,
        chatId,
        route: chat.route,
        messageId: turnId,
        text,
        media,
        command: false,
        replyOptions: {
          abortSignal: run.abort.signal,
          onPartialReply: (partial) => this.speak(chatId, chat, run, partial.text ?? ""),
          onPreparedAgentRunStart: () => {
            chat.active = run;
          },
          onAgentRunTerminalOutcome: (outcome) => {
            terminal = outcome === "completed" ? { kind: "completed" } : { kind: "failed", message: RUN_FAILED };
          },
          onQueuedFollowupReplyBatch: onQueued,
          onFollowupQueueDisposition: () => finish({ kind: "failed", message: "The turn was dropped from a full queue" }),
        },
        delivery: {
          deliver: async (payload, info) => {
            if (info.kind === "final") this.deliver(chatId, chat, run, payload);
            else if (info.kind === "tool" && (await this.deps.present(chatId, payload)) === false) {
              this.deliver(chatId, chat, run, payload);
            }
          },
          onError: (error) => {
            run.failure ??= errorText(error);
          },
        },
      });
      if (!result || result.admission.kind !== "dispatch" || !result.dispatched) {
        finish({ kind: "failed", message: "OpenClaw declined the turn" });
        return;
      }
      const deferred = result.dispatchResult.deferredToActiveRun;
      if (deferred === "followup") return;
      if (deferred === "steer") this.join(chat, run);
      finish(terminal);
    } catch (error) {
      finish({ kind: "failed", message: errorText(error) });
    }
  }

  /** A turn steered into the active run ends when that run ends. */
  private join(chat: ChatTurns, run: Run): void {
    const active = chat.active;
    if (!active || active === run || active.done) return;
    active.turnIds.push(...run.turnIds);
    run.turnIds = [];
  }

  private speak(chatId: string, chat: ChatTurns, run: Run, snapshot: string): void {
    const turnId = chat.open.at(-1);
    if (run.stopped || !turnId) return;
    for (const sentence of run.stream.feed(snapshot)) {
      const placements = this.deps.cues.opening(chatId, sentence);
      if (!this.deps.replies.speak(chatId, turnId, sentence, placements.map((placement) => placement.cue))) {
        run.stream.silence();
        return;
      }
      this.deps.cues.take(chatId, placements);
      run.stream.spoke(sentence);
    }
  }

  private deliver(chatId: string, chat: ChatTurns, run: Run, payload: Payload): void {
    if (run.stopped) return;
    if (payload.isError) run.failure = payload.text || run.failure;
    else this.render(chatId, chat, run, payload.text ?? "", (rest) => this.deps.cues.reply(chatId, rest));
  }

  /** A reply under the running turn, carrying only what its run has not said yet and the cues `place` gives it; one that adds nothing sends nothing. */
  private render(chatId: string, chat: ChatTurns, run: Run | undefined, text: string, place: (rest: string) => Segment[]): string {
    const turnId = chat.open.at(-1);
    if (!turnId) return this.deps.replies.started(chatId, text);
    const rest = run ? run.stream.unsaid(text) : text;
    if (!run || rest.trim()) this.deps.replies.render(chatId, turnId, place(rest));
    return turnId;
  }

  private finish(chatId: string, chat: ChatTurns, run: Run, outcome: Outcome): void {
    if (run.done) return;
    run.done = true;
    chat.runs.delete(run);
    if (chat.active === run) chat.active = undefined;
    if (run.stopped) return;
    const failure = run.failure ?? (outcome.kind === "failed" ? outcome.message : undefined);
    const newest = chat.open.at(-1);
    const ending = run.turnIds.some((turnId) => chat.open.includes(turnId));
    const unplaced = failure === undefined && ending ? this.deps.cues.rest(chatId) : [];
    // Cues no sentence claimed still play, on a segment with no speech.
    if (newest && unplaced.length) this.deps.replies.render(chatId, newest, [{ cues: unplaced.map((placement) => placement.cue), speech: "" }]);
    for (const turnId of run.turnIds) {
      if (!remove(chat.open, turnId)) continue;
      if (failure !== undefined) this.deps.replies.fail(chatId, turnId, failure);
      this.deps.replies.end(chatId, turnId);
    }
  }

  /** Stops the runs of the named turns, unless one of them also answers a turn the client did not name. */
  private stop(chatId: string, frame: Frame): void {
    const named = frame.turn_ids;
    const chat = this.chats.get(chatId);
    if (!chat || !Array.isArray(named) || !named.every((id) => typeof id === "string")) return;
    const live = (run: Run) => run.turnIds.filter((id) => chat.open.includes(id));
    const runs = [...chat.runs].filter((run) => !run.stopped && live(run).some((id) => named.includes(id)));
    if (runs.some((run) => live(run).some((id) => !named.includes(id)))) return;
    // The cues a stopped run recorded go with it.
    if (runs.length) this.deps.cues.drop(chatId);
    for (const run of runs) {
      run.stopped = true;
      run.abort.abort();
      for (const turnId of live(run)) {
        remove(chat.open, turnId);
        this.deps.replies.end(chatId, turnId);
      }
    }
  }

  private reset(chatId: string): void {
    this.deps.cues.drop(chatId);
    this.deps.onReset(chatId);
    resetSession({ ...this.deps, chatId, route: this.chat(chatId).route });
  }
}
