// Layout and colour checks for HTML reports in the Artifact window across standard and compact widths.
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../styles.css";
import type { ArtifactLink } from "../../io/artifact-types";
import { createArtifactWindowView } from "../window/artifact-window-view";

const disposers: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--yui-text-scale");
});

interface MountOptions {
  theme?: "dawn" | "hearth";
  width?: 436 | 356;
  scale?: number;
  links?: ArtifactLink[];
  kind?: "html" | "markdown";
}

async function mountReport(content: string, opts: MountOptions = {}): Promise<HTMLElement> {
  const { theme = "dawn", width = 436, scale = 1, links = [], kind = "html" } = opts;
  await page.viewport(width, 576);
  if (theme === "hearth") document.documentElement.dataset.theme = "hearth";
  else delete document.documentElement.dataset.theme;
  if (scale !== 1) document.documentElement.style.setProperty("--yui-text-scale", String(scale));
  else document.documentElement.style.removeProperty("--yui-text-scale");

  document.body.innerHTML = '<div id="app"></div>';
  const mount = document.querySelector<HTMLElement>("#app")!;
  const view = createArtifactWindowView({ mount, startDragging: () => {} });
  disposers.push(() => view.dispose());
  view.show({
    id: "r1",
    title: "Report",
    kind,
    content,
    shownAt: Date.UTC(2026, 11, 22, 12, 0),
    updated: false,
    version: 1,
    generation: 1,
    name: "Haneul",
    links,
  });
  view.enter("right");
  await document.fonts.ready;
  for (const anim of document.getAnimations()) anim.finish();
  await new Promise(requestAnimationFrame);
  return mount.querySelector<HTMLElement>(".yui-report, .yui-artifact__prose")!;
}

/** Rasterises any CSS colour (including oklch) onto a 1px canvas to read rendered sRGB bytes. */
function sampleRgb(fg: string, bg?: string): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1, 1);
  }
  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!];
}

function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const lum = (rgb: [number, number, number]) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const l1 = lum(fg);
  const l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

it.each([
  ["dawn", [46, 36, 29]],
  ["hearth", [243, 238, 230]],
] as const)("draws an svg with no fill in the theme text colour (%s) while keeping explicit fill=none", async (theme, expectedRgb) => {
  const report = await mountReport(
    '<svg viewBox="0 0 80 24" role="img" aria-label="plain"><text x="0" y="16">Hello</text></svg>' +
      '<svg viewBox="0 0 40 20" fill="none" role="img" aria-label="outlined"><path d="M0 10 L40 10" stroke="currentColor"/></svg>',
    { theme },
  );
  const [plainSvg, outlinedSvg] = Array.from(report.querySelectorAll("svg"));
  const text = plainSvg!.querySelector("text")!;
  const sheetBg = getComputedStyle(document.querySelector(".yui-artifact-window")!).backgroundColor;
  const fillRgb = sampleRgb(getComputedStyle(text).fill);
  expect(fillRgb).toEqual(expectedRgb);
  expect(contrastRatio(fillRgb, sampleRgb(sheetBg))).toBeGreaterThanOrEqual(4.5);
  expect(getComputedStyle(outlinedSvg!).fill).toBe("none");
});

function lineCount(el: Element): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getClientRects().length;
}

