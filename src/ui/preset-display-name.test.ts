// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { personaFixture } from "../config/load-test-helpers";
import { EMPTY_CARD } from "../config/validators/persona/types";
import { setLocale } from "./i18n";
import { editablePresetName, presetDisplayName, rawCharacterName } from "./preset-display-name";

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
});

afterEach(() => {
  localStorage.clear();
  setLocale("en");
});

describe("preset-display-name", () => {
  it("resolves unnamed default via explicit card, stored card, persona, or character.unnamed", () => {
    const persona = personaFixture();
    const unnamed = { id: "default", name: "default" };

    expect(presetDisplayName(unnamed)).toBe("Unnamed character");
    setLocale("ko");
    expect(presetDisplayName(unnamed)).toBe("이름 없는 캐릭터");
    setLocale("en");

    expect(presetDisplayName(unnamed, { card: null, persona })).toBe("Yui");

    localStorage.setItem(
      "yui.agent",
      JSON.stringify({ send_card: true, card: { ...EMPTY_CARD, name: "StoredYui" } }),
    );
    expect(presetDisplayName(unnamed, { persona })).toBe("StoredYui");
    expect(presetDisplayName(unnamed, { card: null, persona })).toBe("Yui");
    expect(presetDisplayName(unnamed, { card: { name: "   " }, persona })).toBe(
      "Unnamed character",
    );
  });

  it("uses preset entry name for renamed default and other presets, falling back to character.unnamed when blank", () => {
    const persona = personaFixture();
    expect(
      presetDisplayName({ id: "default", name: "Mio" }, { card: { name: "Yui" }, persona }),
    ).toBe("Mio");
    expect(presetDisplayName({ id: "p1", name: "Perlica" }, { persona })).toBe("Perlica");
    expect(presetDisplayName({ id: "p1", name: "  " }, { persona })).toBe("Unnamed character");
  });

  it("editablePresetName returns empty string for unnamed default with blank/missing card and keeps real names", () => {
    const persona = personaFixture();
    const unnamed = { id: "default", name: "default" };

    expect(editablePresetName(unnamed)).toBe("");
    expect(editablePresetName(unnamed, { card: { name: "" }, persona })).toBe("");
    expect(editablePresetName(unnamed, { card: null, persona })).toBe("Yui");
    expect(editablePresetName({ id: "default", name: "Mio" }, { persona })).toBe("Mio");
    expect(editablePresetName({ id: "p1", name: "Perlica" })).toBe("Perlica");
  });

  it("rawCharacterName keeps raw entry.name when unnamed default is blank and avoids localized fallback", () => {
    const persona = personaFixture();
    const unnamed = { id: "default", name: "default" };

    expect(rawCharacterName(unnamed)).toBe("default");
    expect(rawCharacterName(unnamed, { card: { name: "   " }, persona })).toBe("default");
    expect(rawCharacterName(unnamed, { card: null, persona })).toBe("Yui");
    expect(rawCharacterName({ id: "default", name: "Mio" }, { persona })).toBe("Mio");
  });
});
