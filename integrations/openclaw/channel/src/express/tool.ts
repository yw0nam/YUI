// The generate_express tool of one YUI chat: its schema carries the chat's vocabulary, and each call leaves its cues waiting for the reply's sentences.
import type { AnyAgentTool } from "openclaw/plugin-sdk/core";
import { textResult } from "openclaw/plugin-sdk/tool-results";
import { gateCue, type Vocabulary } from "./gate.js";
import type { Placement } from "./segments.js";

export const EXPRESS_TOOL = "generate_express";

function description(vocabulary: Vocabulary): string {
  const named = [
    ...(vocabulary.emotionIds.length ? ["facial expression"] : []),
    ...(vocabulary.motionIds.length ? ["body motion"] : []),
  ];
  return (
    `Place expression cues on the words you are about to speak: ${[...named, "voice tone"].join(", ")}. Call this once ` +
    "per reply, listing every cue in speaking order, and name for each one the sentence it " +
    "belongs before. Spoken words never go in the arguments, and cues never go in the speech."
  );
}

function emotionTextSchema(vocabulary: Vocabulary) {
  const tags = Object.keys(vocabulary.emotionTextMap);
  if (vocabulary.emotionTextMode !== "enum" || !tags.length) {
    return { type: "string", description: 'voice tone in a few plain words (e.g. "warm, teasing"), no emoji or symbols' };
  }
  const meanings = Object.entries(vocabulary.emotionTextMap)
    .map(([tag, meaning]) => `${tag} = ${meaning}`)
    .join("; ");
  // One or more table tags in a row; a repeat intensifies.
  const pattern = tags.map((tag) => tag.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("|");
  return { type: "string", description: `one or more voice tone tags in a row — ${meanings}`, pattern: `^(?:${pattern})+$` };
}

function parameters(vocabulary: Vocabulary) {
  const cue = {
    type: "object",
    properties: {
      ...(vocabulary.emotionIds.length ? { emotion_id: { type: "string", description: "facial expression", enum: vocabulary.emotionIds } } : {}),
      ...(vocabulary.motionIds.length ? { motion_id: { type: "string", description: "body motion", enum: vocabulary.motionIds } } : {}),
      emotion_text: emotionTextSchema(vocabulary),
      caption: {
        type: "string",
        description:
          "voice direction in natural language, applied to the sentence this cue sits on — independent of emotion_text, and omitted when the default voice fits",
      },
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

/** `record` keeps each gated cue for the reply it was placed in. */
export function expressTool(vocabulary: Vocabulary, record: (placements: Placement[]) => void): AnyAgentTool {
  return {
    name: EXPRESS_TOOL,
    label: "Expression",
    description: description(vocabulary),
    // Tool Search catalogs a tool without this; direct-only keeps it model-visible.
    catalogMode: "direct-only",
    parameters: parameters(vocabulary) as unknown as AnyAgentTool["parameters"],
    execute: async (_toolCallId, params) => {
      const calls = (params as { cues?: unknown } | undefined)?.cues;
      const results = (Array.isArray(calls) ? calls : []).map((call) => {
        const args = typeof call === "object" && call ? (call as Record<string, unknown>) : {};
        const { cue, warnings, emotionTextTable } = gateCue(args, vocabulary);
        if (Object.keys(cue).length) record([{ cue, sentence: typeof args.sentence === "string" ? args.sentence : "" }]);
        return { ok: true, applied: cue, warnings, ...(emotionTextTable ? { emotion_text_table: emotionTextTable } : {}) };
      });
      return textResult(JSON.stringify({ ok: true, cues: results }), undefined);
    },
  };
}
