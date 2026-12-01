import { describe, expect, it } from "vitest";
import { idleMotionStem } from "./idle-motion-section";

describe("idleMotionStem", () => {
  it("returns the variant file stem as the row label", () => {
    expect(idleMotionStem("/motions/idle_01.vrma")).toBe("idle_01");
    expect(idleMotionStem("/motions/calm.vrma")).toBe("calm");
  });
});
