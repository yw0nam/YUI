/** Push transport path of a turn: send the frame on the socket and hold the call open until that turn ends. */
import { fitTurnImages } from "../../io/chat/push/fit-turn-images";
import type { PushTurnFrame } from "../../io/chat/push/push-frames";
import type { Logger } from "../../logger";
import { sendIdOf } from "../core/classify";
import type { BusEnvelope } from "../core/event-bus";
import type { PushTurns } from "../turn/push-turn";
import type { Turn } from "../turn/turn";
import type { TurnFeed } from "../turn/turn-feed";
import type { TurnOutput } from "../turn/turn-output";
import type { buildContext } from "./context-builder";
import { PRE_SPEECH_TIMEOUT_MS } from "./idle-watchdog";
import type { TurnInput } from "./request-input";
import { refuseOversizedSkill } from "./skill-size";
import type { TurnErrorDetail, TurnOutcome } from "./turn-outcome";
import { recordSentTurn, type TurnRecordingDeps } from "./turn-recording";

/** The subset of `createBackendCaller`'s deps the push path reads. */
export interface PushCallDeps extends TurnRecordingDeps {
  /** Push transport sender — present in push mode; false means the socket was not ready. */
  pushTurn?: (frame: PushTurnFrame) => boolean;
  /** The byte room the backend's stated turn size leaves for the frame's images. */
  pushImageRoom?: (frame: PushTurnFrame) => number | undefined;
  /** The frame's wire size and the cap the socket holds it to. */
  pushTurnSize?: (frame: PushTurnFrame) => { bytes: number; cap: number } | undefined;
  /** The socket accepted this turn's frame. */
  onPushTurnSent?: (turnId: string, eventName: string) => void;
  /** Push turn store — the call waits on it for the turn_end that closes its turn. */
  pushTurns?: Pick<PushTurns, "awaitTurnEnd" | "abandon">;
  /** The shared tool feed — the turn's push owner ends when the wait gives up on it. */
  turnFeed?: TurnFeed;
  /** Speech lifecycle port — the voice pipeline implements it. */
  turnOutput?: TurnOutput;
  /** Registers a callback for the push socket leaving `ready`; returns the unsubscribe. */
  onPushSocketNotReady?: (cb: () => void) => () => void;
  /** Re-encodes turn images to fit the socket's stated byte room; defaults to the shared encoder. */
  fitTurnImages?: typeof fitTurnImages;
}

export interface PushCallArgs {
  turn: Turn;
  env: BusEnvelope;
  clientContext: Awaited<ReturnType<typeof buildContext>>["clientContext"];
  turnInput: TurnInput;
  startSessionToken: string | undefined;
  endThinking: () => void;
  externalSignal?: AbortSignal;
  /** Receives the backend's failure text when the turn ends on a failure it described. */
  onErrorDetail?: (detail: TurnErrorDetail) => void;
}

export interface PushCall {
  /** Sends the turn's frame and resolves when the turn ends, the user stops it, the budget expires, or the socket drops. */
  send(args: PushCallArgs): Promise<TurnOutcome>;
}

