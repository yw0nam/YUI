/** Owns reference-clip URL-to-bytes resolution and transport selection. */

import { resolveAssetUrl } from "../../../config/asset-url";

/**
 * Converts a ref_url into a fetchable URL for the current runtime.
 * Tauri packaging resolves to a bundle-resource absolute URL (resolveAssetUrl); Tauri dev and browser keep the
 * vite path, which is then absolutized against origin (a base-less URL is rejected by Tauri fetchCORS).
 * Absolute URLs pass through unchanged; base-less environments (node tests) keep the original.
 */
export async function resolveReferenceClipUrl(
  refUrl: string,
  resolve = resolveAssetUrl,
): Promise<string> {
  const resolved = await resolve(refUrl);
  const base = (globalThis as { location?: { href?: string } }).location?.href;
  if (!base) return resolved;
  try {
    return new URL(resolved, base).href;
  } catch {
    return resolved;
  }
}

/** Schemes the ref resolvers produce that the injected fetch (Tauri's reqwest-backed fetchCORS) cannot read. */
const WEBVIEW_ASSET = /^(?:asset:|https?:\/\/asset\.localhost\/)/i;

/** Fetches a reference clip's bytes, choosing the right fetch for the URL's scheme. */
export async function fetchReferenceClip(
  refUrl: string,
  opts: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<Blob> {
  const url = await resolveReferenceClipUrl(refUrl);
  // The CORS plugin exposes the original WebView fetch for its virtual asset origin.
  const fetchImpl = WEBVIEW_ASSET.test(url)
    ? ((globalThis as { fetchNative?: typeof fetch }).fetchNative ?? globalThis.fetch)
    : (opts.fetch ?? globalThis.fetch);
  const res = opts.signal ? await fetchImpl(url, { signal: opts.signal }) : await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`reference clip fetch failed (HTTP ${res.status}) ${url}`);
  }
  return res.blob();
}
