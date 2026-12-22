// @vitest-environment jsdom
/** Tests for src/renderer/held-notepad/notepad-art.ts covering paper-token painting and theme repaints. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeldNotepadArt, type HeldNotepadArt } from "./notepad-art";

interface PaintRecord {
  fills: string[];
  strokes: string[];
  textCalls: string[];
}

function recordCanvasPaints(): PaintRecord {
  const record: PaintRecord = { fills: [], strokes: [], textCalls: [] };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
    const props: Record<string, unknown> = {};
    return new Proxy(props, {
      get(target, prop: string) {
        if (prop in target) return target[prop];
        return () => {
          if (prop === "fill" && typeof target.fillStyle === "string") {
            record.fills.push(target.fillStyle);
          }
          if (prop === "stroke" && typeof target.strokeStyle === "string") {
            record.strokes.push(target.strokeStyle);
          }
          if (prop === "fillText" || prop === "strokeText") {
            record.textCalls.push(prop);
          }
          return undefined;
        };
      },
      set(target, prop: string, value) {
        target[prop] = value;
        return true;
      },
    });
  }) as never);
  return record;
}

describe("createHeldNotepadArt", () => {
  let art: HeldNotepadArt | null = null;

  beforeEach(() => {
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    art?.dispose();
    art = null;
    delete document.documentElement.dataset.theme;
    vi.restoreAllMocks();
  });

  it("paints the paper look tokens on Dawn and repaints with Hearth fallbacks on a theme switch", async () => {
    const record = recordCanvasPaints();
    art = createHeldNotepadArt();

    expect(record.fills).toContain("oklch(0.985 0.013 84)");
    expect(record.fills).toContain("oklch(0.84 0.018 78)");
    expect(record.strokes).toContain("oklch(0.42 0.032 64 / 0.34)");
    expect(record.strokes).toContain("oklch(0.5 0.03 68 / 0.18)");
    expect(record.strokes).toContain("oklch(0.58 0.1 34 / 0.3)");
    expect(record.strokes).toContain("oklch(0.38 0.025 60)");
    expect(record.textCalls).toEqual([]);

    record.fills.length = 0;
    record.strokes.length = 0;
    document.documentElement.dataset.theme = "hearth";
    await Promise.resolve();

    expect(record.fills).toContain("oklch(0.43 0.035 70)");
    expect(record.fills).toContain("oklch(0.27 0.016 67)");
    expect(record.strokes).toContain("oklch(0.2 0.02 70 / 0.45)");
    expect(record.strokes).toContain("oklch(0.92 0.03 75 / 0.16)");
    expect(record.strokes).toContain("oklch(0.78 0.11 32 / 0.42)");
    expect(record.strokes).toContain("oklch(0.842 0.027 75)");
    expect(record.textCalls).toEqual([]);
  });
});
