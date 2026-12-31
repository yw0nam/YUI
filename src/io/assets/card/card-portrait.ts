/** Stores a portrait PNG file through the native command and returns its versioned file URL. */

import type { CardThumbnailDeps } from "./card-thumbnail";

async function defaultDeps(): Promise<CardThumbnailDeps> {
  const { invoke, convertFileSrc } = await import("@tauri-apps/api/core");
  return { invoke, convertFileSrc };
}

/** The first 8 hex digits of the SHA-256 of a picture. */
async function hash8(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 4), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function storePortrait(
  presetId: string,
  dataUrl: string,
  deps?: CardThumbnailDeps,
): Promise<string> {
  const d = deps ?? (await defaultDeps());
  const comma = dataUrl.indexOf(",");
  const pngBase64 = comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
  const path = await d.invoke<string>("store_portrait", { presetId, pngBase64 });
  return `${d.convertFileSrc(path)}?v=${await hash8(dataUrl)}`;
}
