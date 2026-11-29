/**
 * fish-key-check.test.ts — whether Fish Audio accepts a TTS key.
 *
 * checkFishKey: GET {baseUrl}/model?self=true&page_size=1&page_number=1 with the Bearer key.
 * 2xx → ok; 401/403 → refused; any other status → its http kind; a thrown request → unreachable;
 * the 10 s deadline → timeout.
 */

import { describe, expect, it, vi } from "vitest";
import type { ServerCheck } from "../../chat/models/server-check";
import { checkFishKey } from "./fish-key-check";

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const BASE_URL = "https://api.fish.audio";

describe("checkFishKey", () => {
  it.each<[string, number, ServerCheck]>([
    ["200", 200, { kind: "ok" }],
    ["401, a bad key", 401, { kind: "refused" }],
    ["403", 403, { kind: "refused" }],
    ["500", 500, { kind: "http", status: 500 }],
  ])("HTTP %s → %o", async (_, status, expected) => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response("{}", { status }));

    const result = await checkFishKey({
      baseUrl: BASE_URL,
      key: "fish-key",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(result).toEqual(expected);
  });

  it("GETs the model endpoint with the Bearer key", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => new Response("{}", { status: 200 }));

    await checkFishKey({
      baseUrl: BASE_URL,
      key: "fish-key",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `${BASE_URL}/model?self=true&page_size=1&page_number=1`,
    );
    expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get("Authorization")).toBe(
      "Bearer fish-key",
    );
  });

  it.each<[string, typeof globalThis.fetch, ServerCheck]>([
    [
      "a thrown request",
      async () => {
        throw new TypeError("network");
      },
      { kind: "unreachable" },
    ],
    ["a deadline timeout", () => new Promise<Response>(() => {}), { kind: "timeout" }],
  ])("%s → %o", async (_, fetchImpl, expected) => {
    vi.useFakeTimers();
    try {
      const pending = checkFishKey({
        baseUrl: BASE_URL,
        key: "fish-key",
        fetch: fetchImpl as unknown as typeof fetch,
      });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(pending).resolves.toEqual(expected);
    } finally {
      vi.useRealTimers();
    }
  });
});
