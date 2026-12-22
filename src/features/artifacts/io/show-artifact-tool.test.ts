// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { ARTIFACT_MAX_BYTES } from "./artifact-types";
import { createShowArtifactTool } from "./show-artifact-tool";

type ToolDeps = Parameters<typeof createShowArtifactTool>[0];

const toolWith = (overrides: Partial<ToolDeps> = {}) =>
  createShowArtifactTool({
    show: vi.fn(async () => ({ id: "a1", updated: false })),
    openOffered: vi.fn(async () => ({ id: "o1", updated: false })),
    offer: vi.fn(() => ({ id: "o1" })),
    refusal: vi.fn(() => null),
    ...overrides,
  });

describe("createShowArtifactTool", () => {
  it("declares show_artifact with panel none, localStatus true, and oneWay unset", () => {
    const tool = toolWith();
    expect(tool.name).toBe("show_artifact");
    expect(tool.panel).toBe("none");
    expect(tool.localStatus).toBe(true);
    expect(tool.oneWay).toBeUndefined();
    expect(tool.waitMs).toBe(15_000);
    expect(tool.definition.function.parameters.additionalProperties).toBe(false);
    expect(tool.definition.function.parameters.required).toEqual([]);
  });

  it("rejects missing, malformed, and unknown fields without calling show", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const tool = toolWith({ show });

    expect(await tool.execute({ title: "  ", kind: "text", content: "hi" })).toBe(
      "error: invalid field title",
    );
    expect(await tool.execute({ title: "T", kind: "pdf", content: "hi" })).toBe(
      "error: invalid field kind",
    );
    expect(await tool.execute({ title: "T", kind: "text", content: "   " })).toBe(
      "error: invalid field content",
    );
    expect(await tool.execute({ title: "T", kind: "text", content: "hi", language: "sql" })).toBe(
      "error: invalid field language",
    );
    expect(
      await tool.execute({ title: "T", kind: "code", content: "select 1", language: "bad lang!" }),
    ).toBe("error: invalid field language");
    expect(
      await tool.execute({ title: "T", kind: "text", content: "hi", artifact_id: "   " }),
    ).toBe("error: invalid field artifact_id");
    expect(await tool.execute({ title: "T", kind: "text", content: "hi", extra: true })).toBe(
      "error: unknown field extra",
    );
    expect(show).not.toHaveBeenCalled();
  });

  it("enforces the 16 KiB cap on UTF-8 bytes including multi-byte CJK text", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const tool = toolWith({ show });
    // Each Hangul syllable is 3 UTF-8 bytes.
    const exact = "가".repeat(Math.floor(ARTIFACT_MAX_BYTES / 3));
    const over = `${exact}가`;

    expect(await tool.execute({ title: "Korean", kind: "text", content: exact })).toBe(
      "ok: shown a1",
    );
    expect(await tool.execute({ title: "Korean", kind: "text", content: over })).toBe(
      `error: artifact exceeds 16 KiB limit (${new TextEncoder().encode(over).byteLength} bytes)`,
    );
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("returns ok: shown / ok: updated and propagates open failure errors", async () => {
    const show = vi
      .fn()
      .mockResolvedValueOnce({ id: "art-1", updated: false })
      .mockResolvedValueOnce({ id: "art-1", updated: true })
      .mockResolvedValueOnce({ error: "couldn't open artifact window" });
    const tool = toolWith({ show });

    expect(await tool.execute({ title: "Plan", kind: "markdown", content: "# Hello" })).toBe(
      "ok: shown art-1",
    );
    expect(
      await tool.execute({
        title: "Plan",
        kind: "markdown",
        content: "# Updated",
        artifact_id: "art-1",
      }),
    ).toBe("ok: updated art-1");
    expect(
      await tool.execute({ title: "Plan", kind: "code", content: "const x = 1", language: "ts" }),
    ).toBe("error: couldn't open artifact window");
  });

  it("returns TURN_STOPPED without calling show when already aborted", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const tool = toolWith({ show });
    const ac = new AbortController();
    ac.abort();
    expect(await tool.execute({ title: "T", kind: "text", content: "hi" }, ac.signal)).toBe(
      "error: turn stopped",
    );
    expect(show).not.toHaveBeenCalled();
  });

  it("shows an HTML report and names what it stripped, and refuses one with nothing left", async () => {
    const show = vi.fn(async () => ({ id: "r1", updated: false }));
    const tool = toolWith({ show });

    expect(await tool.execute({ title: "Day", kind: "html", content: "<p>Hi</p>" })).toBe(
      "ok: shown r1",
    );
    expect(
      await tool.execute({ title: "Day", kind: "html", content: '<p class="card">Hi</p><img>' }),
    ).toBe('ok: shown r1 (stripped: <img>, class "card"; see yui.guide.read("artifact-html"))');
    expect(await tool.execute({ title: "Day", kind: "html", content: "<script>1</script>" })).toBe(
      'error: nothing to show after stripping <script>; see yui.guide.read("artifact-html")',
    );
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("offers an open false sheet and returns ok: offered with its id", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const offer = vi.fn(() => ({ id: "o1" }));
    const tool = toolWith({ show, offer });

    expect(
      await tool.execute(
        { title: "Plan", kind: "markdown", content: "# Hi", open: false },
        undefined,
        { turnId: "t1" },
      ),
    ).toBe("ok: offered o1");
    expect(show).not.toHaveBeenCalled();
  });

  it("opens the sheet with open true as before", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const offer = vi.fn(() => ({ id: "o1" }));
    const tool = toolWith({ show, offer });

    expect(
      await tool.execute({ title: "Plan", kind: "markdown", content: "# Hi", open: true }),
    ).toBe("ok: shown a1");
    expect(show).toHaveBeenCalledTimes(1);
    expect(offer).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean open", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const tool = toolWith({ show });

    expect(
      await tool.execute({ title: "Plan", kind: "markdown", content: "# Hi", open: "no" }),
    ).toBe("error: invalid field open");
    expect(show).not.toHaveBeenCalled();
  });

  it("answers an invalid argument before the refusal", async () => {
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const refusal = vi.fn(
      () => "error: a Focus is running; keep the sheet and offer it when the Focus ends",
    );
    const tool = toolWith({ show, refusal });

    expect(
      await tool.execute({ title: " ", kind: "markdown", content: "# Hi" }, undefined, {
        turnId: "t1",
      }),
    ).toBe("error: invalid field title");
  });

  it("offers an HTML report with open false, names what it stripped, and refuses one with nothing left", async () => {
    const show = vi.fn(async () => ({ id: "r1", updated: false }));
    const offer = vi.fn(() => ({ id: "r1" }));
    const tool = toolWith({ show, offer });

    expect(
      await tool.execute({
        title: "Day",
        kind: "html",
        content: '<p class="card">Hi</p>',
        open: false,
      }),
    ).toBe('ok: offered r1 (stripped: class "card"; see yui.guide.read("artifact-html"))');
    expect(
      await tool.execute({
        title: "Day",
        kind: "html",
        content: "<script>1</script>",
        open: false,
      }),
    ).toBe('error: nothing to show after stripping <script>; see yui.guide.read("artifact-html")');
    expect(offer).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
  });

  it("opens an offered sheet from its id alone without title, kind or content", async () => {
    const openOffered = vi.fn(async () => ({ id: "o1", updated: false }));
    const show = vi.fn(async () => ({ id: "a1", updated: false }));
    const offer = vi.fn(() => ({ id: "o1" }));
    const tool = toolWith({ openOffered, show, offer });

    expect(await tool.execute({ artifact_id: "o1" }, undefined, { turnId: "t1" })).toBe(
      "ok: shown o1",
    );
    expect(openOffered).toHaveBeenCalledExactlyOnceWith("o1");
    expect(show).not.toHaveBeenCalled();
    expect(offer).not.toHaveBeenCalled();
  });

  it("answers an id-only refusal before opening the offered sheet", async () => {
    const openOffered = vi.fn(async () => ({ id: "o1", updated: false }));
    const refusal = vi.fn(
      () => "error: a Focus is running; keep the sheet and offer it when the Focus ends",
    );
    const tool = toolWith({ openOffered, refusal });

    expect(await tool.execute({ artifact_id: "o1" }, undefined, { turnId: "t1" })).toBe(
      "error: a Focus is running; keep the sheet and offer it when the Focus ends",
    );
    expect(openOffered).not.toHaveBeenCalled();
  });

  it("propagates the error for an id-only call with no offered sheet", async () => {
    const openOffered = vi.fn(async () => ({
      error: "no offered sheet has this id; send title, kind and content",
    }));
    const tool = toolWith({ openOffered });

    expect(await tool.execute({ artifact_id: "other" })).toBe(
      "error: no offered sheet has this id; send title, kind and content",
    );
  });

  it("rejects a call with a missing title and another id", async () => {
    const openOffered = vi.fn(async () => ({ id: "o1", updated: false }));
    const tool = toolWith({ openOffered });

    expect(await tool.execute({ kind: "text", content: "hi", artifact_id: "other" })).toBe(
      "error: invalid field title",
    );
    expect(openOffered).not.toHaveBeenCalled();
  });
});
