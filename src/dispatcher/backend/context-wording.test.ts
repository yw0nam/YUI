import { describe, expect, it } from "vitest";
import { findUnknownPlaceholders, interpolateWording } from "./context-wording";

describe("context-wording template helpers", () => {
  it("substitutes exact own keys and leaves unknown, spaced, or case-mismatched tokens verbatim", () => {
    const out = interpolateWording(
      "in {{app}} (not {{ App }}, {{APP}}, {{missing}}, {{toString}}, {{}})",
      { app: "Cursor" },
    );
    expect(out).toBe("in Cursor (not {{ App }}, {{APP}}, {{missing}}, {{toString}}, {{}})");
  });

  it("never re-parses substituted values or interprets $& replacement patterns", () => {
    const out = interpolateWording("note: {{context}} | {{extra}}", {
      context: "{{extra}} and $& literal",
      extra: "SECOND",
    });
    expect(out).toBe("note: {{extra}} and $& literal | SECOND");
  });

  it("handles nested braces by matching the inner {{var}} and leaving outer braces verbatim", () => {
    expect(interpolateWording("{{{context}}}", { context: "focus" })).toBe("{focus}");
  });

  it("reports unique unknown placeholders including whitespace/case mismatches and empty braces", () => {
    const unknown = findUnknownPlaceholders(
      "{{app}} {{ App }} {{APP}} {{missing}} {{missing}} {{}}",
      ["app"],
    );
    expect(unknown).toEqual(["{{ App }}", "{{APP}}", "{{missing}}", "{{}}"]);
  });
});
