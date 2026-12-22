/** show_artifact: opens or updates one read-only Markdown, code, or plain-text sheet beside the character. */

import { type ClientTool, TURN_STOPPED } from "../../../io/chat/tools/client-tools";
import { ARTIFACT_MAX_BYTES, type ArtifactKind, type ShowArtifactInput } from "./artifact-types";

const ALLOWED_KEYS = new Set(["title", "kind", "content", "language", "artifact_id"]);
const KINDS = new Set<ArtifactKind>(["markdown", "code", "text"]);
const LANGUAGE_RE = /^[a-zA-Z0-9_+#.-]{1,32}$/;
const TITLE_MAX_CHARS = 120;
const ID_MAX_CHARS = 80;
const encoder = new TextEncoder();

const DESCRIPTION =
  "Show a read-only Markdown, code, or plain-text artifact in a companion window beside the character. " +
  "Pass the same artifact_id to update an open sheet in place while preserving scroll position. " +
  "Content is capped at 16 KiB UTF-8.";

function validateArgs(args: Record<string, unknown>): ShowArtifactInput | string {
  for (const key of Object.keys(args)) {
    if (!ALLOWED_KEYS.has(key)) return `error: unknown field ${key}`;
  }
  if (typeof args.title !== "string") return "error: invalid field title";
  const title = args.title.trim();
  if (title === "" || title.length > TITLE_MAX_CHARS) return "error: invalid field title";

  if (typeof args.kind !== "string" || !KINDS.has(args.kind as ArtifactKind)) {
    return "error: invalid field kind";
  }
  const kind = args.kind as ArtifactKind;

  if (typeof args.content !== "string" || args.content.trim() === "") {
    return "error: invalid field content";
  }
  const bytes = encoder.encode(args.content).byteLength;
  if (bytes > ARTIFACT_MAX_BYTES) {
    return `error: artifact exceeds 16 KiB limit (${bytes} bytes)`;
  }

  let language: string | undefined;
  if (args.language !== undefined) {
    if (typeof args.language !== "string" || kind !== "code") {
      return "error: invalid field language";
    }
    const trimmed = args.language.trim();
    if (!LANGUAGE_RE.test(trimmed)) return "error: invalid field language";
    language = trimmed;
  }

  let artifact_id: string | undefined;
  if (args.artifact_id !== undefined) {
    if (typeof args.artifact_id !== "string") return "error: invalid field artifact_id";
    const trimmed = args.artifact_id.trim();
    if (trimmed === "" || trimmed.length > ID_MAX_CHARS) {
      return "error: invalid field artifact_id";
    }
    artifact_id = trimmed;
  }

  return {
    title,
    kind,
    content: args.content,
    ...(language !== undefined ? { language } : {}),
    ...(artifact_id !== undefined ? { artifact_id } : {}),
  };
}

export function createShowArtifactTool(deps: {
  show(input: ShowArtifactInput): Promise<{ id: string; updated: boolean } | { error: string }>;
}): ClientTool {
  return {
    name: "show_artifact",
    definition: {
      type: "function",
      function: {
        name: "show_artifact",
        description: DESCRIPTION,
        parameters: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "Short heading for the artifact sheet (max 120 characters).",
            },
            kind: {
              type: "string",
              enum: ["markdown", "code", "text"],
              description: "How to render the content.",
            },
            content: {
              type: "string",
              description: "Artifact body (max 16 KiB UTF-8).",
            },
            language: {
              type: "string",
              description: "Code language hint when kind is code (for example sql, ts, python).",
            },
            artifact_id: {
              type: "string",
              description: "Optional id to update an open artifact sheet in place.",
            },
          },
          required: ["title", "kind", "content"],
          additionalProperties: false,
        },
      },
    },
    waitMs: 15_000,
    panel: "none",
    localStatus: true,
    execute: async (args, signal) => {
      if (signal?.aborted) return TURN_STOPPED;
      const checked = validateArgs(args);
      if (typeof checked === "string") return checked;
      const result = await deps.show(checked);
      if ("error" in result) return `error: ${result.error}`;
      return result.updated ? `ok: updated ${result.id}` : `ok: shown ${result.id}`;
    },
  };
}
