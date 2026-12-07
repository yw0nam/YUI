// A turn's image data URLs saved as media-store files the run reads as image input.
import { saveMediaBuffer } from "openclaw/plugin-sdk/media-store";

const IMAGE_URL = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/is;

export type TurnMedia = { path: string; contentType: string; kind: "image" };

/** The turn's entries that are image data URLs, in order. */
export function imageUrls(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && IMAGE_URL.test(entry)) : [];
}

/** Each image saved into the media store; one it cannot save is dropped with a warning. */
export async function saveTurnImages(entries: string[], log?: { warn?: (message: string) => void }): Promise<TurnMedia[]> {
  const media: TurnMedia[] = [];
  for (const entry of entries) {
    const match = IMAGE_URL.exec(entry);
    if (!match) {
      log?.warn?.("yui: dropped a turn image that is not an image data URL");
      continue;
    }
    const contentType = match[1].toLowerCase();
    try {
      const saved = await saveMediaBuffer(Buffer.from(match[2], "base64"), contentType);
      media.push({ path: saved.path, contentType, kind: "image" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log?.warn?.(`yui: dropped a turn image that could not be saved — ${message}`);
    }
  }
  return media;
}
