/** The adapter table: each provider's public voice and health operations over a fake fetch. */

import { describe, expect, it, vi } from "vitest";
import { TTS_ADAPTERS } from "./tts-adapters";

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

describe("TTS_ADAPTERS", () => {
  it("lists Style-Bert-VITS2 speakers by model folder on Unix and Windows servers", async () => {
    const adapter = TTS_ADAPTERS["style-bert-vits2"];
    const fetchMock = vi.fn<FetchFn>(async () =>
      Response.json({
        "0": { config_path: "D:\\voices\\F2\\config.json", spk2id: { Hana: 0, Kai: 1 } },
        "1": { config_path: "voices/jvnv-F1-jp/config.json", spk2id: { Rei: 0 } },
      }),
    );
    const conn = {
      baseUrl: "http://localhost:5000/",
      getApiKey: async () => "k",
      fetch: fetchMock as typeof fetch,
    };
    await expect(adapter.listVoices(conn)).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "Rei" }],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:5000/models/info",
      expect.objectContaining({ headers: { Authorization: "Bearer k" } }),
    );
    await expect(adapter.listVoices({ ...conn, model: "F2" })).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "Hana" }, { id: "Kai" }],
    });
    await expect(adapter.listVoices({ ...conn, model: "0" })).resolves.toEqual({
      kind: "ok",
      voices: [],
    });
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await expect(adapter.listVoices(conn)).resolves.toEqual({ kind: "unreachable" });
    fetchMock.mockResolvedValueOnce(
      Response.json({ "1": { config_path: "jvnv-F1-jp/config.json", spk2id: null } }),
    );
    await expect(adapter.listVoices(conn)).resolves.toEqual({ kind: "malformed" });
  });

  it("derives the Style-Bert-VITS2 style enum from the selected model's style2id", async () => {
    const adapter = TTS_ADAPTERS["style-bert-vits2"];
    const fetchMock = vi.fn<FetchFn>(async () =>
      Response.json({
        "0": {
          config_path: "voices/A/config.json",
          spk2id: { Rei: 0 },
          style2id: { Neutral: 0, ささやき: 2, Happy: 1, " Lower ": 3, alpha: 4 },
        },
        "1": {
          config_path: "voices/B/config.json",
          spk2id: { Hana: 0 },
          style2id: { Sad: 0, Joy: 1 },
        },
        "2": {
          config_path: "voices/C/config.json",
          spk2id: { Mio: 0 },
          style2id: { Neutral: 0 },
        },
      }),
    );
    const conn = {
      baseUrl: "http://localhost:5000/",
      fetch: fetchMock as typeof fetch,
    };
    await expect(adapter.listVoices({ ...conn, model: "A" })).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "Rei" }],
      voiceSchema: {
        type: "object",
        properties: {
          style: {
            type: "string",
            enum: [" Lower ", "Happy", "Neutral", "alpha", "ささやき"],
            description:
              "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
          },
        },
        required: ["style"],
        additionalProperties: false,
      },
    });
    await expect(adapter.listVoices({ ...conn, model: "B" })).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "Hana" }],
      voiceSchema: {
        type: "object",
        properties: {
          style: {
            type: "string",
            enum: ["Joy", "Sad"],
            description:
              "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
          },
        },
        required: ["style"],
        additionalProperties: false,
      },
    });
    await expect(adapter.listVoices({ ...conn, model: "C" })).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "Mio" }],
      voiceSchema: {
        type: "object",
        properties: {
          style: {
            type: "string",
            enum: ["Neutral"],
            description:
              "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
          },
        },
        required: ["style"],
        additionalProperties: false,
      },
    });
    for (const style2id of [undefined, null, {}, []]) {
      fetchMock.mockResolvedValueOnce(
        Response.json({
          "0": {
            config_path: "voices/A/config.json",
            spk2id: { Rei: 0 },
            ...(style2id === undefined ? {} : { style2id }),
          },
        }),
      );
      await expect(adapter.listVoices({ ...conn, model: "A" })).resolves.toEqual({
        kind: "ok",
        voices: [{ id: "Rei" }],
      });
    }
  });

  it("registers a Base reference with the supplied consent recording and transcript", async () => {
    const adapter = TTS_ADAPTERS["qwen3-tts"];
    const fetchMock = vi.fn<FetchFn>(async (url) =>
      url.endsWith(".wav")
        ? new Response("clip", { headers: { "Content-Type": "audio/wav" } })
        : Response.json({ success: true, voice: { id: "reader" } }),
    );
    const target = {
      baseUrl: "http://localhost:8091/",
      id: "reader",
      refUrl: "https://assets.test/clip.wav",
      getApiKey: async () => "k",
      fetch: fetchMock as typeof fetch,
    };
    await expect(adapter.upsertVoice?.(target)).rejects.toThrow(
      "A consent recording ID is required",
    );
    await expect(adapter.upsertVoice?.({ ...target, consent: "  \t " })).rejects.toThrow(
      "A consent recording ID is required",
    );
    expect(fetchMock.mock.calls).toEqual([]);
    await expect(
      adapter.upsertVoice?.({
        ...target,
        consent: "  consent-for-読者  ",
        refText: "Good evening.",
      }),
    ).resolves.toBe("reader");
    const [url, init] = fetchMock.mock.calls[1];
    const form = init.body as FormData;
    const file = form.get("audio_sample") as File;
    expect([
      url,
      init.method,
      init.headers,
      [...form.keys()],
      file.name,
      file.type,
      await file.text(),
      form.get("name"),
      form.get("consent"),
      form.get("ref_text"),
    ]).toEqual([
      "http://localhost:8091/v1/audio/voices",
      "POST",
      { Authorization: "Bearer k" },
      ["audio_sample", "name", "consent", "ref_text"],
      "voice.wav",
      "audio/wav",
      "clip",
      "reader",
      "  consent-for-読者  ",
      "Good evening.",
    ]);
  });

  it("preserves the server's refusal message on a failed upload", async () => {
    const adapter = TTS_ADAPTERS["qwen3-tts"];
    const fetchMock = vi.fn<FetchFn>(async (url) =>
      url.endsWith(".wav")
        ? new Response("clip", { headers: { "Content-Type": "audio/wav" } })
        : Response.json({ error: { message: "Reference is too short." } }, { status: 400 }),
    );

    await expect(
      adapter.upsertVoice?.({
        baseUrl: "http://localhost:8091",
        id: "reader",
        consent: "consent-for-reader",
        refUrl: "https://assets.test/clip.wav",
        fetch: fetchMock as typeof fetch,
      }),
    ).rejects.toMatchObject({ serverMessage: "Reference is too short." });
  });

  it("lists only uploaded Base references and distinguishes a failed list from an empty registry", async () => {
    const adapter = TTS_ADAPTERS["qwen3-tts"];
    const fetchMock = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(
        Response.json({
          voices: ["default", "reader"],
          uploaded_voices: [{ id: "reader", name: "Reader" }],
        }),
      )
      .mockRejectedValueOnce(new TypeError("offline"));
    const conn = { baseUrl: "http://localhost:8091/", fetch: fetchMock as typeof fetch };
    await expect(adapter.listVoices(conn)).resolves.toEqual({
      kind: "ok",
      voices: [{ id: "reader", label: "Reader" }],
    });
    await expect(adapter.listVoices(conn)).resolves.toEqual({ kind: "unreachable" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:8091/v1/audio/voices",
      "http://localhost:8091/v1/audio/voices",
    ]);
  });

  it("deletes a Base reference at its endpoint with the configured bearer key", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => Response.json({ success: true }));
    await TTS_ADAPTERS["qwen3-tts"].removeVoice?.({
      baseUrl: "http://localhost:8091/",
      id: "reader",
      fetch: fetchMock as typeof fetch,
      getApiKey: async () => "k",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8091/v1/audio/voices/reader",
      expect.objectContaining({ method: "DELETE", headers: { Authorization: "Bearer k" } }),
    );
  });

  it("lists the Irodori server's voices", async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () =>
        new Response(JSON.stringify({ data: [{ id: "a" }, { id: "b" }] }), { status: 200 }),
    );

    await expect(
      TTS_ADAPTERS.irodori.listVoices({
        baseUrl: "http://localhost:8088",
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ kind: "ok", voices: [{ id: "a" }, { id: "b" }] });
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "http://localhost:8088/v1/audio/voices",
    ]);
  });

  it.each([
    ["openai", "https://api.openai.com", false],
    ["openai", "https://api.openai.com/v1", false],
    ["openai", "http://127.0.0.1:12393", true],
    ["fish", "https://api.fish.audio", true],
    ["irodori", "http://localhost:8088", false],
  ] as const)("%s at %s takes a pasted voice id: %s", (provider, baseUrl, expected) => {
    expect(TTS_ADAPTERS[provider].takesPastedVoiceId(baseUrl)).toBe(expected);
  });

  it("lists no voices for a custom OpenAI-compatible URL", async () => {
    await expect(
      TTS_ADAPTERS.openai.listVoices({ baseUrl: "http://127.0.0.1:12393" }),
    ).resolves.toEqual({ kind: "ok", voices: [] });
  });

  it("checks the OpenAI server through its model list", async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
    );

    await expect(
      TTS_ADAPTERS.openai.checkHealth?.({
        baseUrl: "https://api.openai.com",
        apiKey: "k",
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ kind: "ok" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/models");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });
});
