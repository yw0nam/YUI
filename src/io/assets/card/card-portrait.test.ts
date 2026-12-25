/** Tests for src/io/assets/card/card-portrait.ts: the store_portrait call and its versioned URL. */

import { describe, expect, it, vi } from "vitest";
import { storePortrait } from "./card-portrait";
import type { CardThumbnailDeps } from "./card-thumbnail";

function makeDeps(over: Partial<CardThumbnailDeps> = {}): CardThumbnailDeps {
  return {
    invoke: vi.fn(
      async () => "/app-data/cards/portraits/abcd1234.png",
    ) as unknown as CardThumbnailDeps["invoke"],
    convertFileSrc: vi.fn((path: string) => `asset://localhost${path}`),
    ...over,
  };
}

describe("storePortrait", () => {
  it("sends the PNG bytes under the preset id and returns a versioned file URL", async () => {
    const deps = makeDeps();

    const url = await storePortrait("abcd1234", "data:image/png;base64,AAAA", deps);

    expect(deps.invoke).toHaveBeenCalledWith("store_portrait", {
      presetId: "abcd1234",
      pngBase64: "AAAA",
    });
    expect(url).toMatch(
      /^asset:\/\/localhost\/app-data\/cards\/portraits\/abcd1234\.png\?v=[0-9a-f]{8}$/,
    );
  });

  it("gives the same URL for the same picture and another for another picture", async () => {
    const deps = makeDeps();

    const first = await storePortrait("abcd1234", "data:image/png;base64,AAAA", deps);
    const again = await storePortrait("abcd1234", "data:image/png;base64,AAAA", deps);
    const other = await storePortrait("abcd1234", "data:image/png;base64,BBBB", deps);

    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });
});
