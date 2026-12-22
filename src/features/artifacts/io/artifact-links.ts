/** Extracts unique, strictly https:// links from Markdown artifacts with deterministic IDs. */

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

/** Deterministic allowlist of https:// links inside a Markdown artifact. */
export function extractArtifactLinks(kind: ArtifactKind, content: string): ArtifactLink[] {
  if (kind !== "markdown") return [];
  const tokens = linkLexer.lexer(content);
  const seen = new Set<string>();
  const links: ArtifactLink[] = [];
  linkLexer.walkTokens(tokens, (token) => {
    if (token.type !== "link" || typeof token.href !== "string") return;
    const normalized = normalizeHttpsUrl(token.href);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    links.push({ id: `l${links.length}`, url: normalized });
  });
  return links;
}
