// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { createPetWindows } from "../../settings/preset/pet-windows";
import { wirePlateShown } from "./wire-plate-shown";

afterEach(() => localStorage.clear());

it("shows the plate while a second character is open, and hides it once that one closes", () => {
  const petWindows = createPetWindows();
  const shown: boolean[] = [];
  wirePlateShown({ plate: { setShown: (on) => void shown.push(on) }, petWindows });

  petWindows.open("natsume");
  petWindows.close("natsume");

  expect(shown).toEqual([false, true, false]);
});
