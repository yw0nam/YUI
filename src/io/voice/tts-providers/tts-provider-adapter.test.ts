/**
 * tts-provider-adapter.test.ts — the shared synthesis HTTP path and each provider's request shape.
 *
 * TTS_ADAPTERS.<provider>.synthesize({ baseUrl, fetch?, model?, voice?, params?, getApiKey? }, input, signal?, call?) → ArrayBuffer.
 * The call's voice is gated against the adapter's own schema, then the provider shapes the request.
 * Irodori and OpenAI POST {tts_base_url}/v1/audio/speech with
 * { input, response_format:"wav", model?, voice?, speed? }: Irodori prefixes the voice's tags onto
 * `input` and sends `irodori.caption`; OpenAI sends the voice's `instructions`. Fish
 * POSTs {tts_base_url}/v1/tts with the model as a header and
 * { text, reference_id?, format:"wav", prosody?, temperature?, top_p? }, the voice's direction in
 * brackets ahead of `text`. A parameter key is written only when the caller passes it.
 * On non-2xx, throws an Error including status + (when JSON) error.message. On success, response.arrayBuffer().
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TtsProviderName, VoiceSchema } from "../../../contract";
import framesRaw from "../../../contract/websocket-frames.json?raw";
import { TTS_ADAPTERS } from "./tts-adapters";
import {
  type SpeechRequest,
  TTS_SYNTH_TIMEOUT_MS,
  TtsProviderAdapter,
  type TtsSynthCallOptions,
  type TtsSynthesisTarget,
  TtsUnreachableError,
} from "./tts-provider-adapter";

function synthFor({ provider, ...target }: TtsSynthesisTarget & { provider: TtsProviderName }) {
  return (input: string, signal?: AbortSignal, call?: TtsSynthCallOptions) =>
    TTS_ADAPTERS[provider].synthesize(target, input, signal, call);
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const BASE_URL = "http://localhost:8092";

function okResponse(buf: ArrayBuffer): Response {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => buf,
  } as unknown as Response;
}

describe("Style-Bert-VITS2", () => {
  const adapter = TTS_ADAPTERS["style-bert-vits2"];

  it("posts the named model, speaker and tuning in the query without cue direction", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response(new Uint8Array([7])));
    expect(adapter.voiceSpec({ model: "My model" })).toBeNull();
    const output = await adapter.synthesize(
      {
        baseUrl: "http://localhost:5000/",
        model: "My model",
        voice: "A & B",
        params: { style_weight: 1.5, length: 0.9 },
        getApiKey: async () => "k",
        fetch: fetchMock as typeof fetch,
      },
      "Hi? 你好",
      undefined,
      { voice: { style: "Happy" } },
    );
    expect(new Uint8Array(output)).toEqual(new Uint8Array([7]));
    const [url, init] = fetchMock.mock.calls[0];
    expect([url, init.method, init.headers, init.body]).toEqual([
      "http://localhost:5000/voice?text=Hi%3F+%E4%BD%A0%E5%A5%BD&model_name=My+model&speaker_name=A+%26+B&style_weight=1.5&length=0.9",
      "POST",
      { Authorization: "Bearer k" },
      undefined,
    ]);
  });

  it("uses the default model and sends a sentence once even at the server's length limit", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      Response.json(
        { detail: [{ type: "string_too_long", loc: ["query", "text"], ctx: { max_length: 2 } }] },
        { status: 422 },
      ),
    );
    await expect(
      adapter.synthesize({ baseUrl: "http://local", fetch: fetchMock as typeof fetch }, "Long"),
    ).rejects.toThrow("HTTP 422");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://local/voice?text=Long&model_name=jvnv-F1-jp&style_weight=1&length=1",
    ]);
  });

  const styleSchema = (...styles: string[]): VoiceSchema => ({
    type: "object",
    properties: {
      style: {
        type: "string",
        enum: styles,
        description:
          "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
      },
    },
    required: ["style"],
    additionalProperties: false,
  });

  it("sends the discovered style query parameter when the voice_spec_id matches", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response(new Uint8Array([7])));
    const serverVoiceSchema = styleSchema("Neutral", "Happy");
    const spec = adapter.voiceSpec({ model: "My model", serverVoiceSchema });
    await adapter.synthesize(
      {
        baseUrl: "http://localhost:5000/",
        model: "My model",
        voice: "A & B",
        params: { style_weight: 1.5, length: 0.9 },
        serverVoiceSchema,
        fetch: fetchMock as typeof fetch,
      },
      "Hi? 你好",
      undefined,
      { voice: { style: "Happy" }, voice_spec_id: spec?.id },
    );

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:5000/voice?text=Hi%3F+%E4%BD%A0%E5%A5%BD&model_name=My+model&speaker_name=A+%26+B&style=Happy&style_weight=1.5&length=0.9",
    );
    expect(spec?.schema).toEqual(serverVoiceSchema);
  });

  it("drops the whole voice when voice_spec_id is stale even if the style is still in the new enum", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response(new Uint8Array([7])));
    const oldSchema = styleSchema("Neutral", "Happy");
    const newSchema = styleSchema("Neutral", "Happy", "Excited");
    const oldSpec = adapter.voiceSpec({ model: "VoiceModel", serverVoiceSchema: oldSchema });
    const newSpec = adapter.voiceSpec({ model: "VoiceModel", serverVoiceSchema: newSchema });
    const target = {
      baseUrl: "http://localhost:5000/",
      model: "VoiceModel",
      voice: "Rei",
      serverVoiceSchema: newSchema,
      fetch: fetchMock as typeof fetch,
    };

    await adapter.synthesize(target, "Hi", undefined, {
      voice: { style: "Happy" },
      voice_spec_id: oldSpec?.id,
    });
    await adapter.synthesize(target, "Hi", undefined, {
      voice: { style: "Happy" },
      voice_spec_id: newSpec?.id,
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:5000/voice?text=Hi&model_name=VoiceModel&speaker_name=Rei&style_weight=1&length=1",
      "http://localhost:5000/voice?text=Hi&model_name=VoiceModel&speaker_name=Rei&style=Happy&style_weight=1&length=1",
    ]);
  });
});

describe("Qwen3-TTS Base", () => {
  it("synthesizes with the selected reference and speed and declares no cue direction", async () => {
    const adapter = TTS_ADAPTERS["qwen3-tts"];
    const fetchMock = vi.fn<FetchFn>(async () => new Response(new Uint8Array([7])));
    const model = "Qwen/Qwen3-TTS-12Hz-0.6B-Base";
    expect(adapter.voiceSpec({ model })).toBeNull();
    expect(adapter.effectiveParams({ speed: 5 })).toEqual({ speed: 1 });
    const output = await adapter.synthesize(
      {
        baseUrl: `${BASE_URL}/`,
        model,
        voice: "reader",
        params: { speed: 1.25 },
        getApiKey: async () => "k",
        fetch: fetchMock as typeof fetch,
      },
      "Read this.",
      undefined,
      { voice: { instructions: "Whisper" } },
    );
    expect(new Uint8Array(output)).toEqual(new Uint8Array([7]));
    const [url, init] = fetchMock.mock.calls[0];
    expect([url, init.method, init.headers, JSON.parse(init.body as string)]).toEqual([
      "http://localhost:8092/v1/audio/speech",
      "POST",
      { "Content-Type": "application/json", Authorization: "Bearer k" },
      {
        input: "Read this.",
        model,
        voice: "reader",
        task_type: "Base",
        response_format: "wav",
        speed: 1.25,
      },
    ]);
  });
});

describe("TtsProviderAdapter.synthesize", () => {
  it("POSTs to {tts_base_url}/v1/audio/speech with input + response_format:wav", async () => {
    const buf = new ArrayBuffer(8);
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(buf));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });

    const out = await synth("Hello there.");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8092/v1/audio/speech");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ input: "Hello there.", response_format: "wav" });
    expect(out).toBe(buf);
  });

  it("includes model/voice when configured, omits them otherwise", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      model: "irodori-tts",
      voice: "ナツメ",
    });
    await synth("Hi.");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.model).toBe("irodori-tts");
    expect(body.voice).toBe("ナツメ");
  });

  it("omits model/voice keys entirely when not configured", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    await synth("Hi.");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect("model" in body).toBe(false);
    expect("voice" in body).toBe(false);
  });

  it("adds irodori.caption only when the voice carries a caption", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    await synth("Hi.", undefined, { voice: { caption: "落ち着いた低めの声で。" } });
    await synth("Hi.");
    await synth("Hi.", undefined, { voice: { tags: ["😆"] } });

    const [withCaption, ...plain] = fetchMock.mock.calls.map((call) =>
      JSON.parse(call[1].body as string),
    );
    expect(withCaption.irodori).toEqual({ caption: "落ち着いた低めの声で。" });
    for (const body of plain) expect("irodori" in body).toBe(false);
  });

  it("prefixes the voice's tags onto the Irodori input", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    await synth("やったー！", undefined, { voice: { tags: ["😆", "😆"] } });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.input).toBe("😆😆 やったー！");
  });

  // The emoji voice tag rides inline in the spoken text — nothing may strip or relocate it.
  it("passes an emoji-prefixed input through to `input` untouched", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    await synth("😆😆 やったー！");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.input).toBe("😆😆 やったー！");
  });

  it("throws on non-2xx with status + parsed error.message (JSON error body)", async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: false,
          status: 400,
          json: async () => ({ error: { message: "Unknown model 'bogus'" } }),
        }) as unknown as Response,
    );
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(synth("x")).rejects.toThrow(/400/);
    await expect(synth("x")).rejects.toThrow(/Unknown model 'bogus'/);
  });

  it("throws with status even when error body is not JSON", async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: false,
          status: 503,
          json: async () => {
            throw new Error("not json");
          },
        }) as unknown as Response,
    );
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    await expect(synth("x")).rejects.toThrow(/503/);
  });

  it.each([
    [
      "a fetch that rejects",
      true,
      async () => {
        throw new TypeError("error sending request");
      },
      false,
    ],
    [
      "a caller abort",
      false,
      async () => {
        throw new DOMException("Aborted", "AbortError");
      },
      true,
    ],
    [
      "an HTTP 500",
      false,
      async () => ({ ok: false, status: 500, json: async () => ({}) }) as unknown as Response,
      false,
    ],
  ])("a TTS request ending in %s throws TtsUnreachableError: %s", async (_l, unreachable, impl, aborted) => {
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: vi.fn<FetchFn>(impl) as unknown as typeof fetch,
    });
    const ac = new AbortController();
    if (aborted) ac.abort();

    const err = await synth("hi", ac.signal).catch((e: unknown) => e);

    expect(err instanceof TtsUnreachableError).toBe(unreachable);
  });

  it("propagates the caller's abort to the request signal", async () => {
    const fetchMock = vi.fn<FetchFn>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const abortWith = () =>
            reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
          if (init.signal?.aborted) abortWith();
          else init.signal?.addEventListener("abort", abortWith);
        }),
    );
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    const ac = new AbortController();
    const pending = synth("hi", ac.signal);
    ac.abort();
    await expect(pending).rejects.toThrow(DOMException);
    const init = fetchMock.mock.calls[0][1];
    expect(init.signal?.aborted).toBe(true);
  });

  describe("per-request deadline", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("aborts a hung request once TTS_SYNTH_TIMEOUT_MS elapses", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError")),
            );
          }),
      );
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toThrow("TimeoutError: TTS request timed out");
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
    });

    it("a request that answers after 10 s still resolves", async () => {
      vi.useFakeTimers();
      const buf = new ArrayBuffer(4);
      const fetchMock = vi.fn<FetchFn>(
        (_url, init) =>
          new Promise((resolve, reject) => {
            setTimeout(() => resolve(okResponse(buf)), 10_010);
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError")),
            );
          }),
      );
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const assertion = expect(synth("hi")).resolves.toBe(buf);
      await vi.advanceTimersByTimeAsync(10_010);
      await assertion;
    });

    it("does not fire the deadline when the request settles first", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      await expect(synth("hi")).resolves.toBeInstanceOf(ArrayBuffer);
      // No pending timer should remain once the request has already settled.
      expect(vi.getTimerCount()).toBe(0);
    });

    // Mirrors tauri-plugin-cors-fetch, which ignores signal.reason and rejects with this bare string.
    it("rejects with the deadline reason when the transport rejects with its own cancel error", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            if (init.signal?.aborted) reject("User cancelled the request");
            else init.signal?.addEventListener("abort", () => reject("User cancelled the request"));
          }),
      );
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toThrow(
        new TtsUnreachableError("TimeoutError: TTS request timed out"),
      );
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
      await expect(pending).rejects.toBeInstanceOf(TtsUnreachableError);
    });

    it("reports a caller abort as the caller's abort, not a timeout", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            if (init.signal?.aborted) reject("User cancelled the request");
            else init.signal?.addEventListener("abort", () => reject("User cancelled the request"));
          }),
      );
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const controller = new AbortController();
      const pending = synth("hi", controller.signal);
      const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
      controller.abort();
      await assertion;
    });

    it("keeps the HTTP status when the deadline fires while reading an error body", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(async (_url, init) => {
        return {
          ok: false,
          status: 500,
          headers: new Headers(),
          json: () =>
            new Promise((_resolve, reject) => {
              init.signal?.addEventListener("abort", () => reject("User cancelled the request"));
            }),
        } as unknown as Response;
      });
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toThrow("TTS request failed (HTTP 500)");
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
    });

    it("rejects with the deadline reason when the deadline fires while reading the audio body", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(async (_url, init) => {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          arrayBuffer: () =>
            new Promise<ArrayBuffer>((_resolve, reject) => {
              init.signal?.addEventListener("abort", () => reject("User cancelled the request"));
            }),
        } as unknown as Response;
      });
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toMatchObject({
        name: "TimeoutError",
        message: "TTS request timed out",
      });
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
    });

    it("rejects with the deadline reason when the audio body never settles and the transport ignores the abort", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(async () => {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          arrayBuffer: () => new Promise<ArrayBuffer>(() => {}),
        } as unknown as Response;
      });
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toMatchObject({
        name: "TimeoutError",
        message: "TTS request timed out",
      });
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
    });

    it("rejects with the HTTP error when the error body never settles and the transport ignores the abort", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<FetchFn>(async () => {
        return {
          ok: false,
          status: 500,
          headers: new Headers(),
          json: () => new Promise(() => {}),
        } as unknown as Response;
      });
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });

      const pending = synth("hi");
      const assertion = expect(pending).rejects.toThrow("TTS request failed (HTTP 500)");
      await vi.advanceTimersByTimeAsync(TTS_SYNTH_TIMEOUT_MS + 10);
      await assertion;
    });
  });

  it("adds Authorization: Bearer when getApiKey resolves a key, keeping Content-Type", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(2)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "sk-tts",
    });
    await synth("hi");
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-tts");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("omits Authorization when getApiKey is absent, empty, or whitespace", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(2)));
    for (const getApiKey of [undefined, async () => "", async () => "   "]) {
      const synth = synthFor({
        provider: "irodori",
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
        getApiKey,
      });
      await synth("hi");
    }
    for (const call of fetchMock.mock.calls) {
      expect("Authorization" in (call[1].headers as object)).toBe(false);
    }
  });
});

describe("TtsProviderAdapter.synthesize — openai", () => {
  const openaiSynth = (fetchMock: ReturnType<typeof vi.fn<FetchFn>>) =>
    synthFor({
      provider: "openai",
      baseUrl: "https://api.openai.com",
      fetch: fetchMock as unknown as typeof fetch,
      model: "gpt-4o-mini-tts",
      voice: "coral",
      getApiKey: async () => "sk-openai",
    });

  it("sends the voice's instructions with the plain input", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    await openaiSynth(fetchMock)("やったー！", undefined, {
      voice: { instructions: "明るく弾んだ声で。" },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/speech");
    expect(JSON.parse(init.body as string)).toEqual({
      input: "やったー！",
      response_format: "wav",
      model: "gpt-4o-mini-tts",
      voice: "coral",
      instructions: "明るく弾んだ声で。",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-openai");
  });

  it("omits instructions when the sentence carries no direction", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    await openaiSynth(fetchMock)("plain");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({
      input: "plain",
      response_format: "wav",
      model: "gpt-4o-mini-tts",
      voice: "coral",
    });
  });
});

describe("TtsProviderAdapter.synthesize — fish", () => {
  const fishSynth = (
    fetchMock: ReturnType<typeof vi.fn<FetchFn>>,
    overrides: Partial<TtsSynthesisTarget> = {},
  ) =>
    synthFor({
      provider: "fish",
      baseUrl: "https://api.fish.audio",
      fetch: fetchMock as unknown as typeof fetch,
      model: "s2.1-pro-free",
      voice: "abc123",
      getApiKey: async () => "fish-key",
      ...overrides,
    });

  it("POSTs {baseUrl}/v1/tts with the model header and the text/reference_id/format body", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    await fishSynth(fetchMock)("やったー！", undefined, {
      voice: { direction: "明るく弾んだ声で。" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.fish.audio/v1/tts");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.model).toBe("s2.1-pro-free");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).toBe("Bearer fish-key");
    expect(JSON.parse(init.body as string)).toEqual({
      text: "[明るく弾んだ声で。] やったー！",
      reference_id: "abc123",
      format: "wav",
    });
  });

  it("wraps the voice's direction into the text and leaves a plain call alone", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = fishSynth(fetchMock);
    await synth("a", undefined, { voice: { direction: "👂" } });
    await synth("b");
    await synth("c", undefined, { voice: {} });

    const texts = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string).text);
    expect(texts).toEqual(["[👂] a", "b", "c"]);
  });

  it("omits reference_id when no voice is set", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    await fishSynth(fetchMock, { voice: undefined })("hi");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({ text: "hi", format: "wav" });
  });

  it("omits the model header when no model is set", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    await fishSynth(fetchMock, { model: undefined })("hi");
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect("model" in headers).toBe(false);
  });
});

describe("TtsProviderAdapter.synthesize — tts_params", () => {
  it.each([
    [
      "irodori",
      { baseUrl: "http://localhost:8092", model: "irodori-tts", voice: "ナツメ" },
      { speed: 1.2, num_steps: 20 },
      { voice: { caption: "落ち着いた低めの声で。" } },
      {
        input: "Hi.",
        response_format: "wav",
        model: "irodori-tts",
        voice: "ナツメ",
        speed: 1.2,
        irodori: { num_steps: 20, caption: "落ち着いた低めの声で。" },
      },
    ],
    [
      "fish",
      { baseUrl: "https://api.fish.audio", model: "s2.1-pro-free", voice: "abc123" },
      { speed: 0.8, temperature: 0.7, top_p: 0.5 },
      undefined,
      {
        text: "Hi.",
        reference_id: "abc123",
        format: "wav",
        prosody: { speed: 0.8 },
        temperature: 0.7,
        top_p: 0.5,
      },
    ],
    [
      "openai",
      { baseUrl: "https://api.openai.com", model: "gpt-4o-mini-tts", voice: "coral" },
      { speed: 1.3 },
      undefined,
      {
        input: "Hi.",
        response_format: "wav",
        model: "gpt-4o-mini-tts",
        voice: "coral",
        speed: 1.3,
      },
    ],
  ] as const)("%s sends every parameter in its vendor fields", async (provider, target, params, call, body) => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider,
      fetch: fetchMock as unknown as typeof fetch,
      ...target,
      params,
    });

    await synth("Hi.", undefined, call);

    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual(body);
  });
});

describe("TtsProviderAdapter.voiceSpec", () => {
  it.each([
    [
      "irodori",
      {},
      {
        type: "object",
        properties: {
          tags: {
            type: "array",
            description: expect.any(String),
            items: {
              type: "string",
              enum: [
                "👂",
                "😮‍💨",
                "⏸️",
                "🤭",
                "🥵",
                "📢",
                "😏",
                "🥺",
                "🌬️",
                "😮",
                "👅",
                "💋",
                "🫶",
                "😭",
                "😱",
                "😪",
                "⏩",
                "📞",
                "🐢",
                "🥤",
                "🤧",
                "😒",
                "😰",
                "😆",
                "😠",
                "😲",
                "🥱",
                "😖",
                "😟",
                "🫣",
                "🙄",
                "😊",
                "👌",
                "🙏",
                "🥴",
                "🎵",
                "🤐",
                "😌",
                "🤔",
              ],
            },
            maxItems: 4,
          },
          caption: { type: "string", description: expect.any(String), maxLength: 200 },
        },
        required: [],
        additionalProperties: false,
      },
    ],
    [
      "openai",
      { model: "gpt-4o-mini-tts" },
      {
        type: "object",
        properties: {
          instructions: { type: "string", description: expect.any(String), maxLength: 200 },
        },
        required: ["instructions"],
        additionalProperties: false,
      },
    ],
    [
      "fish",
      {},
      {
        type: "object",
        properties: {
          direction: { type: "string", description: expect.any(String), maxLength: 200 },
        },
        required: ["direction"],
        additionalProperties: false,
      },
    ],
  ] as const)("%s declares its voice schema under a hex id", (provider, snapshot, schema) => {
    const spec = TTS_ADAPTERS[provider].voiceSpec(snapshot);

    expect(spec?.schema).toEqual(schema);
    expect(spec?.id).toMatch(/^[0-9a-f]+$/);
  });

  it("gives the same id on every call", () => {
    const first = TTS_ADAPTERS.irodori.voiceSpec({});
    const second = TTS_ADAPTERS.irodori.voiceSpec({});

    expect(first?.id).toBe(second?.id);
  });

  it.each(["tts-1", "tts-1-hd"])("OpenAI declares no voice schema for %s", (model) => {
    expect(TTS_ADAPTERS.openai.voiceSpec({ model })).toBeNull();
  });

  // docs/guide/tts-emotion/irodori.md is the human page for the same tags the adapter declares.
  it("keeps the Irodori docs emoji table equal to the adapter's tags", () => {
    const md = readFileSync(resolve(process.cwd(), "docs/guide/tts-emotion/irodori.md"), "utf8");
    const lines = md.split("\n");
    const start = lines.findIndex((line) => line.startsWith("## Emoji table"));
    const emoji: string[] = [];
    for (let i = start + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("## ")) break;
      if (!line.startsWith("|") || line.startsWith("|---") || line.startsWith("| Emoji")) continue;
      const first = line.split("|")[1]?.trim();
      if (first) emoji.push(first);
    }

    const tags = TTS_ADAPTERS.irodori.voiceSpec({})?.schema.properties.tags;
    if (tags?.type !== "array") throw new Error("narrow");
    expect([...emoji].sort()).toEqual([...tags.items.enum].sort());
  });
});

/** A provider-shaped adapter over one schema: it puts the voice it is handed into the body. */
class ExampleAdapter extends TtsProviderAdapter {
  readonly displayName = "Example";
  readonly defaultUrl = BASE_URL;
  readonly defaultModel = "example";
  private readonly schema: VoiceSchema;

