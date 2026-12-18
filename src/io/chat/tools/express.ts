/**
 * generate_express — the expression-cue tool.
 *
 * The cue plays as soon as the stream emits it, so execute only acknowledges the call.
 */

import { EXPRESS_STRENGTHS } from "../../../contract";
import type { ExpressVocabulary } from "../vocabulary/express-vocabulary";
import type { ClientTool, ClientToolDefinition } from "./client-tools";

/** The direction property's description: what it does, and that a plain reading omits it. */
const VOICE_DESCRIPTION = "how the speech around this call is spoken; omit it for a plain reading";

/**
 * The cue contract in the words the model reads before calling. Full statement of it:
 * docs/reference/client-context.md. Body motion drops out of the sentence when the curated
 * vocabulary carries no motion, and voice when the provider declares no schema, so the
 * description never promises a parameter the schema omits.
 */
function expressDescription(withMotion: boolean, withVoice: boolean): string {
  const channels = [
    "facial expression",
    ...(withMotion ? ["body motion"] : []),
    ...(withVoice ? ["voice"] : []),
  ];
  const listed =
    channels.length === 1
      ? channels[0]
      : `${channels.slice(0, -1).join(", ")} and ${channels[channels.length - 1]}`;
  return (
    `Place an expression cue on the speech around this call: ${listed}. Call it per sentence ` +
    "or expressive beat, at the point where the expression should change, and include only the " +
    "fields that change. Spoken words never go in the arguments."
  );
}

/**
 * A curated-empty motion list drops motion_id rather than declaring an unfillable empty enum.
 */
export function createGenerateExpressTool(vocab: ExpressVocabulary): ClientTool {
  const withMotion = vocab.motionIds.length > 0;
  const definition: ClientToolDefinition = {
    type: "function",
    function: {
      name: "generate_express",
      description: expressDescription(withMotion, vocab.voice !== null),
      parameters: {
        type: "object",
        properties: {
          emotion_id: {
            type: "string",
            description: "facial expression",
            enum: vocab.emotionIds,
          },
          strength: {
            type: "string",
            description:
              "how strongly emotion_id shows; send it with emotion_id in the same cue; omit for the full expression",
            enum: [...EXPRESS_STRENGTHS],
          },
          ...(withMotion
            ? {
                motion_id: {
                  type: "string",
                  description: "body motion",
                  enum: vocab.motionIds,
                },
              }
            : {}),
          ...(vocab.voice
            ? { voice: { ...vocab.voice.schema, description: VOICE_DESCRIPTION } }
            : {}),
        },
        additionalProperties: false,
      },
    },
  };
  return {
    name: "generate_express",
    definition,
    execute: async () => "ok",
    waitMs: 2000,
    oneWay: true,
    panel: "none",
  };
}