export function createPushCall(deps: PushCallDeps, log: Logger): PushCall {
  /**
   * How long a push turn runs: the frame is on the socket and the reply comes back as render
   * frames of its own, so the call stays open until that turn's `turn_end`. The wait also ends
   * when the user stops the reply, when the budget expires, when the socket leaves `ready`, or
   * when a newer turn supersedes this one. The budget restarts on every frame of the turn; a
   * render arriving after it expired still plays.
   *
   * Before the first render a budget expiry or a not-ready socket is a failure the dispatcher
   * speaks a line for; after it, the reply is already out, so the call settles `ok` on a log
   * line alone.
   */
  async function awaitPushReply(
    turn: Turn,
    eventName: string,
    endThinking: () => void,
    externalSignal?: AbortSignal,
    onErrorDetail?: (detail: TurnErrorDetail) => void,
  ): Promise<TurnOutcome> {
    const turnId = String(turn.id);
    let failure: { message: string } | undefined;
    // Set when the turn ended through its turn_end after an error frame, so no wait warning applies.
    let reported = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    let onAbort: (() => void) | undefined;
    let firstRender = false;
    try {
      let stallExpired: ((value: "stall") => void) | undefined;
      const stall = new Promise<"stall">((resolve) => {
        stallExpired = resolve;
      });
      // The frame wait restarts on every frame carrying the turn's id.
      const armStall = (): void => {
        clearTimeout(timer);
        timer = setTimeout(() => stallExpired?.("stall"), PRE_SPEECH_TIMEOUT_MS);
      };
      armStall();
      const ends: Array<Promise<TurnOutcome>> = [
        stall.then(() => {
          if (firstRender) {
            log.warn("network_stall", {
              stage: "push_turn_end",
              event_name: eventName,
              turn_id: turnId,
            });
            return "ok";
          }
          return "network_stall";
        }),
        new Promise<TurnOutcome>((resolve) => {
          unsubscribe = deps.onPushSocketNotReady?.(() => {
            if (firstRender) {
              log.warn("network_drop", {
                stage: "push_turn_end",
                event_name: eventName,
                turn_id: turnId,
              });
              resolve("ok");
              return;
            }
            resolve("network_drop");
          });
        }),
      ];
      const turnEnd = deps.pushTurns?.awaitTurnEnd(turnId, {
        onFrame: armStall,
        onFirstRender: () => {
          firstRender = true;
          endThinking();
        },
        onToolStatus: (state, toolId) => deps.turnOutput?.toolStatus(turn.id, state, toolId),
        onError: (message) => {
          failure = { message };
        },
      });
      ends.push(
        (turnEnd ?? new Promise<"cut">(() => {})).then((end): TurnOutcome => {
          if (end !== "ended") return "superseded_by_user";
          if (failure === undefined) return "ok";
          reported = true;
          if (failure.message.trim() !== "") onErrorDetail?.(failure);
          return "network_drop";
        }),
      );
      if (externalSignal) {
        ends.push(
          new Promise<TurnOutcome>((resolve) => {
            onAbort = () => resolve("superseded_by_user");
            externalSignal.addEventListener("abort", onAbort, { once: true });
          }),
        );
      }
      const outcome = await Promise.race(ends);
      if (!reported && (outcome === "network_stall" || outcome === "network_drop")) {
        log.warn(outcome, { stage: "push_wait", event_name: eventName, turn_id: turnId });
      }
      return outcome;
    } finally {
      clearTimeout(timer);
      unsubscribe?.();
      if (onAbort) externalSignal?.removeEventListener("abort", onAbort);
      // The wait is over however it ended, so nothing of this turn may keep a slot of the feed.
      deps.turnFeed?.ended(`push:turn:${turnId}`);
      deps.pushTurns?.abandon(turnId);
    }
  }

  async function send({
    turn,
    env,
    clientContext,
    turnInput,
    startSessionToken,
    endThinking,
    externalSignal,
    onErrorDetail,
  }: PushCallArgs): Promise<TurnOutcome> {
    if (externalSignal?.aborted) return "superseded_by_user";
    const images = turnInput.images;
    const frame: PushTurnFrame = {
      turn_id: String(turn.id),
      client_context: turnInput.framedClientContext,
      text: turnInput.userText ?? "",
    };
    const size = clientContext.skill ? deps.pushTurnSize?.(frame) : undefined;
    const refused = size && refuseOversizedSkill(size, log, onErrorDetail);
    if (refused) return refused;
    const room = deps.pushImageRoom?.(frame);
    if (images.length > 0) {
      // Over the stated room the images are re-encoded smaller; with none stated the socket leaves them out.
      const resize = deps.fitTurnImages ?? fitTurnImages;
      frame.images = room === undefined ? images : await resize(images, room);
    }
    if (externalSignal?.aborted) return "superseded_by_user";
    const accepted = deps.pushTurn?.(frame);
    if (!accepted) {
      log.warn("network_drop", { stage: "push", event_name: env.event_name });
      return "network_drop";
    }
    deps.onPushTurnSent?.(String(turn.id), env.event_name);
    // The reply speaks from its own render frame, so this call never speaks.
    log.info("push_turn", { event_name: env.event_name, turn_id: String(turn.id) });
    // The reply arrives on its own later and is appended there; this half is the user's.
    recordSentTurn(deps, log, {
      eventName: env.event_name,
      userText: turnInput.userText,
      turnId: String(turn.id),
      clientContext,
      startSessionToken,
      spokeText: false,
      userHalfOnly: true,
      sendId: sendIdOf(env),
    });
    if (externalSignal?.aborted) return "superseded_by_user";
    return await awaitPushReply(turn, env.event_name, endThinking, externalSignal, onErrorDetail);
  }

  return { send };
}
