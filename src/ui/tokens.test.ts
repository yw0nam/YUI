// The token contract covers bundled type, surface roles, and both themes.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const TOKENS = ["src/ui/tokens.css", "src/styles.css"].map((p) => readFileSync(p, "utf8"));
const tokensCss = TOKENS[0];
const stylesCss = TOKENS[1];

function cssFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return path === join("src", "ui", "mocks") ? [] : cssFilesUnder(path);
    }
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

describe("redesign foundation tokens", () => {
  it("declares the font, type-scale, shape, panel-surface, and control tokens", () => {
    for (const name of [
      "--yui-font",
      "--yui-accent-ink",
      "--yui-on-accent",
      "--yui-soft",
      "--yui-control-edge",
      "--yui-avatar-l",
      "--yui-avatar-c",
      "--yui-fs-caption",
      "--yui-fs-sub",
      "--yui-fs-body",
      "--yui-fs-head",
      "--yui-fs-title",
      "--yui-fs-speech",
      "--yui-panel-bg",
      "--yui-group-bg",
      "--yui-hover",
      "--yui-selected",
      "--yui-field",
      "--yui-track",
      "--yui-knob",
      "--yui-knob-shadow",
    ]) {
      expect(tokensCss).toContain(name);
    }
  });

  it("declares five radii", () => {
    expect(tokensCss.match(/--yui-radius[a-z-]*: [^;]+/g)).toEqual([
      "--yui-radius-link: 4px",
      "--yui-radius-control: 10px",
      "--yui-radius-row: 14px",
      "--yui-radius-group: 20px",
      "--yui-radius-pill: 999px",
    ]);
  });

  it("declares the paper look tokens in Dawn and Hearth", () => {
    const [dawn, hearth = ""] = tokensCss.split(':root[data-theme="hearth"]');
    for (const name of [
      "--yui-paper:",
      "--yui-paper-ink:",
      "--yui-paper-accent:",
      "--yui-paper-edge:",
      "--yui-paper-rule:",
      "--yui-paper-margin:",
      "--yui-paper-ring:",
      "--yui-paper-hole:",
      "--yui-paper-rings:",
    ]) {
      expect(dawn).toContain(name);
      expect(hearth).toContain(name);
    }
  });

  it("leaves no literal colour outside the theme tokens", () => {
    const offenders = cssFilesUnder("src")
      .filter((path) => path !== join("src", "ui", "tokens.css"))
      .flatMap((path) =>
        readFileSync(path, "utf8")
          .split("\n")
          .filter(
            (line) =>
              line.includes("%23") ||
              (line.includes("oklch(") && !/^\s*(?:-webkit-)?mask-image:/.test(line)),
          )
          .map((line) => `${path}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it("bundles Pretendard JP and declares each theme color scheme", () => {
    const [dawn, hearth] = tokensCss.split(':root[data-theme="hearth"]');
    expect(dawn).toContain("color-scheme: light;");
    expect(hearth).toContain("color-scheme: dark;");
    expect(stylesCss).toContain('url("/fonts/PretendardJPVariable.woff2")');
    expect(existsSync("public/fonts/PretendardJPVariable.woff2")).toBe(true);
  });

  it("mirrors the DESIGN frontmatter colours in each theme", () => {
    const frontmatter = readFileSync("DESIGN.md", "utf8").split("---")[1];
    const [dawn, hearth] = tokensCss.split(':root[data-theme="hearth"]');
    for (const [section, block] of [
      ["colors", dawn],
      ["colors_hearth", hearth],
    ]) {
      const values = frontmatter.split(`${section}:\n`)[1].split(/\n[^ ]/)[0];
      for (const match of values.matchAll(/^ {2}([a-z-]+): "([^"]+)"/gm)) {
        expect(block).toContain(`--yui-${match[1]}: ${match[2]};`);
      }
    }
  });

  it("declares every Dawn colour token in Hearth", () => {
    const [dawn, hearth = ""] = tokensCss.split(':root[data-theme="hearth"]');
    const hearthNames = [...hearth.matchAll(/(--yui-[a-z-]+):/g)].map((match) => match[1]);
    for (const match of dawn.matchAll(/(--yui-[a-z-]+): ([^;]+);/g)) {
      if (match[2].includes("oklch(") || match[2] === "none") {
        expect(hearthNames).toContain(match[1]);
      }
    }
  });

  it("leaves no raw system-ui font stack outside the token definition", () => {
    const offenders = cssFilesUnder("src")
      .filter((path) => path !== join("src", "ui", "tokens.css"))
      .filter((path) => readFileSync(path, "utf8").includes("system-ui"));
    expect(offenders).toEqual([]);
  });
});

type Rgb = [number, number, number];

/** An `oklch(L C h / a)` value as gamma-encoded sRGB, clipped, and its alpha. */
function parseOklch(value: string): { rgb: Rgb; alpha: number } {
  const [L, C, h, alpha = 1] = value.match(/[\d.]+/g)!.map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encode = (linear: number): number => {
    const v = Math.min(1, Math.max(0, linear));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  };
  const rgb: Rgb = [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
  return { rgb, alpha };
}

/** WCAG 2 contrast ratio of two sRGB colours. */
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [a, b]
    .map((rgb) => {
      const [r, g, bl] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    })
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("measured contrast", () => {
  const TEXT = ["text", "text-dim", "text-mute", "accent-ink", "danger", "ok"];
  const FLOATING_TEXT = ["text", "text-dim", "danger", "ok"];
  const EDGES = ["control-edge", "accent"];
  const [dawn, hearth = ""] = tokensCss.split(':root[data-theme="hearth"]');

  const token = (block: string, name: string): string | undefined =>
    block.match(new RegExp(`--yui-${name}: (oklch\\([^)]*\\))`))?.[1];
  const over = (block: string, name: string, backdrop: Rgb): Rgb => {
    const { rgb, alpha } = parseOklch(token(block, name)!);
    return rgb.map((v, i) => v * alpha + backdrop[i] * (1 - alpha)) as Rgb;
  };
  /** The named colours that read on `ground` below `least`, each with its ratio. */
  const below = (block: string, names: string[], ground: Rgb, on: string, least: number) =>
    names.flatMap((name) => {
      const value = token(block, name);
      const ratio = value ? contrast(parseOklch(value).rgb, ground) : 0;
      return ratio < least ? [`${name} on ${on}: ${ratio.toFixed(2)}`] : [];
    });

  it.each([
    ["Dawn", dawn],
    ["Hearth", hearth],
  ])("holds text at 4.5:1 and control edges at 3:1 in %s", (_theme, block) => {
    const panel = over(block, "panel-bg", [0, 0, 0]);
    const group = over(block, "group-bg", panel);
    const failing = [
      ...below(block, TEXT, panel, "panel-bg", 4.5),
      ...below(block, EDGES, panel, "panel-bg", 3),
      ...below(block, TEXT, group, "group-bg", 4.5),
      ...below(block, EDGES, group, "group-bg", 3),
      ...below(block, ["on-accent"], over(block, "accent", panel), "accent", 4.5),
      ...["scrim", "scrim-strong"].flatMap((plate) => [
        ...below(block, FLOATING_TEXT, over(block, plate, [0, 0, 0]), `${plate} over black`, 4.5),
        ...below(block, FLOATING_TEXT, over(block, plate, [1, 1, 1]), `${plate} over white`, 4.5),
      ]),
    ];

    expect(failing).toEqual([]);
  });

  it.each([
    ["Dawn", dawn],
    ["Hearth", hearth],
  ])("holds the caution row's text at 4.5:1, and its edge and focus ring at 3:1, in %s", (_theme, block) => {
    expect(["caution", "caution-edge"].filter((role) => !token(block, role))).toEqual([]);

    const panel = over(block, "panel-bg", [0, 0, 0]);
    const group = over(block, "group-bg", panel);
    const caution = over(block, "caution", group);
    const failing = [
      ...below(block, ["text"], caution, "caution", 4.5),
      ...below(block, ["accent"], caution, "caution", 3),
      ...below(block, ["caution-edge"], panel, "panel-bg", 3),
      ...below(block, ["caution-edge"], group, "group-bg", 3),
    ];

    expect(failing).toEqual([]);
  });

  // Plum is as dark as the line, so its edge reads against the outline.
  const LINED_FILLS = [
    "rose",
    "blush",
    "peach",
    "butter",
    "mint",
    "sky",
    "lilac",
    "cream",
    "ember",
  ];

  it.each([
    ["Dawn", dawn],
    ["Hearth", hearth],
  ])("holds the sticker icons' line and outline at 3:1 in %s", (theme, block) => {
    const roles = ["line", "outline", "plum", "sun", ...LINED_FILLS].map((role) => `icon-${role}`);
    expect(roles.filter((role) => !token(block, role))).toEqual([]);

    const black: Rgb = [0, 0, 0];
    const outline = over(block, "icon-outline", black);
    const panel = over(block, "panel-bg", black);
    const failing = [
      ...LINED_FILLS.flatMap((fill) =>
        below(block, ["icon-line"], over(block, `icon-${fill}`, black), fill, 3),
      ),
      ...below(block, ["icon-line", "icon-plum"], outline, "outline", 3),
      // On Dawn's light grounds the dark line carries the shape.
      ...(theme === "Hearth"
        ? [
            ...below(block, ["icon-outline"], panel, "panel-bg", 3),
            ...below(block, ["icon-outline"], over(block, "group-bg", panel), "group-bg", 3),
            ...below(block, ["icon-outline"], over(block, "scrim", black), "scrim over black", 3),
          ]
        : []),
    ];

    expect(failing).toEqual([]);
  });
});

describe("DESIGN.md component cards", () => {
  function readCards(): { heading: string; paragraph: string; spec: string; surface: string }[] {
    const lines = readFileSync("DESIGN.md", "utf8").split("\n");
    const cards: { heading: string; paragraph: string; spec: string; surface: string }[] = [];
    for (let i = lines.indexOf("## 5. Components"); i < lines.length; i++) {
      if (lines[i].startsWith("### Named Rules")) break;
      if (!lines[i].startsWith("### ")) continue;
      const end = lines.findIndex((line, j) => j > i && line.startsWith("#"));
      const body = lines.slice(i + 1, end);
      const bullet = (marker: string): string | undefined =>
        body.find((line) => line.startsWith(`- **${marker}:**`));
      const spec = bullet("Spec")?.match(/\((.+)\)/)?.[1] ?? "";
      const surface = bullet("Surface")?.match(/`(.+)`/)?.[1] ?? "";
      const paragraph = body
        .slice(
          0,
          body.findIndex((line) => line.startsWith("- ")),
        )
        .join("\n")
        .trim();
      cards.push({ heading: lines[i].slice(4), paragraph, spec, surface });
    }
    return cards;
  }

  const cards = readCards();

  it("links each card to an existing Spec file and Surface folder", () => {
    for (const { heading, spec, surface } of cards) {
      expect(existsSync(spec), `${heading}: Spec file does not exist: ${spec}`).toBe(true);
      expect(
        existsSync(surface) && statSync(surface).isDirectory(),
        `${heading}: Surface folder does not exist: ${surface}`,
      ).toBe(true);
    }
  });

  it("opens each card with the first words of its Spec file", () => {
    for (const { heading, paragraph, spec } of cards) {
      expect(paragraph.length, `${heading}: the card has no paragraph`).toBeGreaterThan(0);
      const body = readFileSync(spec, "utf8").split("\n").slice(1).join("\n").replace(/^\n+/, "");
      expect(
        body.startsWith(paragraph),
        `${heading}: the card paragraph is not the start of ${spec}`,
      ).toBe(true);
    }
  });

  it("titles each Spec file with its card heading and leaves no file without a card", () => {
    for (const { heading, spec } of cards) {
      expect(
        readFileSync(spec, "utf8").split("\n")[0],
        `${heading}: ${spec} must open with "# ${heading}"`,
      ).toBe(`# ${heading}`);
    }
    const files = readdirSync("docs/agent-guide/design")
      .filter((name) => name.endsWith(".md"))
      .sort();
    expect(files, "design files without a card").toEqual(
      cards.map((card) => card.spec.split("/").pop()).sort(),
    );
  });
});