it.each([
  [436, 1, false],
  [356, 1, true],
  [436, 1.4, true],
] as const)("keeps .stats figures unbroken and wraps onto a flush second row (%ipx, scale %s)", async (width, scale, mustWrap) => {
  const report = await mountReport(
    '<div class="stats">' +
      "<div><strong>12,480원</strong><small>오늘</small></div>" +
      "<div><strong>$1,204.50</strong><small>월 합계</small></div>" +
      "<div><strong>98.2%</strong><small>통과율</small></div>" +
      "<div><strong>31</strong><small>완료</small></div>" +
      "</div>",
    { width, scale },
  );
  const stats = report.querySelector<HTMLElement>(".stats")!;
  const statsRect = stats.getBoundingClientRect();
  const items = Array.from(stats.children) as HTMLElement[];

  for (const item of items) {
    const strong = item.querySelector("strong")!;
    expect(lineCount(strong)).toBe(1);
    expect(item.getBoundingClientRect().right).toBeLessThanOrEqual(statsRect.right + 1);
    expect(getComputedStyle(item).borderLeftWidth).toBe("0px");
    expect(getComputedStyle(item).paddingLeft).toBe("0px");
  }

  const rowTops = [...new Set(items.map((el) => Math.round(el.getBoundingClientRect().top)))];
  if (mustWrap) expect(rowTops.length).toBeGreaterThanOrEqual(2);
  if (rowTops.length >= 2) {
    const secondRowFirst = items.find(
      (el) => Math.round(el.getBoundingClientRect().top) === rowTops[1],
    )!;
    expect(
      Math.abs(secondRowFirst.getBoundingClientRect().left - statsRect.left),
    ).toBeLessThanOrEqual(1);
  }
});

it("wraps a figure longer than the report instead of cutting it", async () => {
  const report = await mountReport(
    '<div class="stats"><div><strong>₩12,480,000,000 (예상 최대치)</strong><small>총액</small></div></div>',
    { width: 356, scale: 1.4 },
  );
  const strong = report.querySelector("strong")!;
  expect(strong.scrollWidth).toBeLessThanOrEqual(strong.clientWidth);
  expect(strong.getBoundingClientRect().right).toBeLessThanOrEqual(
    report.getBoundingClientRect().right,
  );
});

it("wraps a long link label in a Markdown sheet", async () => {
  const url = "https://example.com/very/long/unbreakable/segment/for/wrapping/check/in/the/sheet";
  const sheet = await mountReport(`<${url}>`, { kind: "markdown", links: [{ id: "l0", url }] });
  expect(
    sheet.querySelector(".yui-artifact__ext-link")!.getBoundingClientRect().right,
  ).toBeLessThanOrEqual(sheet.getBoundingClientRect().right + 1);
});

it.each([
  436, 356,
] as const)("wraps long link labels and long .tag pills inside the report edge (%ipx)", async (width) => {
  const report = await mountReport(
    '<p><a href="https://example.com/long">https://example.com/very/long/unbreakable/segment/for/wrapping/check/in/report</a></p>' +
      '<p><a href="https://example.com/words">A very long link label with many words that must wrap cleanly inside the report column</a></p>' +
      '<p><span class="tag">waiting-for-external-verification-and-final-signoff-from-release-engineering</span></p>',
    {
      width,
      links: [
        { id: "l0", url: "https://example.com/long" },
        { id: "l1", url: "https://example.com/words" },
      ],
    },
  );
  const body = document.querySelector<HTMLElement>(".yui-artifact__body")!;
  const reportRect = report.getBoundingClientRect();
  const links = Array.from(report.querySelectorAll<HTMLElement>(".yui-artifact__ext-link"));
  const tag = report.querySelector<HTMLElement>(".tag")!;

  expect(links.length).toBe(2);
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  for (const el of [...links, tag]) {
    expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(reportRect.right + 1);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth + 1);
    expect(lineCount(el)).toBeGreaterThanOrEqual(2);
  }
});

