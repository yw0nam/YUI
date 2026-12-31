/**
 * tts-synth.test.ts — createTtsProvider binds the adapter call to the live endpoints' provider and
 * the active speaker id.
 */

import { describe, expect, it, vi } from "vitest";
import type { EndpointsConfig, VoiceSchema } from "../../../contract";
import { TTS_ADAPTERS } from "../tts-providers/tts-adapters";
import { createTtsProvider } from "./tts-synth";

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const BASE_URL = "http://localhost:8092";

function okResponse(buf: ArrayBuffer): Response {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => buf,
  } as unknown as Response;
}

describe("createTtsProvider", () => {
  const endpoints = (overrides: Partial<EndpointsConfig> = {}): EndpointsConfig => ({
    chat_base_url: "http://localhost:8643/v1",
    stt_base_url: "http://localhost:5517",
    tts_base_url: BASE_URL,
    tts_model: "irodori-tts",
    ...overrides,
  });

  it("isReady requires both tts_base_url and an active speaker id", () => {
    const build = (eps: EndpointsConfig, speakerId: string) =>
      createTtsProvider({
        getEndpoints: () => eps,
        getActiveSpeaker: () => ({ id: speakerId, ref_url: "" }),
        getServerVoiceSchema: () => undefined,
        selectFetch: async () => undefined,
      });

    expect(build(endpoints({ tts_base_url: "" }), "ナツメ").isReady()).toBe(false);
    expect(build(endpoints(), "").isReady()).toBe(false);
    expect(build(endpoints(), "ナツメ").isReady()).toBe(true);
  });

  it("isReady holds for fish once tts_base_url and a speaker id are set", () => {
    const provider = createTtsProvider({
      getEndpoints: () => endpoints({ tts_provider: "fish" }),
      getActiveSpeaker: () => ({ id: "abc123", ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => undefined,
    });
    expect(provider.isReady()).toBe(true);
  });

  it("paramsKey joins the provider, tts_base_url, tts_model and the active speaker id", () => {
    let eps = endpoints();
    let speakerId = "ナツメ";
    const provider = createTtsProvider({
      getEndpoints: () => eps,
      getActiveSpeaker: () => ({ id: speakerId, ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => undefined,
    });

    expect(provider.paramsKey()).toBe(
      'irodori::http://localhost:8092::irodori-tts::ナツメ::{"speed":1,"num_steps":40}',
    );

    speakerId = "ムラサメ";
    expect(provider.paramsKey()).toBe(
      'irodori::http://localhost:8092::irodori-tts::ムラサメ::{"speed":1,"num_steps":40}',
    );

    eps = endpoints({ tts_model: "other" });
    expect(provider.paramsKey()).toBe(
      'irodori::http://localhost:8092::other::ムラサメ::{"speed":1,"num_steps":40}',
    );

    eps = endpoints({ tts_model: "other", tts_provider: "openai" });
    expect(provider.paramsKey()).toBe(
      'openai::http://localhost:8092::other::ムラサメ::{"speed":1}',
    );
  });

  it("synth speaks the provider the live endpoints select", async () => {
    let eps = endpoints();
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const provider = createTtsProvider({
      getEndpoints: () => eps,
      getActiveSpeaker: () => ({ id: "coral", ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });

    await provider.synth("hi", undefined, { voice: { style_caption: "囁くように。" } });
    eps = endpoints({ tts_provider: "openai", tts_model: "gpt-4o-mini-tts" });
    await provider.synth("hi", undefined, { voice: { instructions: "囁くように。" } });

    const [irodori, openai] = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
    expect(irodori.irodori).toEqual({ num_steps: 40, style_caption: "囁くように。" });
    expect(openai).toMatchObject({ model: "gpt-4o-mini-tts", instructions: "囁くように。" });
    expect("irodori" in openai).toBe(false);
  });

  it("synth resolves fetch via selectFetch and posts model + the active speaker as voice", async () => {
    const buf = new ArrayBuffer(4);
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(buf));
    const provider = createTtsProvider({
      getEndpoints: () => endpoints(),
      getActiveSpeaker: () => ({ id: "ナツメ", ref_url: "asset://x/clip.wav" }),
      getServerVoiceSchema: () => undefined,
      getApiKey: async () => "sk-live",
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });

    const out = await provider.synth("hi");

    expect(out).toBe(buf);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8092/v1/audio/speech");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ input: "hi", model: "irodori-tts", voice: "ナツメ" });
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-live");
  });

  it("synth sends the values stored when it was called, not those stored when fetch resolves", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    let stored = { irodori: { speed: 1.2 } };
    let releaseFetch: (impl: typeof fetch) => void = () => {};
    const provider = createTtsProvider({
      getEndpoints: () => endpoints(),
      getActiveSpeaker: () => ({ id: "ナツメ", ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      getTtsParams: () => stored,
      selectFetch: () =>
        new Promise<typeof fetch | undefined>((resolve) => {
          releaseFetch = (impl) => resolve(impl);
        }),
    });

    const pending = provider.synth("hi");
    stored = { irodori: { speed: 1.5 } };
    releaseFetch(fetchMock as unknown as typeof fetch);
    await pending;

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.speed).toBe(1.2);
  });

  it("threads a per-call style caption through to the request body", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const provider = createTtsProvider({
      getEndpoints: () => endpoints(),
      getActiveSpeaker: () => ({ id: "ナツメ", ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });

    await provider.synth("hi", undefined, { voice: { style_caption: "囁くような小さな声で。" } });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.irodori).toEqual({ num_steps: 40, style_caption: "囁くような小さな声で。" });
    expect(body.input).toBe("hi");
  });

  it("threads the window's server-discovered voice schema into the request", async () => {
    const schema: VoiceSchema = {
      type: "object",
      properties: {
        style: {
          type: "string",
          enum: ["Neutral", "Happy"],
          description:
            "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
        },
      },
      required: ["style"],
      additionalProperties: false,
    };
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const provider = createTtsProvider({
      getEndpoints: () =>
        endpoints({
          tts_provider: "style-bert-vits2",
          tts_base_url: "http://localhost:5000",
          tts_model: "VoiceModel",
        }),
      getActiveSpeaker: () => ({ id: "Rei", ref_url: "" }),
      getServerVoiceSchema: () => schema,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });
    // voice_spec_id is a hash of the schema, so it comes from the adapter here.
    const spec = TTS_ADAPTERS["style-bert-vits2"].voiceSpec({
      model: "VoiceModel",
      serverVoiceSchema: schema,
    });

    await provider.synth("hi", undefined, {
      voice: { style: "Happy" },
      voice_spec_id: spec?.id,
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:5000/voice?text=hi&model_name=VoiceModel&speaker_name=Rei&style=Happy&style_weight=1&length=1",
    );
  });

  it("surfaces the server's error message out of synth", async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: false,
          status: 400,
          json: async () => ({ error: { message: "Unknown voice 'nope'" } }),
        }) as unknown as Response,
    );
    const provider = createTtsProvider({
      getEndpoints: () => endpoints(),
      getActiveSpeaker: () => ({ id: "nope", ref_url: "" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });

    await expect(provider.synth("hi")).rejects.toThrow(/Unknown voice 'nope'/);
  });
});
