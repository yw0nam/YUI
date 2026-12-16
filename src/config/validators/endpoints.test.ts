import { describe, expect, it } from "vitest";
import { validateEndpoints } from "./endpoints";
import { ConfigError } from "./shared";

const FILE = "endpoints.json";

/** Minimal valid endpoints config. */
function baseRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chat_base_url: "http://localhost:8642",
    stt_base_url: "http://localhost:5517",
    tts_base_url: "http://localhost:8092",
    ...overrides,
  };
}

function expectIssue(raw: unknown, fragment: string): void {
  try {
    validateEndpoints(FILE, raw);
    expect.unreachable("validateEndpoints should have thrown");
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    const err = e as ConfigError;
    expect(err.file).toBe(FILE);
    expect(
      err.issues.some((i) => i.includes(fragment)),
      err.issues.join("; "),
    ).toBe(true);
  }
}

describe("validateEndpoints — happy path", () => {
  it("accepts a minimal config", () => {
    const out = validateEndpoints(FILE, baseRaw());
    expect(out).toEqual(baseRaw());
  });

  it("carries through optional string/enum fields", () => {
    const out = validateEndpoints(
      FILE,
      baseRaw({
        chat_model: "natsume",
        chat_instructions: "use generate_express",
        chat_api: "chat_completions",
        stt_model: "whisper-large-v3-turbo",
        stt_language: "ja",
        tts_provider: "openai",
        tts_model: "irodori-tts",
        tts_speaker: "ナツメ",
        chat_model_context_window: 128000,
        tts_max_inflight: 2,
      }),
    );
    expect(out.chat_model).toBe("natsume");
    expect(out.chat_instructions).toBe("use generate_express");
    expect(out.chat_api).toBe("chat_completions");
    expect(out.stt_model).toBe("whisper-large-v3-turbo");
    expect(out.stt_language).toBe("ja");
    expect(out.tts_provider).toBe("openai");
    expect(out.tts_model).toBe("irodori-tts");
    expect(out.tts_speaker).toBe("ナツメ");
    expect(out.chat_model_context_window).toBe(128000);
    expect(out.tts_max_inflight).toBe(2);
  });
});

describe("validateEndpoints — unconfigured (empty) endpoints", () => {
  it("accepts a config with no keys at all — every service reads as unset", () => {
    const out = validateEndpoints(FILE, {});
    expect(out).toEqual({
      chat_base_url: "",
      stt_base_url: "",
      tts_base_url: "",
    });
  });

  it("accepts explicitly empty url strings", () => {
    const out = validateEndpoints(FILE, {
      chat_base_url: "",
      stt_base_url: "",
      tts_base_url: "",
    });
    expect(out.chat_base_url).toBe("");
    expect(out.stt_base_url).toBe("");
    expect(out.tts_base_url).toBe("");
  });

  it("keeps the committed neutral defaults valid (chat_api + numeric knobs only)", () => {
    const out = validateEndpoints(FILE, {
      chat_api: "chat_completions",
      chat_model_context_window: 200000,
      tts_max_inflight: 1,
    });
    expect(out.chat_api).toBe("chat_completions");
    expect(out.chat_base_url).toBe("");
  });
});

describe("validateEndpoints — top-level shape", () => {
  it("rejects non-object raw", () => {
    expectIssue([], "not an object");
    expectIssue("x", "not an object");
    expectIssue(null, "not an object");
  });
});

describe("validateEndpoints — base urls", () => {
  it("rejects a chat_base_url missing http(s)", () => {
    expectIssue(
      baseRaw({ chat_base_url: "localhost:8642" }),
      "chat_base_url must be an http(s) URL",
    );
  });

  it("rejects a chat_base_url the URL parser cannot read", () => {
    for (const v of ["http://", "http://a b/v1", "http://[x/v1", "https://:9/v1"]) {
      expectIssue(baseRaw({ chat_base_url: v }), "chat_base_url must be an http(s) URL");
    }
  });

  it("accepts a missing stt_base_url as unset", () => {
    expect(validateEndpoints(FILE, baseRaw({ stt_base_url: undefined })).stt_base_url).toBe("");
  });

  it("rejects a non-string tts_base_url", () => {
    expectIssue(baseRaw({ tts_base_url: 123 }), "tts_base_url must be an http(s) URL");
  });
});

