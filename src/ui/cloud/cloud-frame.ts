/** The cloud frame: an SVG outline behind a surface's content, redrawn as the surface resizes. */
import { CLOUD_MARGIN, type CloudPathOptions, cloudPath } from "./cloud-path";
import "./cloud.css";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The tail: two puffs at +4/+16, rising 14/32px off the top edge, radii 7/4.5. */
const TAIL = [
  { dx: 4, dy: -14, r: 7 },
  { dx: 16, dy: -32, r: 4.5 },
] as const;

/** The tail leaves the box 70% along its top edge, rising rightward; leaning left mirrors it to 30%. */
const TAIL_AT = 0.7;

function pathOf(className: string): SVGPathElement {
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("class", className);
  return path;
}

/** The outline's puff options; `tail: false` draws it without the tail. */
type CloudFrameOptions = Omit<CloudPathOptions, "x" | "y"> & { tail?: boolean };

export function mountCloudFrame(
  host: HTMLElement,
  { tail: withTail = true, ...outline }: CloudFrameOptions = {},
): {
  /** Leans the tail toward a side; its puffs rise again on a change. */
  setTail(side: "left" | "right"): void;
  dispose(): void;
} {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.classList.add("yui-cloud");
  svg.setAttribute("aria-hidden", "true");

  const shape = pathOf("yui-cloud__shape");
  // A stroke-only twin of the outline in its own SVG above it, out of the shadow's filter; its opacity is the live emphasis of the line.
  const glow = document.createElementNS(SVG_NS, "svg");
  glow.classList.add("yui-cloud-glow");
  glow.setAttribute("aria-hidden", "true");
  const line = pathOf("yui-cloud__line");
  glow.append(line);
  const tail = document.createElementNS(SVG_NS, "g");
  tail.classList.add("yui-cloud__tail");
  // The puffs keep their elements across a redraw, so their entrance does not replay on a resize.
  const puffs = TAIL.map(() => pathOf("yui-cloud__puff"));
  tail.append(...puffs);
  svg.append(shape);
  if (withTail) svg.append(tail);
  host.prepend(svg, glow);
  let side: "left" | "right" = "right";

  // A puff's size never changes with the host, so its path is built once; a resize only moves
  // the tail, as the group's transform.
  TAIL.forEach(({ dx, dy, r }, i) => {
    puffs[i]!.setAttribute(
      "d",
      // A puff: spacing 5px floor or 90% of the radius, lift 1.05, jitter 0.2, seed r×13.
      cloudPath(r * 2, r * 2, {
        x: dx - r,
        y: dy - r,
        spacing: Math.max(5, r * 0.9),
        lift: 1.05,
        corner: r,
        jitter: 0.2,
        seed: Math.round(r * 13),
      }),
    );
  });

  function draw(): void {
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    if (!width || !height) return;
    const boxWidth = width + CLOUD_MARGIN * 2;
    const boxHeight = height + CLOUD_MARGIN * 2;
    for (const layer of [svg, glow]) {
      layer.setAttribute("viewBox", `0 0 ${boxWidth} ${boxHeight}`);
      layer.style.left = `${-CLOUD_MARGIN}px`;
      layer.style.top = `${-CLOUD_MARGIN}px`;
      layer.style.width = `${boxWidth}px`;
      layer.style.height = `${boxHeight}px`;
    }

    const d = cloudPath(width, height, { ...outline, x: CLOUD_MARGIN, y: CLOUD_MARGIN });
    shape.setAttribute("d", d);
    line.setAttribute("d", d);
    const at = side === "left" ? 1 - TAIL_AT : TAIL_AT;
    const mirror = side === "left" ? " scale(-1 1)" : "";
    tail.setAttribute(
      "transform",
      `translate(${CLOUD_MARGIN + width * at} ${CLOUD_MARGIN})${mirror}`,
    );
  }

  // Environments without ResizeObserver (jsdom) get one draw at mount and never redraw.
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(draw) : null;
  observer?.observe(host);
  draw();

  return {
    setTail(next) {
      if (next === side) return;
      side = next;
      draw();
      // Restarting the running entrance replays it on the new side; a hidden bubble runs none.
      for (const puff of puffs) {
        for (const animation of puff.getAnimations?.() ?? []) {
          animation.cancel();
          animation.play();
        }
      }
    },
    dispose() {
      observer?.disconnect();
      svg.remove();
      glow.remove();
    },
  };
}
