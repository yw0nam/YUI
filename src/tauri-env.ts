/** Whether we're in the Tauri runtime — detected via the internal handle always injected under withGlobalTauri. */
export function isTauri(): boolean {
  return !!(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
}

/** Whether the webview runs on macOS. */
export function isMacOS(): boolean {
  return /Mac/.test(navigator.platform || navigator.userAgent);
}

/** Whether the webview runs on Windows. */
export function isWindows(): boolean {
  return /Win/.test(navigator.platform || navigator.userAgent);
}

/** The operating system the webview runs on, as the backend reads it. */
export type Os = "macos" | "windows" | "other";

export function currentOs(): Os {
  return isMacOS() ? "macos" : isWindows() ? "windows" : "other";
}
