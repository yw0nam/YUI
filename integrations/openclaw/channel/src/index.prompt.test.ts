import { describe, expect, it } from "vitest";
import entry from "./index.js";

const hints = () => (entry.channelPlugin as any).agentPrompt?.inboundFormattingHints?.({ cfg: {} });

describe("the speaking rules every agent turn into a YUI chat gets", () => {
  it("asks for plain spoken text and one generate_express call per reply", () => {
    expect(hints()?.text_markup).toBe("plain_text");
    const rules: string = hints()?.rules.join("\n") ?? "";
    expect(rules).toMatch(/client_context/);
    expect(rules).toMatch(/generate_express once per reply/);
  });
});