  constructor(schema: VoiceSchema) {
    super();
    this.schema = schema;
  }

  protected voiceSchema(): VoiceSchema {
    return this.schema;
  }

  protected buildRequest(input: string, voice: Record<string, unknown> | undefined): SpeechRequest {
    return { path: "/say", body: { input, ...(voice !== undefined ? { voice } : {}) } };
  }

  async listVoices() {
    return { kind: "ok" as const, voices: [] };
  }
}

// Parsed from the file so a `__proto__` key stays an own key, as a backend reads it.
const VOICE_EXAMPLES = (
  JSON.parse(framesRaw) as {
    voice_examples: { schema: VoiceSchema; accept: unknown[]; reject: unknown[] }[];
  }
).voice_examples;

describe("TtsProviderAdapter.synthesize — voice schema examples", () => {
  const exampleRows = VOICE_EXAMPLES.map((example, index) => [index, example] as const);

  it.each(
    exampleRows,
  )("example %i sends every accepted voice unchanged", async (_index, example) => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const adapter = new ExampleAdapter(example.schema);
    for (const voice of example.accept) {
      fetchMock.mockClear();
      await adapter.synthesize(
        { baseUrl: BASE_URL, fetch: fetchMock as unknown as typeof fetch },
        "Hi.",
        undefined,
        { voice: voice as Record<string, unknown> },
      );
      expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).voice).toEqual(voice);
    }
  });

  it.each(exampleRows)("example %i drops every rejected voice", async (_index, example) => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const adapter = new ExampleAdapter(example.schema);
    for (const voice of example.reject) {
      fetchMock.mockClear();
      await adapter.synthesize(
        { baseUrl: BASE_URL, fetch: fetchMock as unknown as typeof fetch },
        "Hi.",
        undefined,
        { voice: voice as Record<string, unknown> },
      );
      expect("voice" in JSON.parse(fetchMock.mock.calls[0][1].body as string)).toBe(false);
    }
  });
});

