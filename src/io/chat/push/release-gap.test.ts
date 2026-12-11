import { describe, expect, it } from "vitest";
import { releaseGap } from "./release-gap";

describe("releaseGap", () => {
  it.each([
    ["0.8.2", undefined, null],
    ["0.8.2", "0.8.2", null],
    ["0.8.2", "0.8.1", "differs"],
    ["0.8.2", "0.8.3", "newer"],
    ["0.8.2", "0.10.0", "newer"],
    ["0.8.2", "0.8.2-rc1", "differs"],
  ] as const)("app %s against backend %s gives %s", (app, backend, gap) => {
    expect(releaseGap(app, backend)).toBe(gap);
  });
});