it("keeps link focus rings unclipped on the first line, last line and inside .bars and .cols", async () => {
  const report = await mountReport(
    '<p><a href="https://example.com/first">First link</a></p>' +
      '<div class="cols"><div><b><a href="https://example.com/col">4</a></b><i style="--v:60"></i><span>Mon</span></div></div>' +
      '<div class="bars"><div><span><a href="https://example.com/bar">Bar link</a></span><i style="--v:60"></i><b>60</b></div></div>' +
      '<p><a href="https://example.com/last">Last link</a></p>',
    {
      links: [
        { id: "l0", url: "https://example.com/first" },
        { id: "l1", url: "https://example.com/bar" },
        { id: "l2", url: "https://example.com/last" },
        { id: "l3", url: "https://example.com/col" },
      ],
    },
  );
  const body = document.querySelector<HTMLElement>(".yui-artifact__body")!;
  const bodyRect = body.getBoundingClientRect();
  // .yui-artifact__ext-link:focus-visible draws a 2px outline at 2px offset (4px halo).
  const ring = 4;

  const links = Array.from(report.querySelectorAll<HTMLElement>(".yui-artifact__ext-link"));
  expect(links.length).toBe(4);

  for (const link of links) {
    const rect = link.getBoundingClientRect();
    expect(rect.top - ring).toBeGreaterThanOrEqual(bodyRect.top);
    expect(rect.bottom + ring).toBeLessThanOrEqual(bodyRect.bottom);
    expect(rect.left - ring).toBeGreaterThanOrEqual(bodyRect.left);
    expect(rect.right + ring).toBeLessThanOrEqual(bodyRect.right);

    for (let el = link.parentElement; el && el !== body; el = el.parentElement) {
      const style = getComputedStyle(el);
      const clips =
        /\b(?:paint|strict|content)\b/.test(style.contain) ||
        style.overflowX !== "visible" ||
        style.overflowY !== "visible";
      if (!clips) continue;
      const box = el.getBoundingClientRect();
      expect(rect.top - ring).toBeGreaterThanOrEqual(box.top);
      expect(rect.bottom + ring).toBeLessThanOrEqual(box.bottom);
      expect(rect.left - ring).toBeGreaterThanOrEqual(box.left);
      expect(rect.right + ring).toBeLessThanOrEqual(box.right);
    }
  }
});

it.each([
  436, 356,
] as const)("wraps .bars labels without colliding with bars, aligns all bars at one x, and scales the label track with text size (%ipx)", async (width) => {
  const html =
    '<div class="bars" aria-label="breakdown">' +
    '<div><span>식비</span><i style="--v:100"></i><b>42만</b></div>' +
    '<div><span>Authentication</span><i style="--v:60"></i><b>25만</b></div>' +
    '<div><span>External API Gateway Latency</span><i style="--v:30"></i><b>6만 5천</b></div>' +
    "</div>";

  const measure = async (scale: number) => {
    const report = await mountReport(html, { width, scale });
    const rows = Array.from(report.querySelectorAll<HTMLElement>(".bars > *"));
    const spans = rows.map((row) => row.querySelector<HTMLElement>("span")!);
    const bars = rows.map((row) => row.querySelector<HTMLElement>("i")!);
    const firstBarLeft = bars[0]!.getBoundingClientRect().left;
    const reportLeft = report.getBoundingClientRect().left;

    for (let i = 0; i < rows.length; i++) {
      const spanRect = spans[i]!.getBoundingClientRect();
      const barRect = bars[i]!.getBoundingClientRect();
      expect(spans[i]!.scrollWidth).toBeLessThanOrEqual(spans[i]!.clientWidth + 1);
      expect(spanRect.right).toBeLessThanOrEqual(barRect.left);
      expect(Math.abs(barRect.left - firstBarLeft)).toBeLessThanOrEqual(1);
      expect(barRect.width).toBeGreaterThanOrEqual(40);
    }
    expect(lineCount(spans[2]!)).toBeGreaterThanOrEqual(2);
    return firstBarLeft - reportLeft;
  };

  const track100 = await measure(1);
  const track140 = await measure(1.4);
  expect(track140).toBeGreaterThan(track100 * 1.2);
});