describe("validateEndpoints — chat_model / chat_instructions / chat_api", () => {
  it("rejects an empty chat_model", () => {
    expectIssue(baseRaw({ chat_model: "  " }), "chat_model must be a non-blank string");
  });

  it("accepts an omitted chat_model", () => {
    const out = validateEndpoints(FILE, baseRaw());
    expect(out.chat_model).toBeUndefined();
  });

  it("rejects a non-string chat_instructions", () => {
    expectIssue(baseRaw({ chat_instructions: 42 }), "chat_instructions must be a string");
  });

  it("rejects an unknown chat_api", () => {
    expectIssue(baseRaw({ chat_api: "graphql" }), "chat_api must be");
  });

  it.each([
    "responses",
    "push",
  ])("refuses the removed '%s' chat_api, naming the two values it accepts", (chatApi) => {
    expectIssue(baseRaw({ chat_api: chatApi }), '"chat_completions" | "websocket"');
  });
});

describe("validateEndpoints — tts_provider", () => {
  it("accepts every provider, fish included", () => {
    for (const p of ["irodori", "openai", "fish", "qwen3-tts", "style-bert-vits2"]) {
      expect(validateEndpoints(FILE, baseRaw({ tts_provider: p })).tts_provider).toBe(p);
    }
  });

  it("rejects an unknown tts_provider", () => {
    expectIssue(baseRaw({ tts_provider: "azure" }), "tts_provider must be");
  });

  it("omits tts_provider when unset", () => {
    expect(validateEndpoints(FILE, baseRaw()).tts_provider).toBeUndefined();
  });
});

describe("validateEndpoints — stt_model / tts_model / tts_speaker", () => {
  it("rejects a blank stt_model", () => {
    expectIssue(baseRaw({ stt_model: "  " }), "stt_model must be a non-blank string");
  });

  it("rejects an empty tts_model", () => {
    expectIssue(baseRaw({ tts_model: "" }), "tts_model must be a non-blank string");
  });

  it("rejects an empty tts_speaker", () => {
    expectIssue(baseRaw({ tts_speaker: "   " }), "tts_speaker must be a non-blank string");
  });

  it("accepts a non-ASCII tts_speaker verbatim — voice ids are opaque strings", () => {
    const out = validateEndpoints(FILE, baseRaw({ tts_speaker: "ムラサメ" }));
    expect(out.tts_speaker).toBe("ムラサメ");
  });

  it("omits stt_model / tts_model / tts_speaker when unset", () => {
    const out = validateEndpoints(FILE, baseRaw());
    expect(out.stt_model).toBeUndefined();
    expect(out.tts_model).toBeUndefined();
    expect(out.tts_speaker).toBeUndefined();
  });
});

describe("validateEndpoints — tts_default_voices", () => {
  it("carries the per-language default voices through", () => {
    const voices = {
      en: { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" },
      ja: { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" },
      ko: { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" },
    };
    const out = validateEndpoints(FILE, baseRaw({ tts_default_voices: voices }));
    expect(out.tts_default_voices).toEqual(voices);
  });

  const EN = { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" };
  const JA = { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" };
  const KO = { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" };

  it.each<[string, unknown, string]>([
    ["a missing language", { en: EN, ja: JA }, "tts_default_voices.ko must be an object"],
    [
      "an unknown language key",
      { en: EN, ja: JA, ko: KO, fr: EN },
      'tts_default_voices key must be one of en, ja, ko (got: "fr")',
    ],
    [
      "a non-object entry",
      { en: EN, ja: JA, ko: "Sylvia" },
      'tts_default_voices.ko must be an object (got: "Sylvia")',
    ],
    [
      "a blank id",
      { en: EN, ja: { ...JA, id: " " }, ko: KO },
      'tts_default_voices.ja.id must be a non-blank string (got: " ")',
    ],
    [
      "a blank name",
      { en: { ...EN, name: "" }, ja: JA, ko: KO },
      'tts_default_voices.en.name must be a non-blank string (got: "")',
    ],
  ])("rejects a voices object with %s", (_, voices, fragment) => {
    expectIssue(baseRaw({ tts_default_voices: voices }), fragment);
  });
});

describe("validateEndpoints — tts_max_inflight / context window", () => {
  it("rejects a non-integer tts_max_inflight", () => {
    expectIssue(baseRaw({ tts_max_inflight: 1.5 }), "tts_max_inflight must be an integer >= 1");
  });

  it("rejects tts_max_inflight below 1", () => {
    expectIssue(baseRaw({ tts_max_inflight: 0 }), "tts_max_inflight must be an integer >= 1");
  });

  it("rejects a non-finite chat_model_context_window", () => {
    expectIssue(
      baseRaw({ chat_model_context_window: Number.NaN }),
      "chat_model_context_window must be a finite number > 0",
    );
  });

  it("rejects a non-positive chat_model_context_window", () => {
    expectIssue(
      baseRaw({ chat_model_context_window: 0 }),
      "chat_model_context_window must be a finite number > 0",
    );
  });
});
