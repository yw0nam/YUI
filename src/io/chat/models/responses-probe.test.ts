import { afterEach, describe, expect, it, vi } from "vitest";
import { probeResponses } from "./responses-probe";

const BASE = "http://127.0.0.1:18789/v1";
const signal = new AbortController().signal;

describe("probeResponses", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("POSTs an empty JSON body to {baseUrl}/responses with the key as a Bearer header and follows no redirect", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl: typeof globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response('{"error":{"message":"model: Invalid input"}}', { status: 400 });
    };

    const result = await probeResponses({
      baseUrl: `${BASE}/`,
      key: "tok-1",
      fetch: fetchImpl,
      signal,
    });

    expect(result).toEqual({
      kind: "http",
      status: 400,
      text: '{"error":{"message":"model: Invalid input"}}',
      errorObject: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${BASE}/responses`);
    expect(calls[0]!.init).toMatchObject({
      method: "POST",
      body: "{}",
      redirect: "error",
      maxRedirections: 0,
    });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get("authorization")).toBe("Bearer tok-1");
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("returns the body's first 300 characters", async () => {
    const body = "x".repeat(301);
    const result = await probeResponses({
      baseUrl: BASE,
      key: "tok-1",
      fetch: async () => new Response(body, { status: 500 }),
      signal,
    });

    expect(result).toEqual({
      kind: "http",
      status: 500,
      text: "x".repeat(300),
      errorObject: false,
    });
  });

  it("tells a JSON error object from the whole body, past the 300 characters it returns", async () => {
    const body = JSON.stringify({ error: { message: "m".repeat(400) } });
    const result = await probeResponses({
      baseUrl: BASE,
      key: "tok-1",
      fetch: async () => new Response(body, { status: 400 }),
      signal,
    });

    expect(result).toEqual({
      kind: "http",
      status: 400,
      text: body.slice(0, 300),
      errorObject: true,
    });
  });

  it("returns unreachable when the request fails", async () => {
    const result = await probeResponses({
      baseUrl: BASE,
      key: "tok-1",
      fetch: async () => {
        throw new TypeError("network");
      },
      signal,
    });

    expect(result).toEqual({ kind: "unreachable" });
  });

  it("returns timeout when no answer comes within 10 seconds", async () => {
    vi.useFakeTimers();
    const pending = probeResponses({
      baseUrl: BASE,
      key: "tok-1",
      fetch: () => new Promise<Response>(() => {}),
      signal,
    });

    await vi.advanceTimersByTimeAsync(10_000);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
  });

  it("rejects when the caller aborts", async () => {
    const controller = new AbortController();
    const pending = probeResponses({
      baseUrl: BASE,
      key: "tok-1",
      fetch: () => new Promise<Response>(() => {}),
      signal: controller.signal,
    });

    controller.abort();

    await expect(pending).rejects.toThrow("This operation was aborted");
  });
});
