// An OpenClaw exec or plugin approval as one Ask frame, and the decision its answer names.
import type { PendingApprovalView } from "openclaw/plugin-sdk/approval-handler-runtime";
import {
  resolveExecApprovalCommandDisplay,
  type ExecApprovalDecision,
  type ExecApprovalRequest,
  type PluginApprovalRequest,
} from "openclaw/plugin-sdk/approval-runtime";
import type { Frame } from "../transport/frames.js";

export type ApprovalAsk = { frame: Frame; decisions: ExecApprovalDecision[] };
type ApprovalRequest = ExecApprovalRequest | PluginApprovalRequest;

const ORDER: ExecApprovalDecision[] = ["allow-once", "allow-always", "deny"];
const CHOICE: Record<ExecApprovalDecision, { label: string; tone?: "primary" | "danger" }> = {
  "allow-once": { label: "Allow Once", tone: "primary" },
  "allow-always": { label: "Always Allow" },
  deny: { label: "Deny", tone: "danger" },
};

/** The approval as one Ask, or null when the view offers no decision to answer with. */
export function buildApprovalAsk(
  request: ApprovalRequest,
  kind: "exec" | "plugin",
  view?: PendingApprovalView,
): ApprovalAsk | null {
  const decisions = offeredDecisions(view);
  if (!decisions.length) return null;
  const prompt = kind === "exec" ? execPrompt(request as ExecApprovalRequest, view) : pluginPrompt(request as PluginApprovalRequest, view);
  return {
    frame: {
      type: "ask",
      ask: {
        ask_id: request.id,
        questions: [
          {
            id: "q1",
            prompt,
            choices: decisions.map((decision) => ({ id: decision, ...CHOICE[decision] })),
            text: false,
          },
        ],
      },
      expires_at: request.expiresAtMs,
    },
    decisions,
  };
}

/** The decision the Answer names, or null when it is none of the offered choices. */
export function approvalDecision(decisions: readonly ExecApprovalDecision[], answers: unknown): ExecApprovalDecision | null {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
  const q1 = (answers as Record<string, unknown>).q1;
  if (!q1 || typeof q1 !== "object" || Array.isArray(q1)) return null;
  const choice = (q1 as { choice?: unknown }).choice;
  return typeof choice === "string" && (decisions as readonly string[]).includes(choice) ? (choice as ExecApprovalDecision) : null;
}

/** The decisions the SDK view allows, in the order the Ask offers them; without a view, all of them. */
function offeredDecisions(view?: PendingApprovalView): ExecApprovalDecision[] {
  if (!view) return ORDER;
  const offered = new Set(view.actions.map((action) => action.decision));
  return ORDER.filter((decision) => offered.has(decision));
}

function execPrompt(request: ExecApprovalRequest, view?: PendingApprovalView): string {
  const shown = view?.approvalKind === "exec" ? view : undefined;
  const command = shown?.commandText ?? resolveExecApprovalCommandDisplay(request.request).commandText;
  const warning = (shown?.warningText ?? request.request.warningText)?.trim();
  const cwd = (shown?.cwd ?? request.request.cwd)?.trim();
  return [
    "**Exec approval required**",
    warning ? `**${markdown(warning)}**` : "",
    fenced(command),
    cwd ? `Working directory: ${inline(cwd)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function pluginPrompt(request: PluginApprovalRequest, view?: PendingApprovalView): string {
  const shown = view?.approvalKind === "plugin" ? view : undefined;
  const title = shown?.title ?? request.request.title;
  const description = shown?.description ?? request.request.description;
  const detail = request.request.detail?.trim();
  return [`**${markdown(title)}**`, description ? markdown(description) : "", detail ? markdown(detail) : ""]
    .filter(Boolean)
    .join("\n\n");
}

/** A request string that cannot change the prompt's Markdown structure. */
function markdown(text: string): string {
  return text
    .replace(/([\\`*_[\]<>~|])/g, "\\$1")
    .replace(/^(\s*)(#{1,6}|[-+]|\d+\.)(?=\s)/gm, "$1\\$2");
}

/** The text as a fenced code block, fenced with more backticks than it holds. */
function fenced(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  return `${fence}\n${text}\n${fence}`;
}

/** The text as an inline code span, delimited by more backticks than it holds. */
function inline(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}