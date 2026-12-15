/**
 * constants.test.ts — pins ENDPOINT_FIELDS as the derived projection of the endpoint and STT server field
 * tables (url/string-kind rows only, in table order) so the panel keeps rendering
 * exactly the text-input rows the declarative table declares.
 */
import { describe, expect, it } from "vitest";
import { chatPresetOf } from "../../../settings/backend/chat-provider-presets";
import { ENDPOINT_FIELDS } from "./constants";

describe("ENDPOINT_FIELDS", () => {
  it("lists exactly the 7 url/string-kind fields, in table order, url-validating the 3 urls", () => {
    expect(ENDPOINT_FIELDS.map((f) => [f.key, f.url])).toEqual([
      ["chat_base_url", true],
      ["tts_base_url", true],
      ["tts_model", false],
      ["chat_model", false],
      ["stt_base_url", true],
      ["stt_model", false],
      ["stt_language", false],
    ]);
  });

  it("excludes enum/posInt-kind fields (rendered elsewhere as dropdowns/devtools input)", () => {
    const excluded = ["chat_model_context_window", "chat_api", "tts_provider"];
    for (const key of excluded) {
      expect(ENDPOINT_FIELDS.some((f) => f.key === key)).toBe(false);
    }
  });

  it("carries a non-empty labelKey for every row", () => {
    for (const f of ENDPOINT_FIELDS) {
      expect(f.labelKey.length).toBeGreaterThan(0);
    }
  });
});

describe("chatPresetOf", () => {
  it("tells the two WebSocket agents apart by their address's port on any host", () => {
    const ids = [
      "http://127.0.0.1:8646",
      "http://127.0.0.1:18647",
      "http://ibricks43:8646",
      "http://192.168.0.10:18647",
      "http://127.0.0.1:8647",
      "http://127.0.0.1:9000",
      "not a url",
    ].map((url) => chatPresetOf("websocket", url)?.id);

    // 8647 is another Hermes profile's port, so it names no preset.
    expect(ids).toEqual([
      "hermes",
      "openclaw",
      "hermes",
      "openclaw",
      undefined,
      undefined,
      undefined,
    ]);
  });
});
