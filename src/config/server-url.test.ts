/** server-url.test.ts — one join for a server base URL and a request path. */

import { describe, expect, it } from "vitest";
import { joinUrl, trimTrailingSlashes } from "./server-url";

describe("joinUrl", () => {
  it.each([
    ["http://localhost:8092", "/v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
    ["http://localhost:8092/", "/v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
    ["http://localhost:8092//", "/v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
    ["http://localhost:8092", "v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
    ["http://localhost:8092/", "v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
    ["http://localhost:8092//", "v1/audio/speech", "http://localhost:8092/v1/audio/speech"],
  ])("joins %s and %s with one slash", (base, path, expected) => {
    expect(joinUrl(base, path)).toBe(expected);
  });

  it("keeps the query string of the path untouched", () => {
    expect(joinUrl("http://localhost:8092/", "/model?self=true&page_size=10&page_number=2")).toBe(
      "http://localhost:8092/model?self=true&page_size=10&page_number=2",
    );
  });

  it("keeps a base that already ends in /v1", () => {
    expect(joinUrl("http://localhost:5517/v1/", "/audio/transcriptions")).toBe(
      "http://localhost:5517/v1/audio/transcriptions",
    );
  });
});

describe("trimTrailingSlashes", () => {
  it.each([
    ["http://localhost:8092", "http://localhost:8092"],
    ["http://localhost:8092/", "http://localhost:8092"],
    ["http://localhost:8092///", "http://localhost:8092"],
  ])("trims %s to %s", (url, expected) => {
    expect(trimTrailingSlashes(url)).toBe(expected);
  });
});
