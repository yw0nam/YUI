import { describe, expect, it } from "vitest";
import { encodeInput } from "./request-input";

describe("encodeInput", () => {
  it("is the framed observation block, a blank line, then the user's text", () => {
    expect(
      encodeInput({
        framedClientContext: "<observation>\ntime: now\n</observation>",
        userText: "look",
        images: [],
      }),
    ).toEqual([
      {
        role: "user",
        content: "<observation>\ntime: now\n</observation>\n\nlook",
      },
    ]);
  });

  it("sends the framed observation block alone on a turn with no user text", () => {
    expect(
      encodeInput({
        framedClientContext: "<observation>\ntime: now\n</observation>",
        userText: undefined,
        images: [],
      }),
    ).toEqual([
      {
        role: "user",
        content: "<observation>\ntime: now\n</observation>",
      },
    ]);
  });

  it("leaves the images out: the skill size check measures the text alone", () => {
    expect(
      encodeInput({
        framedClientContext: "<observation>\ntime: now\n</observation>",
        userText: "look",
        images: ["data:image/png;base64,AAA"],
      }),
    ).toEqual([
      {
        role: "user",
        content: "<observation>\ntime: now\n</observation>\n\nlook",
      },
    ]);
  });
});
