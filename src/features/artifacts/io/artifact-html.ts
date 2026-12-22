/** Untrusted report HTML → a fragment made only of the kit's elements and classes, and its plain text. */

import DOMPurify, { type Config } from "dompurify";
import { normalizeHttpsUrl } from "./artifact-links";
import type { ArtifactLink } from "./artifact-types";

/** The classes `artifact-report.css` styles and the `artifact-html` guide names. */
const KIT_CLASSES = new Set([
  "stats",
  "callout",
  "timeline",
  "bars",
  "cols",
  "tag",
  "split",
  "list",
  "hi",
  "ok",
  "danger",
  "muted",
]);

const HTML_TAGS =
  "a b br code div em h1 h2 h3 hr i li ol p pre small span strong table tbody td th thead time tr ul";
const SVG_TAGS = "svg g path rect circle ellipse line polyline polygon text tspan";
const SVG_ATTRS =
  "viewbox width height x y x1 y1 x2 y2 cx cy r rx ry d points transform dx dy fill fill-opacity stroke stroke-width stroke-dasharray stroke-linecap stroke-linejoin opacity text-anchor dominant-baseline font-size font-weight";

const PURIFY_CONFIG: Config = {
  ALLOWED_TAGS: `${HTML_TAGS} ${SVG_TAGS} #text`.split(" "),
  ALLOWED_ATTR:
    `class style href role aria-label colspan rowspan start datetime ${SVG_ATTRS}`.split(" "),
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false,
  // A leading <style> or <script> would otherwise vanish into the parser's head, unreported.
  FORCE_BODY: true,
  RETURN_DOM_FRAGMENT: true,
};

const BAR_VALUE_RE = /^\s*--v\s*:\s*(\d{1,3}(?:\.\d+)?)\s*;?\s*$/;
/** Wrappers the parser and FORCE_BODY add, which the author did not write. */
const PARSER_TAGS = new Set(["html", "head", "body", "remove"]);

function sanitizeAttributes(el: Element, stripped: Set<string>): void {
  const kept: string[] = [];
  for (const name of el.classList) {
    if (KIT_CLASSES.has(name)) kept.push(name);
    else stripped.add(`class "${name.slice(0, 40)}"`);
  }
  if (kept.length) el.setAttribute("class", kept.join(" "));
  else el.removeAttribute("class");

  const style = el.getAttribute("style");
  if (style !== null) {
    el.removeAttribute("style");
    const value = BAR_VALUE_RE.exec(style)?.[1];
    if (value === undefined) stripped.add("style");
    else (el as HTMLElement).style.setProperty("--v", String(Math.min(100, Number(value))));
  }

  for (const attr of Array.from(el.attributes)) {
    if (attr.name !== "style" && /url\s*\(|\\/i.test(attr.value) && attr.name !== "aria-label") {
      if (attr.name === "href") continue;
      el.removeAttribute(attr.name);
      stripped.add(attr.name);
    }
  }
}

/**
 * Keeps the kit's elements, classes, `--v` bar values and plain SVG shapes. Everything else is
 * dropped and named in `stripped`. An `https://` link listed in `links` becomes a link button.
 */
export function sanitizeArtifactHtml(
  content: string,
  links: readonly ArtifactLink[],
): { fragment: DocumentFragment; stripped: string[]; empty: boolean } {
  const fragment = DOMPurify.sanitize(content, PURIFY_CONFIG) as unknown as DocumentFragment;
  const stripped = new Set<string>();
  for (const removed of DOMPurify.removed) {
    if ("element" in removed) {
      const name = removed.element.nodeName.toLowerCase();
      if (!name.startsWith("#") && !PARSER_TAGS.has(name)) stripped.add(`<${name}>`);
    } else if (removed.attribute) {
      stripped.add(removed.attribute.name);
    }
  }
  for (const el of fragment.querySelectorAll("*")) sanitizeAttributes(el, stripped);

  const idByUrl = new Map(links.map((link) => [link.url, link.id]));
  for (const anchor of Array.from(fragment.querySelectorAll("a"))) {
    const url = normalizeHttpsUrl(anchor.getAttribute("href") ?? "");
    const id = url ? idByUrl.get(url) : undefined;
    const next = document.createElement(id === undefined ? "span" : "button");
    if (next instanceof HTMLButtonElement && id !== undefined && url) {
      next.type = "button";
      next.className = "yui-artifact__ext-link";
      next.dataset.artifactLinkId = id;
      // The label is the author's; the tooltip shows where the link really goes.
      next.title = url;
    }
    next.append(...anchor.childNodes);
    anchor.replaceWith(next);
  }

  for (const table of Array.from(fragment.querySelectorAll("table"))) {
    const wrap = document.createElement("div");
    wrap.className = "yui-artifact__table-wrap";
    table.replaceWith(wrap);
    wrap.append(table);
  }

  const empty = !fragment.textContent?.trim() && !fragment.querySelector("svg *");
  return { fragment, stripped: [...stripped], empty };
}

const BLOCK_TAGS = new Set("DIV H1 H2 H3 HR LI OL P PRE TABLE TR UL BR".split(" "));

/** The report as plain text: a line per block, a tab between cells, a drawing's label in its place. */
export function artifactHtmlText(root: ParentNode): string {
  let out = "";
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent ?? "").replace(/\s+/g, " ");
      return;
    }
    const el = node as Element;
    const block = BLOCK_TAGS.has(el.tagName);
    if (block) out += "\n";
    if (el.tagName.toLowerCase() === "svg") {
      out += `\n${el.getAttribute("aria-label") ?? ""}\n`;
      return;
    }
    for (const child of el.childNodes) walk(child);
    if ((el.tagName === "TD" || el.tagName === "TH") && el.nextElementSibling) out += "\t";
    else if (/^(B|I|SMALL|STRONG|SPAN|TIME)$/.test(el.tagName) && el.nextElementSibling) out += " ";
    if (block) out += "\n";
  };
  for (const child of root.childNodes) walk(child);
  return out
    .split("\n")
    .map((line) => line.replace(/ +/g, " ").replace(/^ | $/g, "").trimEnd())
    .filter((line) => line !== "")
    .join("\n");
}
