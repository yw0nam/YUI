/** The adapter table: each provider's public voice and health operations over a fake fetch. */

import { describe, expect, it, vi } from "vitest";
import { TTS_ADAPTERS } from "./tts-adapters";

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

describe("TTS_ADAPTERS", () => {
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
