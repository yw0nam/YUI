/** Safe Markdown renderer for the read-only Artifact window: marked → DOMPurify → DocumentFragment. */

import DOMPurify, { type Config } from "dompurify";
import { Marked, type Tokens } from "marked";
import type { ArtifactLink } from "../io/artifact-types";

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

function normalizeHttpsUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

// Single tilde ("~5 minutes") stays literal text; only `~~text~~` strikes through.
const del = (src: string): undefined | false => (/^~(?!~)/.test(src) ? undefined : false);

const artifactMarked = new Marked({
  gfm: true,
  tokenizer: { del },
  renderer: {
    // Escape raw HTML tokens before sanitization so tags like <script> render as literal text.
    html({ text }: Tokens.HTML | Tokens.Tag): string {
      return escapeHtml(text);
    },
    // Suppress markdown images so no external image fetches can occur.
    image(): string {
      return "";
    },
  },
});

const PURIFY_CONFIG: Config = {
  ALLOWED_TAGS: [
    "p",
    "br",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "ol",
    "li",
    "strong",
    "em",
    "del",
    "code",
    "pre",
    "blockquote",
    "hr",
    "a",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "span",
    "input",
  ],
  FORBID_TAGS: ["img", "iframe", "script", "style", "object", "embed", "form", "svg"],
  ALLOWED_ATTR: ["href", "title", "align", "start", "type", "checked", "disabled"],
  FORBID_ATTR: ["class", "style", "target", "rel", "src", "srcset", "action", "formaction"],
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false,
  RETURN_DOM_FRAGMENT: true,
};

const STRIPPED_ATTRS = ["class", "style", "target", "rel"] as const;

/**
 * Parses `content` as Markdown into a sanitized `DocumentFragment`.
 *
 * - Raw HTML tokens are escaped as literal text before sanitization.
 * - Active and fetchable elements (`<img>`, `<iframe>`, `<script>`, `<svg>`, etc.) are removed.
 * - Surviving `<a href>` elements whose normalized `https://` URL is listed in `links` become
 *   `<button type="button" class="yui-artifact__ext-link" data-artifact-link-id="...">`;
 *   all other links become plain `<span>` elements so no native webview navigation can occur.
 */
export function renderArtifactMarkdown(
  content: string,
  links: readonly ArtifactLink[],
): DocumentFragment {
  const html = artifactMarked.parse(content, { async: false }) as string;
  const fragment = DOMPurify.sanitize(html, PURIFY_CONFIG) as unknown as DocumentFragment;

  const allowedByUrl = new Map<string, string>();
  for (const link of links) {
    const normalized = normalizeHttpsUrl(link.url);
    if (normalized && !allowedByUrl.has(normalized)) {
      allowedByUrl.set(normalized, link.id);
    }
  }

  // Strip presentation and navigation attributes (including any added by global DOMPurify hooks).
  for (const el of fragment.querySelectorAll("*")) {
    for (const attr of STRIPPED_ATTRS) {
      el.removeAttribute(attr);
    }
  }

  // Only task-list checkboxes remain; keep them disabled and strip non-checkbox inputs.
  for (const input of Array.from(fragment.querySelectorAll("input"))) {
    if (input.getAttribute("type")?.toLowerCase() === "checkbox") {
      input.disabled = true;
      input.setAttribute("tabindex", "-1");
    } else {
      input.remove();
    }
  }

  // Replace every anchor so zero native webview navigation can occur.
  for (const anchor of Array.from(fragment.querySelectorAll("a"))) {
    const rawHref = anchor.getAttribute("href");
    const normalized = rawHref ? normalizeHttpsUrl(rawHref) : null;
    const linkId = normalized ? allowedByUrl.get(normalized) : undefined;

    if (linkId !== undefined) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "yui-artifact__ext-link";
      button.dataset.artifactLinkId = linkId;
      button.append(...anchor.childNodes);
      anchor.replaceWith(button);
    } else {
      const span = document.createElement("span");
      span.append(...anchor.childNodes);
      anchor.replaceWith(span);
    }
  }

  // Wrap tables in a horizontal scroll container with editorial styling.
  for (const table of Array.from(fragment.querySelectorAll("table"))) {
    const wrap = document.createElement("div");
    wrap.className = "yui-artifact__table-wrap";
    table.className = "yui-artifact__table";
    table.replaceWith(wrap);
    wrap.appendChild(table);
  }

  return fragment;
}
