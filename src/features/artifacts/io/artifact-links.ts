/** Extracts unique, strictly https:// links from Markdown and HTML artifacts with deterministic IDs. */

import { Marked } from "marked";
import type { ArtifactKind, ArtifactLink } from "./artifact-types";

const linkLexer = new Marked({ gfm: true });

/** Parses an https:// URL string, returning its normalized href or null. */
export function normalizeHttpsUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Deterministic allowlist of https:// links inside a Markdown or HTML artifact. */
export function extractArtifactLinks(kind: ArtifactKind, content: string): ArtifactLink[] {
  const seen = new Set<string>();
  const links: ArtifactLink[] = [];
  const add = (href: string): void => {
    const normalized = normalizeHttpsUrl(href);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    links.push({ id: `l${links.length}`, url: normalized });
  };
  if (kind === "markdown") {
    linkLexer.walkTokens(linkLexer.lexer(content), (token) => {
      if (token.type === "link" && typeof token.href === "string") add(token.href);
    });
  } else if (kind === "html") {
    const doc = new DOMParser().parseFromString(content, "text/html");
    for (const anchor of doc.querySelectorAll("a[href]")) add(anchor.getAttribute("href") ?? "");
  }
  return links;
}