describe("TtsProviderAdapter.synthesize — voice gate", () => {
  it.each([
    [
      "irodori",
      { baseUrl: "http://localhost:8092", model: "irodori-tts", voice: "ナツメ" },
      { tags: ["😆", "👂"], caption: "落ち着いた低めの声で。" },
      {
        input: "😆👂 Hi.",
        response_format: "wav",
        model: "irodori-tts",
        voice: "ナツメ",
        irodori: { caption: "落ち着いた低めの声で。" },
      },
    ],
    [
      "openai",
      { baseUrl: "https://api.openai.com", model: "gpt-4o-mini-tts", voice: "coral" },
      { instructions: "Speak warmly." },
      {
        input: "Hi.",
        response_format: "wav",
        model: "gpt-4o-mini-tts",
        voice: "coral",
        instructions: "Speak warmly.",
      },
    ],
    [
      "fish",
      { baseUrl: "https://api.fish.audio", model: "s2.1-pro-free", voice: "abc123" },
      { direction: "Speak [softly] and slow" },
      { text: "[Speak softly and slow] Hi.", reference_id: "abc123", format: "wav" },
    ],
  ] as const)("%s sends a valid voice in its own field", async (provider, target, voice, body) => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({ provider, fetch: fetchMock as unknown as typeof fetch, ...target });
    await synth("Hi.", undefined, { voice: voice as Record<string, unknown> });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual(body);
  });

  it.each([
    [
      "irodori",
      { baseUrl: "http://localhost:8092", model: "irodori-tts", voice: "ナツメ" },
      { caption: "   " },
      { input: "Hi.", response_format: "wav", model: "irodori-tts", voice: "ナツメ" },
    ],
    [
      "openai",
      { baseUrl: "https://api.openai.com", model: "gpt-4o-mini-tts", voice: "coral" },
      { instructions: "   " },
      { input: "Hi.", response_format: "wav", model: "gpt-4o-mini-tts", voice: "coral" },
    ],
    [
      "fish",
      { baseUrl: "https://api.fish.audio", model: "s2.1-pro-free", voice: "abc123" },
      { direction: " [] " },
      { text: "Hi.", reference_id: "abc123", format: "wav" },
    ],
  ] as const)("%s drops a whitespace-only voice direction", async (provider, target, voice, body) => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({ provider, fetch: fetchMock as unknown as typeof fetch, ...target });
    await synth("Hi.", undefined, { voice: voice as Record<string, unknown> });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual(body);
  });

  it("sends the voice only when the call's voice_spec_id matches the adapter's spec", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => okResponse(new ArrayBuffer(4)));
    const synth = synthFor({
      provider: "irodori",
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });
    const id = TTS_ADAPTERS.irodori.voiceSpec({})?.id;

    await synth("Hi.", undefined, { voice: { tags: ["😆"] }, voice_spec_id: "stale" });
    await synth("Hi.", undefined, { voice: { tags: ["😆"] }, voice_spec_id: id });

    const inputs = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string).input);
    expect(inputs).toEqual(["Hi.", "😆 Hi."]);
  });
});

