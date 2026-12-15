/** The outbound turn: its framed client_context block, the user's text, and the item a size check measures. */
import type { InputContext } from "../../contract";
import { frameClientContext } from "../../io/chat/stream/client-context-frame";
import type { BusEnvelope } from "../core/event-bus";
import { backgroundMarker } from "./background-marker";
import type { buildContext } from "./context-builder";
import { imageDataUrlsOf } from "./context-builder";

/** What one turn sends: its framed client_context block, the user's text, the text a request transport sends, and the images. */
export interface TurnInput {
  /** This turn's client_context block, framed once for every transport. */
  framedClientContext: string;
  /** What the user typed or spoke; undefined on a turn no user spoke. */
  userText: string | undefined;
  /** The user's text, or the background marker a request transport sends in its place. */
  requestText: string;
  /** The screenshot, then the user's attached images. */
  images: string[];
}

/** Assembles one turn's outbound input once, for every chat transport to read. */
export function buildTurnInput(
  ctx: InputContext,
  env: BusEnvelope,
  clientContext: Awaited<ReturnType<typeof buildContext>>["clientContext"],
  clientContextText: string,
): TurnInput {
  return {
    framedClientContext: frameClientContext(clientContextText),
    userText: ctx.user_text,
    requestText: ctx.user_text ?? backgroundMarker(env, clientContext.trigger),
    images: imageDataUrlsOf(ctx),
  };
}

/** The turn's user item, text only: what a Skill turn's size is measured on, images beside it. */
export function encodeInput(turnInput: TurnInput): { role: "user"; content: string }[] {
  return [
    {
      role: "user",
      content: [turnInput.framedClientContext, "", turnInput.requestText].join("\n"),
    },
  ];
}
