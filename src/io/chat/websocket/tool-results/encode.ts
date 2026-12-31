/** Text and image tool results within the WebSocket frame's byte cap. */
import { fitTurnImages } from "../fit-turn-images";
import { byteLength, WEBSOCKET_FRAME_MAX_BYTES } from "../websocket-client";
import type { ToolCallFrame, ToolResultFrame } from "../websocket-frames";

const TOO_LARGE = "error: result too large";

/** A text-only result keeps the 256 KiB frame cap. */
export function textToolResult(call: ToolCallFrame, result: string): ToolResultFrame {
  const reply: ToolResultFrame = {
    type: "tool_result",
    id: call.id,
    turn_id: call.turn_id,
    result,
  };
  return byteLength(JSON.stringify(reply)) > WEBSOCKET_FRAME_MAX_BYTES
    ? { ...reply, result: TOO_LARGE }
    : reply;
}

/** A result with images is fitted to the turn byte cap; nothing that fits becomes the error text. */
export async function imageToolResult(
  call: ToolCallFrame,
  result: { text: string; images: string[] },
  maxTurnBytes: number = WEBSOCKET_FRAME_MAX_BYTES,
): Promise<ToolResultFrame> {
  const reply: ToolResultFrame = {
    type: "tool_result",
    id: call.id,
    turn_id: call.turn_id,
    result: result.text,
    images: [],
  };
  reply.images = await fitTurnImages(
    result.images,
    maxTurnBytes - byteLength(JSON.stringify(reply)),
  );
  return byteLength(JSON.stringify(reply)) > maxTurnBytes
    ? { type: "tool_result", id: call.id, turn_id: call.turn_id, result: TOO_LARGE }
    : reply;
}