it.each([
  436, 356,
] as const)("scrolls twelve wide .cols sideways inside itself without overlapping labels (%ipx)", async (width) => {
  const items = Array.from(
    { length: 12 },
    (_, i) => `<div><b>12,480</b><i style="--v:${(i + 1) * 8}"></i><span>M${i + 1}</span></div>`,
  ).join("");
  const report = await mountReport(`<div class="cols" aria-label="monthly">${items}</div>`, {
    width,
  });
  const body = document.querySelector<HTMLElement>(".yui-artifact__body")!;
  const cols = report.querySelector<HTMLElement>(".cols")!;
  const values = Array.from(cols.querySelectorAll<HTMLElement>("b"));
  const labels = Array.from(cols.querySelectorAll<HTMLElement>("span"));

  expect(cols.scrollWidth).toBeGreaterThan(cols.clientWidth);
  cols.scrollLeft = 20;
  expect(cols.scrollLeft).toBeGreaterThan(0);
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  for (let i = 0; i < values.length; i++) {
    expect(lineCount(values[i]!)).toBe(1);
    if (i > 0) {
      expect(values[i - 1]!.getBoundingClientRect().right).toBeLessThanOrEqual(
        values[i]!.getBoundingClientRect().left,
      );
      expect(labels[i - 1]!.getBoundingClientRect().right).toBeLessThanOrEqual(
        labels[i]!.getBoundingClientRect().left,
      );
    }
  }
});

it("clears first/last block margins for any class and drops redundant h2 top rules", async () => {
  const edgeReport = await mountReport(
    '<div class="callout hi"><p>Lead</p></div><ul class="list"><li>End</li></ul>',
  );
  expect(getComputedStyle(edgeReport.firstElementChild!).marginTop).toBe("0px");
  expect(getComputedStyle(edgeReport.lastElementChild!).marginBottom).toBe("0px");

  const headingReport = await mountReport(
    "<h2>First</h2>" +
      '<div class="stats"><div><strong>1</strong><small>a</small></div></div>' +
      "<h2>After stats</h2>" +
      "<table><tr><th>A</th></tr><tr><td>1</td></tr></table>" +
      "<h2>After table</h2>" +
      "<hr>" +
      "<h2>After hr</h2>" +
      "<p>Body</p>" +
      "<h2>After p</h2>",
  );
  const headings = Array.from(headingReport.querySelectorAll("h2"));
  expect(headings.length).toBe(5);
  expect(getComputedStyle(headings[0]!).marginTop).toBe("0px");
  for (const h2 of headings.slice(0, 4)) {
    expect(getComputedStyle(h2).borderTopWidth).toBe("0px");
    expect(getComputedStyle(h2).paddingTop).toBe("0px");
  }
  expect(getComputedStyle(headings[4]!).borderTopWidth).toBe("1px");
  expect(getComputedStyle(headings[4]!).paddingTop).toBe("11px");
});

it("caps h1 at the 14px window title size and draws hr as a 1px solid hairline", async () => {
  const report = await mountReport("<h1>Heading</h1><p>Before</p><hr><p>After</p>");
  const title = document.querySelector<HTMLElement>(".yui-artifact__title")!;
  const head = document.querySelector<HTMLElement>(".yui-artifact__head")!;
  const h1 = report.querySelector<HTMLElement>("h1")!;
  const hr = report.querySelector<HTMLElement>("hr")!;

  expect(getComputedStyle(title).fontSize).toBe("14px");
  expect(getComputedStyle(h1).fontSize).toBe("14px");

  const hrStyle = getComputedStyle(hr);
  expect(hrStyle.borderTopWidth).toBe("1px");
  expect(hrStyle.borderTopStyle).toBe("solid");
  expect(hrStyle.borderBottomWidth).toBe("0px");
  expect(hrStyle.borderLeftWidth).toBe("0px");
  expect(hrStyle.borderRightWidth).toBe("0px");
  expect(hrStyle.borderTopColor).toBe(getComputedStyle(head).borderBottomColor);
});

