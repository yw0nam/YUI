/** WebSocket transport path of a turn: send the frame on the socket and hold the call open until that turn ends. */
import type { ClientContext, TurnImageDropReason } from "../../contract";
import { fitTurnImages } from "../../io/chat/websocket/fit-turn-images";
import type { WebSocketTurnFrame } from "../../io/chat/websocket/websocket-frames";
import type { Logger } from "../../logger";
import { sendIdOf } from "../core/classify";
import type { BusEnvelope } from "../core/event-bus";
import type { Turn } from "../turn/turn";
import type { TurnFeed } from "../turn/turn-feed";
import type { TurnOutput } from "../turn/turn-output";
import type { WebSocketTurns } from "../turn/websocket-turn";
import type { buildContext } from "./context-builder";
import { PRE_SPEECH_TIMEOUT_MS } from "./idle-watchdog";
import type { TurnInput } from "./request-input";
import { refuseOversizedSkill } from "./skill-size";
import type { TurnErrorDetail, TurnOutcome } from "./turn-outcome";
import { recordSentTurn, type TurnRecordingDeps } from "./turn-recording";

/** The subset of `createBackendCaller`'s deps the WebSocket path reads. */
export interface WebSocketCallDeps extends TurnRecordingDeps {
  /** WebSocket transport sender — present in WebSocket mode; false means the socket was not ready. */
  webSocketTurn?: (frame: WebSocketTurnFrame) => boolean;
  /** The byte room the backend's stated turn size leaves for the frame's images. */
  webSocketImageRoom?: (frame: WebSocketTurnFrame) => number | undefined;
  /** The frame's wire size and the cap the socket holds it to. */
  webSocketTurnSize?: (frame: WebSocketTurnFrame) => { bytes: number; cap: number } | undefined;
  /** The socket accepted this turn's frame. */
  onWebSocketTurnSent?: (turnId: string, eventName: string) => void;
  /** WebSocket turn store — the call waits on it for the turn_end that closes its turn. */
  webSocketTurns?: Pick<WebSocketTurns, "awaitTurnEnd" | "abandon">;
  /** The shared tool feed — the turn's WebSocket owner ends when the wait gives up on it. */
  turnFeed?: TurnFeed;
  /** Speech lifecycle port — the voice pipeline implements it. */
  turnOutput?: TurnOutput;
  /** Registers a callback for the WebSocket client leaving `ready`; returns the unsubscribe. */
  onWebSocketClientNotReady?: (cb: () => void) => () => void;
  /** Re-encodes turn images to fit the socket's stated byte room; defaults to the shared encoder. */
  fitTurnImages?: typeof fitTurnImages;
}

export interface WebSocketCallArgs {
  turn: Turn;
  env: BusEnvelope;
  clientContext: Awaited<ReturnType<typeof buildContext>>["clientContext"];
  turnInput: TurnInput;
  /** Whether the frame's images open with the automatic screenshot. */
  hasAutoScreenshot?: boolean;
  /** Renders the framed client_context block again after the screenshot metadata changes. */
  renderContext?: (clientContext: ClientContext) => string;
  startSessionToken: string | undefined;
  endThinking: () => void;
  externalSignal?: AbortSignal;
  /** Receives the backend's failure text when the turn ends on a failure it described. */
  onErrorDetail?: (detail: TurnErrorDetail) => void;
}

export interface WebSocketCall {
  /** Sends the turn's frame and resolves when the turn ends, the user stops it, the budget expires, or the socket drops. */
  send(args: WebSocketCallArgs): Promise<TurnOutcome>;
}

