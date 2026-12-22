/**
 * tts-voices.test.ts — the OpenAI-compatible voices API client.
 *
 * listVoices: GET {tts_base_url}/v1/audio/voices → data[].id. Fail-soft: a failed fetch resolves
 * its failure kind + warn, an empty server resolves an ok empty list. Ids are opaque strings —
 * non-ASCII must survive untouched.
 * upsertVoice: multipart POST /v1/audio/voices, falling back to PUT /v1/audio/voices/{id} on 409.
 */

import { describe, expect, it, vi } from "vitest";

import {
  deleteVoice,
  listVoices,
  upsertVoice,
  VOICE_UPLOAD_TIMEOUT_MS,
  VOICES_REQUEST_TIMEOUT_MS,
} from "./tts-voices";

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
type FetchMock = ReturnType<typeof vi.fn<FetchFn>>;

const BASE_URL = "http://localhost:8092";
const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

function errorResponse(status: number, body?: unknown): Response {
  return {
    ok: false,
    status,
    json: async () => {
      if (body === undefined) throw new Error("not json");
      return body;
    },
  } as unknown as Response;
}

function clipResponse(): Response {
  return { ok: true, status: 200, blob: async () => new Blob(["clip"]) } as unknown as Response;
}

/** Serves the reference-clip GET from the clip response and every method call from `respond`. */
function clipFetch(
  respond: (url: string, init?: RequestInit) => Response | Promise<Response>,
): FetchMock {
  return vi.fn<FetchFn>(async (url, init) => (init?.method ? respond(url, init) : clipResponse()));
}

function uploadCalls(fetchMock: FetchMock) {
  return fetchMock.mock.calls.filter(([, init]) => init?.method !== undefined);
}

