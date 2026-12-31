import { describe, expect, it } from "vitest";
import entry from "./index.js";

describe("the speaking rules OpenClaw adds to turns delivered to a YUI chat", () => {
  it("asks for plain spoken text and one generate_express call per reply when the tool is there", () => {
    expect(entry.channelPlugin.agentPrompt?.inboundFormattingHints?.({ cfg: {} })).toEqual({
      text_markup: "plain_text",
      rules: expect.arrayContaining([expect.stringContaining("When generate_express is available, call it once per reply")]),
    });
  });

  it("teaches the observation block and the four complete answers", () => {
    const hint =
      entry.channelPlugin.agentPrompt?.inboundFormattingHints?.({ cfg: {} })?.rules.join("\n") ?? "";
    expect(hint).toContain("<observation>");
    expect(hint).toContain("[SILENT]");
    expect(hint).not.toContain("<client_context>");
  });

  it("says how a reminder the user asked for is marked", () => {
    const hint =
      entry.channelPlugin.agentPrompt?.inboundFormattingHints?.({ cfg: {} })?.rules.join("\n") ?? "";
    expect(hint).toContain("[TIME_SENSITIVE]");
  });

  it("declares button question input so core offers ask_user on this channel", () => {
    expect(entry.channelPlugin.agentPrompt?.questionInputMode).toBe("buttons");
  });
});
