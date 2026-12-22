/** show_artifact: opens or updates one read-only Markdown, code, plain-text or HTML sheet beside the character. */

import { type ClientTool, TURN_STOPPED } from "../../../io/chat/tools/client-tools";
import { sanitizeArtifactHtml } from "./artifact-html";
import {
  ARTIFACT_KINDS,
  ARTIFACT_MAX_BYTES,
  type ArtifactKind,
  type ShowArtifactInput,
} from "./artifact-types";
import type { ArtifactShowResult } from "./window/artifact-window";

const ALLOWED_KEYS = new Set(["title", "kind", "content", "language", "artifact_id", "open"]);
const KINDS = new Set<ArtifactKind>(ARTIFACT_KINDS);
const LANGUAGE_RE = /^[a-zA-Z0-9_+#.-]{1,32}$/;
const TITLE_MAX_CHARS = 120;
const ID_MAX_CHARS = 80;
/** Enough names to correct the next report without filling the result. */
const STRIPPED_NAMES_MAX = 8;
const GUIDE_HINT = 'see yui.guide.read("artifact-html")';
const encoder = new TextEncoder();

const DESCRIPTION =
  "Show a read-only Markdown, code, plain-text or HTML artifact in a companion window beside the character. " +
  "Use html for a visual report (timeline, chart, key figures), written with YUI's class kit; before the first one, " +
  'read the kit with yui_run: return await yui.guide.read("artifact-html"). ' +
  "Pass the same artifact_id to update an open sheet in place; the same kind keeps the scroll position. " +
  "Content is capped at 16 KiB UTF-8.";

type CheckedArgs = { idOnly: string } | { input: ShowArtifactInput };

function parseArtifactId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > ID_MAX_CHARS) return null;
  return trimmed;
}

function validateArgs(args: Record<string, unknown>): CheckedArgs | string {
  for (const key of Object.keys(args)) {
    if (!ALLOWED_KEYS.has(key)) return `error: unknown field ${key}`;
  }
  if (Object.keys(args).length === 1 && args.artifact_id !== undefined) {
    const id = parseArtifactId(args.artifact_id);
    if (id === null) return "error: invalid field artifact_id";
    return { idOnly: id };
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
    const parsed = parseArtifactId(args.artifact_id);
    if (parsed === null) return "error: invalid field artifact_id";
    artifact_id = parsed;
  }

  let open: boolean | undefined;
  if (args.open !== undefined) {
    if (typeof args.open !== "boolean") return "error: invalid field open";
    open = args.open;
  }

  return {
    input: {
      title,
      kind,
      content: args.content,
      ...(language !== undefined ? { language } : {}),
      ...(artifact_id !== undefined ? { artifact_id } : {}),
      ...(open !== undefined ? { open } : {}),
    },
  };
}

export function createShowArtifactTool(deps: {
  show(input: ShowArtifactInput): Promise<ArtifactShowResult>;
  openOffered(id: string): Promise<ArtifactShowResult>;
  offer(input: ShowArtifactInput, turnId: string | undefined): { id: string } | { error: string };
  refusal(turnId: string | undefined): string | null;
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
              description:
                "Short heading for the artifact sheet (max 120 characters). Required unless artifact_id alone opens an offered sheet.",
            },
            kind: {
              type: "string",
              enum: [...ARTIFACT_KINDS],
              description:
                "How to render the content. Required unless artifact_id alone opens an offered sheet.",
            },
            content: {
              type: "string",
              description:
                "Artifact body (max 16 KiB UTF-8). Required unless artifact_id alone opens an offered sheet.",
            },
            language: {
              type: "string",
              description: "Code language hint when kind is code (for example sql, ts, python).",
            },
            artifact_id: {
              type: "string",
              description:
                "Optional id to update an open sheet in place. The id of an offered sheet, alone, opens that sheet.",
            },
            open: {
              type: "boolean",
              description:
                "Default true. Pass false on a focus ended reply (once per break) to hold the sheet closed and offer it instead of opening it now; if the user accepts in words, call show_artifact with only the returned id as artifact_id.",
            },
          },
          required: [],
          additionalProperties: false,
        },
      },
    },
    waitMs: 15_000,
    panel: "none",
    localStatus: true,
    execute: async (args, signal, call) => {
      if (signal?.aborted) return TURN_STOPPED;
      const checked = validateArgs(args);
      if (typeof checked === "string") return checked;
      const refused = deps.refusal(call?.turnId);
      if (refused !== null) return refused;
      if ("idOnly" in checked) {
        const result = await deps.openOffered(checked.idOnly);
        if ("error" in result) return `error: ${result.error}`;
        return `ok: shown ${result.id}`;
      }
      const input = checked.input;
      const report = input.kind === "html" ? sanitizeArtifactHtml(input.content, []) : null;
      const names = report ? report.stripped.slice(0, STRIPPED_NAMES_MAX).join(", ") : "";
      if (report?.empty) {
        return `error: nothing to show${names && ` after stripping ${names}`}; ${GUIDE_HINT}`;
      }
      const note = names && ` (stripped: ${names}; ${GUIDE_HINT})`;
      if (input.open === false) {
        const offered = deps.offer(input, call?.turnId);
        if ("error" in offered) return `error: ${offered.error}`;
        return `ok: offered ${offered.id}${note}`;
      }
      const result = await deps.show(input);
      if ("error" in result) return `error: ${result.error}`;
      return `ok: ${result.updated ? "updated" : "shown"} ${result.id}${note}`;
    },
  };
}
