// The client tools of a run in a YUI chat: generate_express from the chat's vocabulary, and each tool the chat declared, forwarded to its socket.
import { readFileSync } from "node:fs";
import type { AnyAgentTool, OpenClawPluginApi, OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { textResult } from "openclaw/plugin-sdk/tool-results";
import { vocabularyOf } from "../express/gate.js";
import type { Placement } from "../express/segments.js";
import { EXPRESS_TOOL, expressTool } from "../express/tool.js";
import type { ToolResult } from "./calls.js";

/** What a run's client tools need from the account that serves its chat. */
export type ClientToolPort = {
  /** What the chat's latest hello, `vocabulary` and `tools` frames declared. */
  declared: (chatId: string) => { vocabulary?: unknown; tools?: unknown };
  runningTurn: (chatId: string) => string | undefined;
  /** The chat whose own session `sessionKey` is. */
  chatOfSession: (sessionKey: string | undefined) => string | undefined;
  call: (chatId: string, turnId: string, name: string, args: unknown, signal?: AbortSignal) => Promise<ToolResult>;
  record: (chatId: string, placements: Placement[]) => void;
};

type Declared = { name: string; description: string; parameters: unknown };

/** The client tools the manifest's `contracts.tools` names, the shipped copy of the contract's built-in list. */
function manifestTools(): string[] {
  const manifest = JSON.parse(readFileSync(new URL("../../openclaw.plugin.json", import.meta.url), "utf8"));
  return manifest.contracts.tools;
}

/** The forwarded tools a `tools` list declares, in the OpenAI function-tool shape. */
function declaredTools(tools: unknown, forwarded: string[]): Declared[] {
  return (Array.isArray(tools) ? tools : []).flatMap((entry) => {
    const fn = entry?.type === "function" ? entry.function : undefined;
    const name = typeof fn?.name === "string" ? fn.name : "";
    if (!forwarded.includes(name)) return [];
    return [{ name, description: String(fn.description ?? ""), parameters: fn.parameters ?? {} }];
  });
}

function modelResult({ text, images }: ToolResult) {
  const result = textResult(text, undefined);
  for (const url of images) {
    const image = /^data:([^;,]+);base64,(.*)$/s.exec(url);
    if (image) result.content.push({ type: "image", mimeType: image[1], data: image[2] });
  }
  return result;
}

function forwardedTool(port: ClientToolPort, chatId: string, tool: Declared): AnyAgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    // Tool Search catalogs a tool without this; direct-only keeps it model-visible.
    catalogMode: "direct-only",
    parameters: tool.parameters as AnyAgentTool["parameters"],
    execute: async (_toolCallId, params, signal) =>
      modelResult(await port.call(chatId, port.runningTurn(chatId) ?? "", tool.name, params, signal)),
  };
}

/** `portOf` finds the running account a run's account id names. */
export function registerClientTools(api: OpenClawPluginApi, portOf: (accountId: string | undefined) => ClientToolPort | undefined): void {
  const names = manifestTools();
  const forwarded = names.filter((name) => name !== EXPRESS_TOOL);
  /** Null off a YUI chat's run, so other channels' runs never see these tools. */
  const clientTools = (ctx: OpenClawPluginToolContext): AnyAgentTool[] | null => {
    if (ctx.messageChannel !== "yui") return null;
    const port = portOf(ctx.agentAccountId);
    // The Claude CLI runtime omits nativeChannelId (openclaw/openclaw#200186); once it is fixed, delete chatOfSession and its test.
    const chatId = ctx.nativeChannelId ?? port?.chatOfSession(ctx.sessionKey);
    if (!chatId || !port) return null;
    const { tools } = port.declared(chatId);
    const getVocabulary = () => vocabularyOf(port.declared(chatId).vocabulary);
    return [
      expressTool(getVocabulary, (placements) => port.record(chatId, placements)),
      ...declaredTools(tools, forwarded).map((tool) => forwardedTool(port, chatId, tool)),
    ];
  };
  api.registerTool(clientTools, { names });
}