it("drives type sizes and radii from --yui-fs-* and --yui-radius-* tokens while keeping the 21px stat figure", async () => {
  const report = await mountReport(
    "<h2>Head</h2><h3>Sub</h3>" +
      '<p>Body <small>note</small> <code>fn()</code> <span class="tag">ok</span></p>' +
      "<pre>code</pre>" +
      '<p class="muted">quiet</p>' +
      "<table><tr><th>A</th></tr><tr><td>1</td></tr></table>" +
      '<div class="stats"><div><strong>42</strong><small>n</small></div></div>' +
      '<ol class="timeline"><li><time>09:00</time><div>hi</div></li></ol>' +
      '<div class="bars"><div><span>a</span><i style="--v:50"></i><b>1</b></div></div>' +
      '<div class="cols"><div><b>1</b><i style="--v:50"></i><span>a</span></div></div>',
  );
  const h2 = report.querySelector("h2")!;
  expect(getComputedStyle(h2).fontSize).toBe("14px");

  const rootStyle = document.documentElement.style;
  const overrides: [string, string][] = [
    ["--yui-fs-head", "16px"],
    ["--yui-fs-body", "15px"],
    ["--yui-fs-sub", "11px"],
    ["--yui-radius-link", "5px"],
    ["--yui-radius-pill", "12px"],
  ];
  try {
    for (const [k, v] of overrides) rootStyle.setProperty(k, v);
    expect(getComputedStyle(h2).fontSize).toBe("16px");
    expect(getComputedStyle(report).fontSize).toBe("15px");
    expect(getComputedStyle(report.querySelector("h3")!).fontSize).toBe("15px");
    for (const sel of [
      "pre",
      "small",
      "code",
      "table",
      ".timeline time",
      ".bars",
      ".cols",
      ".tag",
      ".muted",
    ]) {
      expect(getComputedStyle(report.querySelector(sel)!).fontSize).toBe("11px");
    }
    expect(getComputedStyle(report.querySelector("code")!).borderTopLeftRadius).toBe("5px");
    expect(getComputedStyle(report.querySelector(".bars i")!).borderTopLeftRadius).toBe("5px");
    expect(getComputedStyle(report.querySelector(".tag")!).borderTopLeftRadius).toBe("12px");
    expect(getComputedStyle(report.querySelector(".stats strong")!).fontSize).toBe("21px");
  } finally {
    for (const [k] of overrides) rootStyle.removeProperty(k);
  }
});

it.each([
  "dawn",
  "hearth",
] as const)("pads table cells 8px 10px and keeps .cols span >= 4.5:1 in a highlight (%s)", async (theme) => {
  const report = await mountReport(
    "<table><tr><th>Col</th></tr><tr><td>Val</td></tr></table>" +
      '<div class="callout hi"><div class="cols"><div class="hi"><b>10</b><i style="--v:80"></i><span>Mon</span></div></div></div>',
    { theme },
  );
  expect(getComputedStyle(report.querySelector("th")!).padding).toBe("8px 10px");
  expect(getComputedStyle(report.querySelector("td")!).padding).toBe("8px 10px");

  const sheetBg = getComputedStyle(document.querySelector(".yui-artifact-window")!).backgroundColor;
  const callout = report.querySelector<HTMLElement>(".callout.hi")!;
  const hiBg = sampleRgb(getComputedStyle(callout).backgroundColor, sheetBg);
  const labelFg = sampleRgb(getComputedStyle(report.querySelector(".cols span")!).color);
  expect(contrastRatio(labelFg, hiBg)).toBeGreaterThanOrEqual(4.5);
});

it("scrolls a wide table inside its wrapper instead of breaking words mid-letter at 356px and 1.4x", async () => {
  const report = await mountReport(
    '<table><thead><tr><th></th><th>Markdown</th><th class="hi">정적 HTML</th><th>A2UI</th><th>MCP Apps</th></tr></thead>' +
      '<tbody><tr><td><strong>차트</strong></td><td>안 됨</td><td class="hi"><strong>SVG로 됨</strong></td><td>직접 구현</td><td>됨</td></tr></tbody></table>',
    { width: 356, scale: 1.4 },
  );
  const wrap = report.querySelector<HTMLElement>(".yui-artifact__table-wrap")!;
  const markdownTh = report.querySelectorAll("th")[1]!;
  expect(lineCount(markdownTh)).toBe(1);
  expect(wrap.scrollWidth).toBeGreaterThan(wrap.clientWidth);
});
