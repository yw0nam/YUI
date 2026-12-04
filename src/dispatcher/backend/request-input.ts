/** Pure encoders for the Responses input of a turn: the tagged client_context block, the user item, and the items around it. */
import type { InputContext } from "../../contract";
import type { ChatRequest, ToolOutputItem } from "../../io/chat/stream/chat-client";
import { frameClientContext } from "../../io/chat/stream/client-context-frame";
import type { BusEnvelope } from "../core/event-bus";
import { backgroundMarker } from "./background-marker";
import type { buildContext } from "./context-builder";
import { imageDataUrlsOf } from "./context-builder";

/** What one turn sends: its framed client_context block, the user's text, the marker that stands in for it, and the images. */
export interface TurnInput {
  /** This turn's client_context block, framed once for every transport. */
  framedClientContext: string;
  /** What the user typed or spoke; undefined on a turn no user spoke. */
  userText: string | undefined;
  /** The background marker a request transport sends where the user's text is absent. */
  backgroundMarker: string;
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
    backgroundMarker: backgroundMarker(env.event_name, clientContext.trigger),
    images: imageDataUrlsOf(ctx),
  };
}

/**
 * TurnInput → OpenAI Responses input — one user item carrying the tagged post-history block when
 * the card has one, then the tagged client_context block, then the user's text or the background
 * marker, with the images first when present. The `input` array has no contractual system slot:
 * its last item becomes the turn's user message and earlier items land in plain history, so
 * context rides inside the turn. Context leads and the utterance trails it — recall on the
 * trailing query holds as the block grows.
 */
export function encodeInput(turnInput: TurnInput, postHistory = ""): ChatRequest["input"] {
  const text = [
    ...(postHistory
      ? ["<post_history_instructions>", postHistory, "</post_history_instructions>"]
      : []),
    turnInput.framedClientContext,
    "",
    turnInput.userText ?? turnInput.backgroundMarker,
  ].join("\n");
  const userContent = turnInput.images.length
    ? [
        ...turnInput.images.map((image_url) => ({ type: "input_image", image_url })),
        { type: "input_text", text },
      ]
    : text;

  return [{ role: "user", content: userContent }];
}

/**
 * The whole Responses input of one attempt: the stored response's pending tool outputs on a
 * continuing chain, or the session's greetings on a fresh one, then the user items.
 */
export function composeResponsesInput(input: {
  userItems: ChatRequest["input"];
  pendingOutputs: readonly ToolOutputItem[];
  greetingReplay: readonly string[];
  freshChain: boolean;
}): ChatRequest["input"] {
  const { userItems, pendingOutputs, greetingReplay, freshChain } = input;
  return [
    ...(freshChain
      ? greetingReplay.map((content) => ({ role: "assistant", content }))
      : pendingOutputs),
    ...(userItems as unknown[]),
  ];
}
