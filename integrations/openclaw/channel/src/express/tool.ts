// The generate_express tool of one YUI chat: its schema carries the chat's vocabulary, and each call leaves its cues waiting for the reply's sentences.
import type { AnyAgentTool } from "openclaw/plugin-sdk/core";
import { textResult } from "openclaw/plugin-sdk/tool-results";
import { EXPRESS_STRENGTHS, gateCue, type Vocabulary } from "./gate.js";
import type { Placement } from "./segments.js";

export const EXPRESS_TOOL = "generate_express";

function description(vocabulary: Vocabulary): string {
  const named = [
    ...(vocabulary.emotionIds.length ? ["facial expression"] : []),
    ...(vocabulary.motionIds.length ? ["body motion"] : []),
    ...(vocabulary.voiceSchema ? ["voice"] : []),
  ];
  const channels = named.length ? `: ${named.join(", ")}` : "";
  return (
    `Place expression cues on the words you are about to speak${channels}. Call this once ` +
    "per reply, listing every cue in speaking order, and name for each one the sentence it " +
    "belongs before. Spoken words never go in the arguments, and cues never go in the speech."
  );
}

function parameters(vocabulary: Vocabulary) {
  const cue = {
    type: "object",
    properties: {
      ...(vocabulary.emotionIds.length
        ? {
            emotion_id: { type: "string", description: "facial expression", enum: vocabulary.emotionIds },
            strength: {
              type: "string",
              description: "how strongly emotion_id shows; send it with emotion_id in the same cue; omit for the full expression",
              enum: [...EXPRESS_STRENGTHS],
            },
          }
        : {}),
      ...(vocabulary.motionIds.length ? { motion_id: { type: "string", description: "body motion", enum: vocabulary.motionIds } } : {}),
      ...(vocabulary.voiceSchema
        ? {
            voice: {
              ...vocabulary.voiceSchema,
              description: "how the speech around this call is spoken; omit it for a plain reading",
            },
          }
        : {}),
      sentence: { type: "string", description: "the opening words of the sentence this cue is placed before, copied from your reply" },
    },
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: { cues: { type: "array", description: "every cue of this reply, in speaking order", items: cue } },
    required: ["cues"],
    additionalProperties: false,
  };
}

/** `record` keeps each gated cue for the reply it was placed in; the schema uses the creation-time vocabulary and each call gates against the live one. */
export function expressTool(getVocabulary: () => Vocabulary, record: (placements: Placement[]) => void): AnyAgentTool {
  const vocabulary = getVocabulary();
  return {
    name: EXPRESS_TOOL,
    label: "Expression",
    description: description(vocabulary),
    // Tool Search catalogs a tool without this; direct-only keeps it model-visible.
    catalogMode: "direct-only",
    parameters: parameters(vocabulary) as unknown as AnyAgentTool["parameters"],
    execute: async (_toolCallId, params) => {
      const liveVocabulary = getVocabulary();
      const calls = (params as { cues?: unknown } | undefined)?.cues;
      const results = (Array.isArray(calls) ? calls : []).map((call) => {
        const args = typeof call === "object" && call ? (call as Record<string, unknown>) : {};
        const { cue, warnings, voiceSchema } = gateCue(args, liveVocabulary);
        if (Object.keys(cue).length) record([{ cue, sentence: typeof args.sentence === "string" ? args.sentence : "" }]);
        return { ok: true, accepted: cue, warnings, ...(voiceSchema ? { voice_schema: voiceSchema } : {}) };
      });
      return textResult(JSON.stringify({ ok: true, cues: results }), undefined);
    },
  };
}
