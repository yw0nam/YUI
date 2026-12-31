/** The fetch init that refuses redirects, with the cors-fetch option the standard type omits. */

// selectFetch()'s native fetch (tauri-plugin-cors-fetch) takes maxRedirections; 0 builds a no-redirect
// policy the standard RequestInit type doesn't declare.
export type NoRedirectInit = RequestInit & { maxRedirections?: number };

export function noRedirectInit(init: RequestInit): NoRedirectInit {
  return { ...init, redirect: "error", maxRedirections: 0 };
}
