/** Untrusted report HTML → a fragment made only of the kit's elements and classes, and its plain text. */

import DOMPurify, { type Config } from "dompurify";
import { replaceAnchors, wrapTables } from "./artifact-dom";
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
  "viewbox width height x y x1 y1 x2 y2 cx cy r rx ry d points transform dx dy fill fill-opacity stroke stroke-width stroke-dasharray stroke-linecap stroke-linejoin opacity text-anchor dominant-baseline font-size font-weight preserveaspectratio";

const PURIFY_CONFIG: Config = {
  ALLOWED_TAGS: `${HTML_TAGS} ${SVG_TAGS} #text`.split(" "),
  ALLOWED_ATTR:
    `class style href role aria-label colspan rowspan start datetime scope ${SVG_ATTRS}`.split(" "),
  // DOMPurify reads "Sales: Q1" as a URI and drops the label.
  ADD_URI_SAFE_ATTR: ["aria-label"],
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

/** Keeps the kit's elements, classes, `--v` bar values and plain SVG shapes, and names what it dropped in `stripped`. */
export function sanitizeArtifactHtml(
  content: string,
  links: readonly ArtifactLink[],
): { fragment: DocumentFragment; stripped: string[]; empty: boolean } {
  // A leading <frameset> leaves the parser no body, and DOMPurify answers null.
  const fragment =
    (DOMPurify.sanitize(content, PURIFY_CONFIG) as unknown as DocumentFragment | null) ??
    document.createDocumentFragment();
  const stripped = new Set<string>();
  for (const removed of DOMPurify.removed) {
    if ("element" in removed) {
      const name = removed.element.nodeName.toLowerCase();
      if (!name.startsWith("#") && !PARSER_TAGS.has(name)) stripped.add(`<${name}>`);
    } else if (removed.attribute && removed.attribute.name !== "xmlns") {
      stripped.add(removed.attribute.name);
    }
  }
  for (const el of fragment.querySelectorAll("*")) sanitizeAttributes(el, stripped);

  for (const anchor of Array.from(fragment.querySelectorAll("a"))) {
    if (anchor.closest("svg")) {
      // A button does not draw inside an SVG, so only the link's content stays.
      anchor.replaceWith(...anchor.childNodes);
      stripped.add("<a> in <svg>");
    } else if (!normalizeHttpsUrl(anchor.getAttribute("href") ?? "")) {
      stripped.add("non-https link");
    }
  }
  replaceAnchors(fragment, links);
  wrapTables(fragment);

  const empty = !fragment.textContent?.trim() && !fragment.querySelector("svg *");
  return { fragment, stripped: [...stripped], empty };
}

const BLOCK_TAGS = new Set("DIV H1 H2 H3 HR LI OL P PRE TABLE TR UL BR".split(" "));
const INLINE_SPACED_TAGS = new Set("B BUTTON CODE EM I SMALL SPAN STRONG TIME".split(" "));

/** The report as plain text: a line per block, a tab between cells, a drawing's label in its place. */
export function artifactHtmlText(root: ParentNode): string {
  const lines: Array<{ text: string; verbatim: boolean }> = [];
  let current = "";
  const flush = (): void => {
    lines.push({ text: current, verbatim: false });
    current = "";
  };
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      current += (node.textContent ?? "").replace(/\s+/g, " ");
      return;
    }
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "PRE") {
      flush();
      const pre = el.cloneNode(true) as Element;
      for (const br of pre.querySelectorAll("br")) br.replaceWith("\n");
      for (const line of (pre.textContent ?? "").replace(/\n$/, "").split("\n")) {
        lines.push({ text: line, verbatim: true });
      }
      flush();
      return;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) flush();
    if (tag.toLowerCase() === "svg") {
      flush();
      const label = el.getAttribute("aria-label")?.trim();
      current = label
        ? label
        : Array.from(el.querySelectorAll("text"))
            .map((text) => (text.textContent ?? "").trim())
            .filter(Boolean)
            .join(" ");
      flush();
      return;
    }
    for (const child of el.childNodes) walk(child);
    if ((tag === "TD" || tag === "TH") && el.nextElementSibling) current += "\t";
    else {
      const next = el.nextSibling;
      if (
        INLINE_SPACED_TAGS.has(tag) &&
        next?.nodeType === Node.ELEMENT_NODE &&
        INLINE_SPACED_TAGS.has((next as Element).tagName)
      ) {
        current += " ";
      }
    }
    if (block) flush();
  };
  for (const child of root.childNodes) walk(child);
  flush();
  const out: string[] = [];
  for (const { text, verbatim } of lines) {
    if (verbatim) {
      out.push(text);
      continue;
    }
    const clean = text
      .replace(/ +/g, " ")
      .replace(/ *\t */g, "\t")
      .replace(/^ | $/g, "")
      .trimEnd();
    if (clean !== "") out.push(clean);
  }
  return out.join("\n");
}
