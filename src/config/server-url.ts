/** Joins a server base URL with a request path, the way axios combineURLs does. */
// concept-owner: server-url-join

export function joinUrl(base: string, path: string): string {
  return `${trimTrailingSlashes(base)}/${path.replace(/^\/+/, "")}`;
}

export function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}