export function createWebSocketCall(deps: WebSocketCallDeps, log: Logger): WebSocketCall {
  /**
   * How long a WebSocket turn runs: the frame is on the socket and the reply comes back as render
   * frames of its own, so the call stays open until that turn's `turn_end`. The wait also ends
   * when the user stops the reply, when the budget expires, when the socket leaves `ready`, or
   * when a newer turn supersedes this one. The budget restarts on every frame of the turn; a
   * render arriving after it expired still plays.
   *
   * Before the first render a budget expiry or a not-ready socket is a failure the dispatcher
   * speaks a line for; after it, the reply is already out, so the call settles `ok` on a log
   * line alone.
   */
  async function awaitWebSocketReply(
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
              stage: "websocket_turn_end",
              event_name: eventName,
              turn_id: turnId,
            });
            return "ok";
          }
          return "network_stall";
        }),
        new Promise<TurnOutcome>((resolve) => {
          unsubscribe = deps.onWebSocketClientNotReady?.(() => {
            if (firstRender) {
              log.warn("network_drop", {
                stage: "websocket_turn_end",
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
      const turnEnd = deps.webSocketTurns?.awaitTurnEnd(turnId, {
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
        log.warn(outcome, { stage: "websocket_wait", event_name: eventName, turn_id: turnId });
      }
      return outcome;
    } finally {
      clearTimeout(timer);
      unsubscribe?.();
      if (onAbort) externalSignal?.removeEventListener("abort", onAbort);
      // The wait is over however it ended, so nothing of this turn may keep a slot of the feed.
      deps.turnFeed?.ended(`websocket:turn:${turnId}`);
      deps.webSocketTurns?.abandon(turnId);
    }
  }

  async function send({
    turn,
    env,
    clientContext,
    turnInput,
    hasAutoScreenshot = false,
    renderContext,
    startSessionToken,
    endThinking,
    externalSignal,
    onErrorDetail,
  }: WebSocketCallArgs): Promise<TurnOutcome> {
    if (externalSignal?.aborted) return "superseded_by_user";
    let effectiveClientContext = clientContext;
    let remainingImages = turnInput.images;
    const frame: WebSocketTurnFrame = {
      turn_id: String(turn.id),
      client_context: turnInput.framedClientContext,
      text: turnInput.userText ?? "",
    };
    const dropAutoScreenshot = (reason: TurnImageDropReason): void => {
      remainingImages = remainingImages.slice(1);
      log.warn("auto_screenshot_dropped", { reason, turn_id: String(turn.id) });
      if (!effectiveClientContext.screenshot) return;
      const { window: _window, ...rest } = effectiveClientContext.screenshot;
      effectiveClientContext = {
        ...effectiveClientContext,
        screenshot: { ...rest, not_attached: reason },
      };
      frame.client_context = renderContext?.(effectiveClientContext) ?? frame.client_context;
    };
    const size = clientContext.skill ? deps.webSocketTurnSize?.(frame) : undefined;
    const refused = size && refuseOversizedSkill(size, log, onErrorDetail);
    if (refused) return refused;
    const room = deps.webSocketImageRoom?.(frame);
    if (hasAutoScreenshot && room === undefined) {
      dropAutoScreenshot("image_transport_unsupported");
    }
    const resize = deps.fitTurnImages ?? fitTurnImages;
    if (remainingImages.length > 0 && room !== undefined) {
      // Over the stated room the images are re-encoded smaller; the automatic screenshot is dropped first.
      const fitted = await resize(remainingImages, room);
      const fittedBytes = fitted.reduce((sum, image) => sum + image.length, 0) + fitted.length * 3;
      if (hasAutoScreenshot && fittedBytes > room) {
        dropAutoScreenshot("image_too_large");
        const nextRoom = deps.webSocketImageRoom?.(frame);
        if (remainingImages.length > 0) {
          if (nextRoom !== undefined) frame.images = await resize(remainingImages, nextRoom);
          else delete frame.images;
        } else {
          delete frame.images;
        }
      } else {
        frame.images = fitted;
      }
    } else if (remainingImages.length > 0) {
      frame.images = remainingImages;
    }
    if (externalSignal?.aborted) return "superseded_by_user";
    const accepted = deps.webSocketTurn?.(frame);
    if (!accepted) {
      log.warn("network_drop", { stage: "websocket", event_name: env.event_name });
      return "network_drop";
    }
    deps.onWebSocketTurnSent?.(String(turn.id), env.event_name);
    // The reply speaks from its own render frame, so this call never speaks.
    log.info("websocket_turn", { event_name: env.event_name, turn_id: String(turn.id) });
    // The reply arrives on its own later and is appended there; this half is the user's.
    recordSentTurn(deps, log, {
      eventName: env.event_name,
      userText: turnInput.userText,
      turnId: String(turn.id),
      clientContext: effectiveClientContext,
      startSessionToken,
      spokeText: false,
      userHalfOnly: true,
      sendId: sendIdOf(env),
    });
    if (externalSignal?.aborted) return "superseded_by_user";
    return await awaitWebSocketReply(
      turn,
      env.event_name,
      endThinking,
      externalSignal,
      onErrorDetail,
    );
  }

  return { send };
}