describe("listVoices", () => {
  it("GETs {baseUrl}/v1/audio/voices and returns data[].id", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      jsonResponse({
        object: "list",
        data: [{ id: "ナツメ" }, { id: "ムラサメ" }, { id: "none" }],
      }),
    );

    const ids = await listVoices({
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      logger: noopLog,
    });

    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8092/v1/audio/voices");
    expect(ids).toEqual({ kind: "ok", ids: ["ナツメ", "ムラサメ", "none"] });
  });

  it("drops non-string and empty ids without touching the rest", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      jsonResponse({ data: [{ id: "ナツメ" }, { id: 7 }, {}, { id: "" }, { id: "レナ" }] }),
    );

    const ids = await listVoices({
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      logger: noopLog,
    });

    expect(ids).toEqual({ kind: "ok", ids: ["ナツメ", "レナ"] });
  });

  it("sends Authorization: Bearer when a key is configured", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ data: [] }));

    await listVoices({
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "sk-tts",
      logger: noopLog,
    });

    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-tts");
  });

  it("omits Authorization when no key is configured", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ data: [] }));

    await listVoices({
      baseUrl: BASE_URL,
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "  ",
      logger: noopLog,
    });

    const headers = (fetchMock.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
    expect("Authorization" in headers).toBe(false);
  });

  it.each([
    [
      "unreachable",
      async () => {
        throw new TypeError("connection refused");
      },
      { kind: "unreachable" },
    ],
    [
      "malformed",
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError("not json");
          },
        }) as unknown as Response,
      { kind: "malformed" },
    ],
    ["http", async () => errorResponse(500), { kind: "http", status: 500 }],
  ])("resolves a %s list to its kind", async (_kind, impl, expected) => {
    const fetchMock = vi.fn<FetchFn>(impl);

    await expect(
      listVoices({
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      }),
    ).resolves.toEqual(expected);
    expect(noopLog.warn).toHaveBeenCalledOnce();
  });

  it("resolves to an ok empty list when the body carries no data array", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => jsonResponse({ object: "list" }));

    await expect(
      listVoices({
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      }),
    ).resolves.toEqual({ kind: "ok", ids: [] });
  });

  it("resolves to timeout and warns when the body never settles", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn<FetchFn>(
        async () =>
          ({ ok: true, status: 200, json: () => new Promise(() => {}) }) as unknown as Response,
      );

      const pending = listVoices({
        baseUrl: BASE_URL,
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      });
      await vi.advanceTimersByTimeAsync(VOICES_REQUEST_TIMEOUT_MS + 10);
      await expect(pending).resolves.toEqual({ kind: "timeout" });
      expect(noopLog.warn).toHaveBeenCalledWith("voice_list_failed", {
        error: expect.stringContaining("TTS voice list timed out"),
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("upsertVoice", () => {
  const REF_URL = "http://localhost:1420/app-data/references/myvoice/clip.wav";

  it("POSTs the clip as multipart file + voice_id", async () => {
    const fetchMock = clipFetch(async () => ({ ok: true, status: 201 }) as unknown as Response);

    await upsertVoice({
      baseUrl: BASE_URL,
      id: "myvoice",
      refUrl: REF_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock.mock.calls[0][0]).toBe(REF_URL);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    const uploads = uploadCalls(fetchMock);
    expect(uploads).toHaveLength(1);
    const [url, init] = uploads[0];
    expect(url).toBe("http://localhost:8092/v1/audio/voices");
    expect(init?.method).toBe("POST");
    const form = init?.body as FormData;
    expect(form.get("voice_id")).toBe("myvoice");
    expect((form.get("file") as File).name).toBe("myvoice.wav");
  });

  // The server validates the uploaded filename's extension, so it must follow the imported clip.
  it("derives the upload filename extension from the reference clip", async () => {
    const refUrl = "http://localhost:1420/app-data/references/myvoice/clip.flac";
    const fetchMock = clipFetch(async () => ({ ok: true, status: 201 }) as unknown as Response);

    await upsertVoice({
      baseUrl: BASE_URL,
      id: "myvoice",
      refUrl,
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock.mock.calls[0][0]).toBe(refUrl);
    const form = uploadCalls(fetchMock)[0][1]?.body as FormData;
    expect((form.get("file") as File).name).toBe("myvoice.flac");
  });

  it("falls back to PUT /v1/audio/voices/{id} when the POST reports 409", async () => {
    const fetchMock = clipFetch(async (_url, init) =>
      init?.method === "POST"
        ? errorResponse(409, { error: { message: "voice exists" } })
        : ({ ok: true, status: 200 } as unknown as Response),
    );

    await upsertVoice({
      baseUrl: BASE_URL,
      id: "ナツメ",
      refUrl: REF_URL,
      fetch: fetchMock as unknown as typeof fetch,
    });

    const uploads = uploadCalls(fetchMock);
    expect(uploads).toHaveLength(2);
    const [url, init] = uploads[1];
    expect(url).toBe(`http://localhost:8092/v1/audio/voices/${encodeURIComponent("ナツメ")}`);
    expect(init?.method).toBe("PUT");
    expect((init?.body as FormData).get("file")).toBeInstanceOf(File);
  });

  it("throws with the server's error message when the POST fails for another reason", async () => {
    const fetchMock = clipFetch(async () =>
      errorResponse(415, { error: { message: "unsupported audio type" } }),
    );

    await expect(
      upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: REF_URL,
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/415.*unsupported audio type/);
    expect(uploadCalls(fetchMock)).toHaveLength(1);
  });

  it("throws when the PUT fallback also fails", async () => {
    const fetchMock = clipFetch(async (_url, init) =>
      init?.method === "POST"
        ? errorResponse(409)
        : errorResponse(404, { error: { message: "voice not found" } }),
    );

    await expect(
      upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: REF_URL,
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/404.*voice not found/);
  });

  it("throws with the status alone when the error body is not JSON", async () => {
    const fetchMock = clipFetch(async () => errorResponse(500));

    await expect(
      upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: REF_URL,
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/500/);
  });

  it("sends Authorization: Bearer on both the POST and the PUT fallback", async () => {
    const fetchMock = clipFetch(async (_url, init) =>
      init?.method === "POST"
        ? errorResponse(409)
        : ({ ok: true, status: 200 } as unknown as Response),
    );

    await upsertVoice({
      baseUrl: BASE_URL,
      id: "myvoice",
      refUrl: REF_URL,
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "sk-tts",
    });

    const uploads = uploadCalls(fetchMock);
    expect(uploads).toHaveLength(2);
    for (const call of uploads) {
      const headers = call[1]?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer sk-tts");
    }
  });

  it("rejects a voice with no reference clip before touching the network", async () => {
    const fetchMock = vi.fn<FetchFn>();

    await expect(
      upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: "",
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow("upsertVoice requires a reference clip");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects with the upload timeout when the server never answers the POST", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = clipFetch(() => new Promise<Response>(() => {}));

      const pending = upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: REF_URL,
        fetch: fetchMock as unknown as typeof fetch,
      });
      const assertion = expect(pending).rejects.toMatchObject({
        name: "TimeoutError",
        message: "TTS voice upload timed out",
      });
      await vi.advanceTimersByTimeAsync(VOICE_UPLOAD_TIMEOUT_MS + 10);
      await assertion;
      const uploads = uploadCalls(fetchMock);
      expect(uploads).toHaveLength(1);
      expect(uploads[0][1]?.signal).toBeInstanceOf(AbortSignal);
    } finally {
      vi.useRealTimers();
    }
  });

  it("propagates a reference-clip read failure", async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () => ({ ok: false, status: 404 }) as unknown as Response,
    );

    await expect(
      upsertVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        refUrl: REF_URL,
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/reference clip fetch failed/);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([REF_URL]);
  });
});

describe("deleteVoice", () => {
  it("DELETEs the percent-encoded voice id", async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () => ({ ok: true, status: 200 }) as unknown as Response,
    );

    await deleteVoice({
      baseUrl: BASE_URL,
      id: "voice / ナツメ",
      fetch: fetchMock as unknown as typeof fetch,
      logger: noopLog,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:8092/v1/audio/voices/${encodeURIComponent("voice / ナツメ")}`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("sends the Bearer header when configured and omits it otherwise", async () => {
    const fetchMock = vi.fn<FetchFn>(
      async () => ({ ok: true, status: 200 }) as unknown as Response,
    );

    await deleteVoice({
      baseUrl: BASE_URL,
      id: "with-key",
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "sk-tts",
      logger: noopLog,
    });
    await deleteVoice({
      baseUrl: BASE_URL,
      id: "without-key",
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => "  ",
      logger: noopLog,
    });

    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer sk-tts" });
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual({});
  });

  it("resolves when the voice is already absent", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      errorResponse(404, { error: { message: "Voice was not found." } }),
    );

    await expect(
      deleteVoice({
        baseUrl: BASE_URL,
        id: "missing",
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      }),
    ).resolves.toBeUndefined();
    expect(noopLog.info).toHaveBeenCalledWith("voice_deleted", { id: "missing" });
  });

  it.each([
    undefined,
    {},
    "not json",
  ])("throws when a 404 does not carry an OpenAI-style error body: %j", async (body) => {
    const fetchMock = vi.fn<FetchFn>(async () => errorResponse(404, body));

    await expect(
      deleteVoice({
        baseUrl: BASE_URL,
        id: "missing-route",
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      }),
    ).rejects.toThrow("TTS voice delete failed (HTTP 404)");
  });

  it("throws with the server error message on another failure", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      errorResponse(500, { error: { message: "database unavailable" } }),
    );

    await expect(
      deleteVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      }),
    ).rejects.toThrow("TTS voice delete failed (HTTP 500): database unavailable");
  });

  it("rejects with the delete timeout when the error body never settles", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn<FetchFn>(
        async () =>
          ({ ok: false, status: 500, json: () => new Promise(() => {}) }) as unknown as Response,
      );

      const pending = deleteVoice({
        baseUrl: BASE_URL,
        id: "myvoice",
        fetch: fetchMock as unknown as typeof fetch,
        logger: noopLog,
      });
      const assertion = expect(pending).rejects.toThrow("TTS voice delete failed (HTTP 500)");
      await vi.advanceTimersByTimeAsync(VOICES_REQUEST_TIMEOUT_MS + 10);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
