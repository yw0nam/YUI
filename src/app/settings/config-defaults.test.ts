import { describe, expect, it } from "vitest";
import type { ConfigStore } from "../../config/store";
import { quickControlsConfigDefaults } from "./config-defaults";

const loaded = {
  get: () => ({
    guardrails: { rate_limit: { tier2_max: 7, urgent_max: 8 } },
    screen: { settle_ms: 400 },
    endpoints: {
      chat_api: "websocket",
      chat_base_url: "http://x",
      stt_base_url: "http://stt/v1",
      stt_model: "w",
    },
    persona: { framing: { en: "f" } },
    motions: {
      idle: { kind: "ambient" },
      wave: { kind: "gesture" },
      sway: { kind: "reactive" },
      hidden: { kind: "gesture", broker_publish: false },
    },
  }),
} as unknown as Pick<ConfigStore, "get">;

const unloaded = {
  get: () => {
    throw new Error("before load");
  },
} as Pick<ConfigStore, "get">;

describe("quickControlsConfigDefaults", () => {
  it("reads each default from the loaded config", () => {
    const d = quickControlsConfigDefaults(loaded);
    expect(d.getRateLimitDefaults()).toMatchObject({ tier2_max: 7, urgent_max: 8 });
    expect(d.getScreenDefaults()).toMatchObject({ settle_ms: 400 });
    expect(d.getPersona()).toEqual({ framing: { en: "f" } });
    expect(d.getEndpointDefaults()).toMatchObject({ chat_base_url: "http://x" });
    expect(d.getSttServerDefaults()).toEqual({
      stt_base_url: "http://stt/v1",
      stt_model: "w",
      stt_language: "",
    });
    expect(d.getDefaultChatApi()).toBe("websocket");
    expect(d).not.toHaveProperty("getIdlePool");
    expect(d).not.toHaveProperty("getExpressMotions");
  });

  it("falls back when the config has not loaded", () => {
    const d = quickControlsConfigDefaults(unloaded);
    expect(d.getRateLimitDefaults()).toBeUndefined();
    expect(d.getScreenDefaults()).toBeUndefined();
    expect(d.getPersona()).toBeUndefined();
    expect(d.getEndpointDefaults()).toBeUndefined();
    expect(d.getSttServerDefaults()).toBeUndefined();
    expect(d.getDefaultChatApi()).toBeUndefined();
    expect(d).not.toHaveProperty("getIdlePool");
    expect(d).not.toHaveProperty("getExpressMotions");
  });
});
