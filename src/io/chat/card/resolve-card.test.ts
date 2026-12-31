import { describe, expect, it } from "vitest";
import { personaFixture } from "../../../config/load-test-helpers";
import { EMPTY_CARD } from "../../../config/validators/persona/types";
import { cardName, displayName, resolveCard } from "./resolve-card";

const CARD = { ...EMPTY_CARD, name: "Mira" };

describe("cardName", () => {
  it.each([
    [{ id: "default", name: "default" }, "Mira"],
    [{ id: "default", name: "Ren" }, "Ren"],
    [{ id: "p1", name: "default" }, "default"],
  ])("preset %o → %s", (entry, name) => {
    expect(cardName(CARD, entry)).toBe(name);
  });
});

describe("displayName", () => {
  it.each([
    [{ name: "Yui" }, { id: "default", name: "default" }, "Yui"],
    [{ name: "   " }, { id: "default", name: "default" }, "Unnamed character"],
    [{ name: "Yui" }, { id: "p1", name: "Mio" }, "Mio"],
    [{ name: "  " }, { id: "p1", name: "" }, "Unnamed character"],
  ])("card %o, entry %o → %s", (card, entry, expected) => {
    expect(displayName(card, entry, "Unnamed character")).toBe(expected);
  });
});

describe("resolveCard", () => {
  const settings = { reasoning_effort: "none" as const, send_card: true, card: null };
  const base = {
    settings,
    locale: "ja" as const,
    persona: personaFixture(),
    presetEntry: { id: "default", name: "default" },
  };

  it("resolves the default card of the UI language", () => {
    expect(resolveCard({ ...base, chatApi: "chat_completions" })).toEqual({
      card: personaFixture().cards.ja,
      charName: "Yui",
    });
  });

  it("a default card follows the UI language and an own card does not", () => {
    const own = { ...EMPTY_CARD, name: "Mira", first_mes: "Evening." };
    const greetingIn = (locale: "en" | "ja", card: typeof own | null) =>
      resolveCard({ ...base, settings: { ...settings, card }, locale, chatApi: "chat_completions" })
        ?.card.first_mes;
    expect([greetingIn("en", null), greetingIn("ja", null)]).toEqual([
      "Hi, {{user}}.",
      "こんにちは、{{user}}。",
    ]);
    expect([greetingIn("en", own), greetingIn("ja", own)]).toEqual(["Evening.", "Evening."]);
  });

  it.each([
    ["websocket", settings],
    ["chat_completions", { ...settings, send_card: false }],
  ] as const)("is null on %s or with the switch off", (chatApi, s) => {
    expect(resolveCard({ ...base, settings: s, chatApi })).toBeNull();
  });
});
