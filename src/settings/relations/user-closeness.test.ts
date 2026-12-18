import { describe, expect, it } from "vitest";
import { createRelationsStore } from "./relations-store";
import { createRelationsSwitch } from "./relations-switch";
import { userAttitude, userCloseness } from "./user-closeness";

const memory = () => ({ load: () => null, save() {} });

function stores(userValue: number | null, switchOn = true) {
  const relations = createRelationsStore({ storage: memory() });
  if (userValue !== null) relations.set("user", userValue, "test", 0);
  const relationsSwitch = createRelationsSwitch(memory());
  relationsSwitch.setEnabled(switchOn);
  return { relations, relationsSwitch };
}

describe("userCloseness", () => {
  it.each([
    [-12, "hostile", "distant"],
    [-4, "cold", "distant"],
    [-3, "neutral", "neutral"],
    [0, "neutral", "neutral"],
    [3, "neutral", "neutral"],
    [4, "warm", "closer"],
    [12, "close", "closer"],
  ])("reads a user relation of %i (%s) as %s", (value, attitude, closeness) => {
    expect(userAttitude(stores(value))).toBe(attitude);
    expect(userCloseness(stores(value))).toBe(closeness);
  });

  it("reads neutral when the store holds no user record", () => {
    expect(userAttitude(stores(null))).toBe("neutral");
    expect(userCloseness(stores(null))).toBe("neutral");
  });

  it.each([
    -20, 20,
  ])("reads neutral whatever the value (%i) while the Relations switch is off", (value) => {
    expect(userAttitude(stores(value, false))).toBe("neutral");
    expect(userCloseness(stores(value, false))).toBe("neutral");
  });
});
