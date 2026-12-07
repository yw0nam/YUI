// A turn's image data URLs saved as media-store files the run reads as image input.
import { saveMediaBuffer } from "openclaw/plugin-sdk/media-store";

const IMAGE_URL = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/is;

export type TurnImage = { contentType: string; buffer: Buffer };
export type TurnMedia = { path: string; contentType: string; kind: "image" };

/** The turn's entries that are image data URLs with a decoded body, in order. */
export function turnImages(value: unknown): TurnImage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const match = typeof entry === "string" ? IMAGE_URL.exec(entry) : null;
    if (!match) return [];
    const buffer = Buffer.from(match[2], "base64");
    return buffer.length ? [{ contentType: match[1].toLowerCase(), buffer }] : [];
  });
}

/** Each image saved into the media store; one it cannot save or does not read as an image is dropped. */
export async function saveTurnImages(images: TurnImage[], log?: { warn?: (message: string) => void }): Promise<TurnMedia[]> {
  const media: TurnMedia[] = [];
  for (const image of images) {
    try {
      const saved = await saveMediaBuffer(image.buffer, image.contentType);
      if (!saved.contentType?.startsWith("image/")) {
        log?.warn?.(`yui: dropped a turn image the media store read as ${saved.contentType ?? "unknown"}`);
        continue;
      }
      media.push({ path: saved.path, contentType: saved.contentType, kind: "image" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log?.warn?.(`yui: dropped a turn image that could not be saved — ${message}`);
    }
  }
  return media;
}
