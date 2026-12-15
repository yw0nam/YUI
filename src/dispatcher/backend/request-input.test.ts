import { describe, expect, it } from "vitest";
import { encodeInput } from "./request-input";

describe("encodeInput", () => {
  it("is the framed client_context block, a blank line, then the text the turn sends", () => {
    expect(
      encodeInput({
        framedClientContext: "<client_context>\ntime: now\n</client_context>",
        userText: undefined,
        requestText: "(I just poked you)",
        images: [],
      }),
    ).toEqual([
      {
        role: "user",
        content: "<client_context>\ntime: now\n</client_context>\n\n(I just poked you)",
      },
    ]);
  });

  it("leaves the images out: the skill size check measures the text alone", () => {
    expect(
      encodeInput({
        framedClientContext: "<client_context>\ntime: now\n</client_context>",
        userText: "look",
        requestText: "look",
        images: ["data:image/png;base64,AAA"],
      }),
    ).toEqual([
      {
        role: "user",
        content: "<client_context>\ntime: now\n</client_context>\n\nlook",
      },
    ]);
  });
});
