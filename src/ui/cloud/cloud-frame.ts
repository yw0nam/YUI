/** The cloud frame: an SVG outline behind a surface's content, redrawn as the surface resizes. */
import { CLOUD_MARGIN, cloudPath } from "./cloud-path";
import "./cloud.css";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The tail's puffs, rising off the box's top edge toward her face. */
const TAIL = [
  { dx: 4, dy: -14, r: 7 },
  { dx: 16, dy: -32, r: 4.5 },
  { dx: 28, dy: -50, r: 3 },
] as const;

/** Where along the top edge the tail leaves the box. */
const TAIL_AT = 0.7;

function pathOf(className: string): SVGPathElement {
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("class", className);
  return path;
}

export function mountCloudFrame(host: HTMLElement): { dispose(): void } {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.classList.add("yui-cloud");
  svg.setAttribute("aria-hidden", "true");

  const shape = pathOf("yui-cloud__shape");
  const tail = document.createElementNS(SVG_NS, "g");
  tail.classList.add("yui-cloud__tail");
  // The puffs keep their elements across a redraw, so their entrance does not replay on a resize.
  const puffs = TAIL.map(() => pathOf("yui-cloud__puff"));
  tail.append(...puffs);
  svg.append(shape, tail);
  host.prepend(svg);

  function draw(): void {
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    if (!width || !height) return;
    const boxWidth = width + CLOUD_MARGIN * 2;
    const boxHeight = height + CLOUD_MARGIN * 2;
    svg.setAttribute("viewBox", `0 0 ${boxWidth} ${boxHeight}`);
    svg.style.left = `${-CLOUD_MARGIN}px`;
    svg.style.top = `${-CLOUD_MARGIN}px`;
    svg.style.width = `${boxWidth}px`;
    svg.style.height = `${boxHeight}px`;

    shape.setAttribute("d", cloudPath(width, height, { x: CLOUD_MARGIN, y: CLOUD_MARGIN }));
    const tailX = CLOUD_MARGIN + width * TAIL_AT;
    TAIL.forEach(({ dx, dy, r }, i) => {
      puffs[i]!.setAttribute(
        "d",
        cloudPath(r * 2, r * 2, {
          x: tailX + dx - r,
          y: CLOUD_MARGIN + dy - r,
          spacing: Math.max(5, r * 0.9),
          lift: 1.05,
          corner: r,
          jitter: 0.2,
          seed: Math.round(r * 13),
        }),
      );
    });
  }

  // Environments without ResizeObserver (jsdom) get one draw at mount and never redraw.
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null;
  observer?.observe(host);
  draw();

  return {
    dispose() {
      observer?.disconnect();
      svg.remove();
    },
  };
}
