// The client tools of a run in a YUI chat: generate_express from the chat's vocabulary, and each tool the chat declared, forwarded to its socket.
import type { AnyAgentTool, OpenClawPluginApi, OpenClawPluginToolContext } from "openclaw/plugin-sdk/core";
import { textResult } from "openclaw/plugin-sdk/tool-results";
import { vocabularyOf } from "../express/gate.js";
import { EXPRESS_TOOL, expressTool } from "../express/tool.js";
import { type RunningAccount, runningAccount } from "../gateway/outbound.js";
import { type ToolResult, WAITS_MS } from "./calls.js";

const FORWARDED = Object.keys(WAITS_MS);

type Declared = { name: string; description: string; parameters: unknown };

/** The forwarded tools a `tools` list declares, in the OpenAI function-tool shape. */
function declaredTools(tools: unknown): Declared[] {
  return (Array.isArray(tools) ? tools : []).flatMap((entry) => {
    const fn = entry?.type === "function" ? entry.function : undefined;
    const name = typeof fn?.name === "string" ? fn.name : "";
    if (!FORWARDED.includes(name)) return [];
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

function forwardedTool(account: RunningAccount, chatId: string, tool: Declared): AnyAgentTool {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: tool.parameters as AnyAgentTool["parameters"],
    execute: async (_toolCallId, params, signal) => {
      const turnId = account.turns.runningTurn(chatId) ?? "";
      return modelResult(await account.calls.call(chatId, turnId, tool.name, params, signal));
    },
  };
}

/** Null off a YUI chat's run, so other channels' runs never see these tools. */
function clientTools(ctx: OpenClawPluginToolContext): AnyAgentTool[] | null {
  const chatId = ctx.messageChannel === "yui" ? ctx.nativeChannelId : undefined;
  const account = chatId ? runningAccount(ctx.agentAccountId) : undefined;
  if (!chatId || !account) return null;
  const { vocabulary, tools } = account.chats.declared(chatId);
  return [
    expressTool(chatId, vocabularyOf(vocabulary), account.cues),
    ...declaredTools(tools).map((tool) => forwardedTool(account, chatId, tool)),
  ];
}

export function registerClientTools(api: OpenClawPluginApi): void {
  api.registerTool(clientTools, { names: [EXPRESS_TOOL, ...FORWARDED] });
}
