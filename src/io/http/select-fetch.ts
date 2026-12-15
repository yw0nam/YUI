/** Selects the fetch for this environment: Tauri's cors-fetch, otherwise undefined (global fetch). */

import { isTauri } from "../../tauri-env";

/** Tauri webview uses `fetchCORS` injected by tauri-plugin-cors-fetch (CORS bypass + SSE streaming). */
export async function selectFetch(): Promise<typeof globalThis.fetch | undefined> {
  const g = globalThis as { fetchCORS?: unknown };
  if (isTauri()) {
    if (typeof g.fetchCORS === "function") return g.fetchCORS as typeof globalThis.fetch;
  }
  return undefined;
}
