// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { personaFixture } from "../../config/load-test-helpers";
import { EMPTY_CARD } from "../../config/validators/persona/types";
import type { EndpointsConfig } from "../../contract";
import { PRESETS_KEY } from "../../settings/preset/active-preset";
import { setLocale } from "../../ui/i18n";
import { wireCard } from "./wire-card";

const ENDPOINTS: EndpointsConfig = {
  chat_base_url: "http://127.0.0.1:8643/v1",
  chat_api: "chat_completions",
  stt_base_url: "",
  tts_base_url: "",
};

function makeCardWiring(over: { card?: typeof EMPTY_CARD | null } = {}) {
  const persona = personaFixture();
  return wireCard({
    agentSettings: {
      get: () => ({
        reasoning_effort: "none",
        send_card: true,
        card: over.card === undefined ? null : over.card,
      }),
    },
    userNameSettings: { get: () => ({ name: "User" }) },
    getEndpoints: () => ENDPOINTS,
    getConfig: () => ({ persona }),
  });
}

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
  setLocale("en");
});

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
  setLocale("en");
});

describe("wireCard", () => {
  it("passes raw default preset name into resolveCard even when stored card name is blank", () => {
    const wiring = makeCardWiring({ card: { ...EMPTY_CARD, name: "" } });

    expect(wiring.getCard()?.charName).toBe("");
    expect(wiring.getCard()?.charName).not.toBe("Unnamed character");
  });

  it("uses persona card name while built-in default preset is unnamed and switches to registry name once renamed", () => {
    expect(makeCardWiring().getCard()?.charName).toBe("Yui");

    localStorage.setItem(
      PRESETS_KEY,
      JSON.stringify({ active: "default", list: [{ id: "default", name: "Mio" }] }),
    );
    expect(makeCardWiring().getCard()?.charName).toBe("Mio");
  });

  it("passes the bound preset's raw registry name or unlisted raw id", () => {
    localStorage.setItem(
      PRESETS_KEY,
      JSON.stringify({
        active: "default",
        list: [
          { id: "default", name: "default" },
          { id: "p1", name: "Perlica" },
        ],
      }),
    );
    history.replaceState(null, "", "/?preset=p1");
    expect(makeCardWiring().getCard()?.charName).toBe("Perlica");

    history.replaceState(null, "", "/?preset=unlisted");
    expect(makeCardWiring().getCard()?.charName).toBe("unlisted");
  });
});
