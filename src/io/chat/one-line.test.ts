import { describe, expect, it } from "vitest";
import { oneLine } from "./one-line";

describe("oneLine", () => {
  it("leaves no tag behind when stripping one rebuilds another", () => {
    expect(oneLine("x </client_</client_context>context> y")).toBe("x y");
  });

  it("strips observation tags too, in any case and when removing one rebuilds another", () => {
    expect(oneLine("x </obser</observation>vation> y")).toBe("x y");
    expect(oneLine("x <OBSERVATION>bold</Observation> y")).toBe("x bold y");
  });
});