describe("TtsProviderAdapter.effectiveParams", () => {
  it.each([
    ["irodori", undefined, { speed: 1, num_steps: 40 }],
    ["fish", undefined, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["openai", undefined, { speed: 1 }],
    ["irodori", { speed: 0.5 }, { speed: 0.5, num_steps: 40 }],
    ["irodori", { speed: 2 }, { speed: 2, num_steps: 40 }],
    ["fish", { temperature: 0, top_p: 1 }, { speed: 1, temperature: 0, top_p: 1 }],
    ["irodori", { speed: 0.45 }, { speed: 1, num_steps: 40 }],
    ["irodori", { speed: 2.05 }, { speed: 1, num_steps: 40 }],
    ["fish", { temperature: 1.2 }, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["irodori", { num_steps: 0 }, { speed: 1, num_steps: 40 }],
    ["irodori", { num_steps: 20.5 }, { speed: 1, num_steps: 40 }],
    ["irodori", { speed: "1.2" }, { speed: 1, num_steps: 40 }],
    ["fish", { speed: Number.NaN }, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["fish", { speed: 1.1, volume: 2 }, { speed: 1.1, temperature: 0.7, top_p: 0.7 }],
    ["fish", "1.2", { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["fish", { speed: 2.05 }, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["fish", { top_p: 1.1 }, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["fish", { temperature: -0.1 }, { speed: 1, temperature: 0.7, top_p: 0.7 }],
    ["openai", { speed: 0.45 }, { speed: 1 }],
    ["openai", { speed: 2.05 }, { speed: 1 }],
  ] as const)("%s effectiveParams(%j) → %j", (provider, stored, expected) => {
    expect(TTS_ADAPTERS[provider].effectiveParams(stored)).toEqual(expected);
  });
});
