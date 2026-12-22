import type { ArtifactLink } from "./artifact-types";

export function sanitizeArtifactHtml(
  _content: string,
  _links: readonly ArtifactLink[],
): { fragment: DocumentFragment; stripped: string[]; empty: boolean } {
  return { fragment: document.createDocumentFragment(), stripped: [], empty: false };
}

export function artifactHtmlText(_root: ParentNode): string {
  return "";
}
