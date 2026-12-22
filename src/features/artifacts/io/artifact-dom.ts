/** What every sanitised artifact fragment gets before it enters the window: link buttons and table wrappers. */

import { normalizeHttpsUrl } from "./artifact-links";
import type { ArtifactLink } from "./artifact-types";

/** Replaces every anchor, so no native webview navigation can occur: a listed `https://` link becomes a button, any other a span. */
export function replaceAnchors(fragment: DocumentFragment, links: readonly ArtifactLink[]): void {
  const idByUrl = new Map<string, string>();
  for (const link of links) {
    const url = normalizeHttpsUrl(link.url);
    if (url && !idByUrl.has(url)) idByUrl.set(url, link.id);
  }
  for (const anchor of Array.from(fragment.querySelectorAll("a"))) {
    const url = normalizeHttpsUrl(anchor.getAttribute("href") ?? "");
    const id = url ? idByUrl.get(url) : undefined;
    if (url && id !== undefined) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = ["yui-artifact__ext-link", ...anchor.classList].join(" ");
      button.dataset.artifactLinkId = id;
      // The label is the author's; the tooltip shows where the link really goes.
      button.title = url;
      button.append(...anchor.childNodes);
      anchor.replaceWith(button);
    } else {
      const span = document.createElement("span");
      span.append(...anchor.childNodes);
      anchor.replaceWith(span);
    }
  }
}

/** Wraps each table in a horizontal scroll container. */
export function wrapTables(fragment: DocumentFragment): void {
  for (const table of Array.from(fragment.querySelectorAll("table"))) {
    const wrap = document.createElement("div");
    wrap.className = "yui-artifact__table-wrap";
    table.replaceWith(wrap);
    wrap.append(table);
  }
}
