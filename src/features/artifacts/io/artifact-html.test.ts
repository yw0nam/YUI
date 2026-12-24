// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import guideText from "../../../io/guide/artifact-html.md?raw";
import { artifactHtmlText, sanitizeArtifactHtml } from "./artifact-html";

function render(content: string, links: { id: string; url: string }[] = []) {
  const result = sanitizeArtifactHtml(content, links);
  const root = document.createElement("div");
  root.append(result.fragment);
  return { root, stripped: result.stripped, empty: result.empty };
}

describe("sanitizeArtifactHtml", () => {
  it("keeps the kit's classes, bar values, SVG shapes and labels, and reports nothing", () => {
    const { root, stripped, empty } = render(
      '<div class="cols" aria-label="merges"><div class="hi"><b>10</b><i style="--v:70"></i><span>19</span></div></div>' +
        '<svg viewBox="0 0 10 10" role="img" aria-label="trend"><rect width="4" height="4" fill="var(--accent)"/></svg>',
    );
    expect(stripped).toEqual([]);
    expect(empty).toBe(false);
    expect(root.querySelector(".cols")?.getAttribute("aria-label")).toBe("merges");
    expect(root.querySelector("i")?.style.getPropertyValue("--v")).toBe("70");
    expect(root.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 10 10");
    expect(root.querySelector("rect")?.getAttribute("fill")).toBe("var(--accent)");
  });

  it("drops script, style, media, controls, free CSS, unknown classes and url() paint, and names them", () => {
    const { root, stripped } = render(
      "<style>p{color:red}</style><script>alert(1)</script><img src='https://evil.example/a.png'>" +
        '<button onclick="x()">Allow</button>' +
        '<p class="card muted yui-artifact__close" style="position:fixed;background:url(https://evil.example/b)">Body</p>' +
        '<svg><rect width="1" height="1" fill="url(https://evil.example/c#a)"/></svg>',
    );
    expect(root.querySelector("style, script, img, button, [onclick]")).toBeNull();
    expect(root.innerHTML).not.toContain("evil.example");
    const kept = root.querySelector("p")!;
    expect(kept.classList.contains("muted")).toBe(true);
    expect(kept.classList.contains("card")).toBe(false);
    expect(kept.classList.contains("yui-artifact__close")).toBe(false);
    expect(root.querySelector("p")?.hasAttribute("style")).toBe(false);
    for (const name of ["<style>", "<script>", "<img>", "<button>", 'class "card"', "style"]) {
      expect(stripped).toContain(name);
    }
  });

  it("turns a listed https link into a link button that names its address, and any other link into text", () => {
    const { root } = render(
      '<a href="https://example.com/ok">ok</a> <a href="javascript:alert(1)">bad</a>',
      [{ id: "l0", url: "https://example.com/ok" }],
    );
    const button = root.querySelector<HTMLButtonElement>("[data-artifact-link-id='l0']");
    expect(button?.title).toBe("https://example.com/ok");
    expect(root.querySelector("a")).toBeNull();
    expect(root.textContent).toContain("bad");
  });

  it("keeps the anchor's kit classes on its link button", () => {
    const { root, stripped } = render('<a href="https://example.com/ok" class="tag ok">ok</a>', [
      { id: "l0", url: "https://example.com/ok" },
    ]);
    const button = root.querySelector<HTMLButtonElement>("[data-artifact-link-id='l0']");
    expect(stripped).toEqual([]);
    expect(
      ["yui-artifact__ext-link", "tag", "ok"].filter((name) => !button?.classList.contains(name)),
    ).toEqual([]);
  });

  it("drops an svg xmlns without naming it", () => {
    const { root, stripped } = render(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0"/></svg>',
    );
    expect(stripped).toEqual([]);
    expect(root.querySelector("svg")?.hasAttribute("xmlns")).toBe(false);
  });

  it("keeps the svg aspect ratio and table header scope attributes", () => {
    const { root, stripped } = render(
      '<svg viewBox="0 0 10 10" preserveAspectRatio="xMidYMid meet"><path d="M0 0"/></svg>' +
        '<table><tr><th scope="col">Day</th></tr></table>',
    );
    expect(stripped).toEqual([]);
    expect(root.querySelector("svg")?.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    expect(root.querySelector("th")?.getAttribute("scope")).toBe("col");
  });

  it("keeps a label that holds a colon", () => {
    const { root, stripped } = render('<svg aria-label="Sales: Q1 up"><path d="M0 0"/></svg>');
    expect(root.querySelector("svg")?.getAttribute("aria-label")).toBe("Sales: Q1 up");
    expect(stripped).toEqual([]);
  });

  it("names a link it cannot open, and keeps the text of a link inside a drawing", () => {
    expect(render('<a href="http://example.com">x</a>').stripped).toEqual(["non-https link"]);
    expect(render('<a href="https://example.com">x</a>').stripped).toEqual([]);
    const { root, stripped } = render(
      '<svg><a href="https://example.com"><text>Q1</text></a></svg>',
      [{ id: "l0", url: "https://example.com/" }],
    );
    expect(root.querySelector("svg > text")?.textContent).toBe("Q1");
    expect(stripped).toEqual(["<a> in <svg>"]);
  });

  it.each([
    ["an unknown-only class", '<p class="card">x</p>', "<p>x</p>", ['class "card"']],
    [
      "a css-escaped url() fill",
      '<svg><rect width="1" height="1" fill="u\\72l(https://evil.example/#a)"/></svg>',
      '<svg><rect width="1" height="1"></rect></svg>',
      ["fill"],
    ],
    [
      "author data and aria-hidden attributes",
      '<span data-artifact-link-id="l0" aria-hidden="true">x</span>',
      "<span>x</span>",
      ["aria-hidden", "data-artifact-link-id"],
    ],
  ])("drops %s and names it", (_name, html, expectedHtml, expectedStripped) => {
    const { root, stripped } = render(html);
    expect(root.innerHTML).toBe(expectedHtml);
    expect(stripped).toEqual(expectedStripped);
  });

  it("caps a bar value above 100 at 100", () => {
    const { root, stripped } = render('<i style="--v:250"></i>');
    expect(root.querySelector("i")?.style.getPropertyValue("--v")).toBe("100");
    expect(stripped).toEqual([]);
  });

  it("treats a drawing with no text as content and whitespace alone as empty", () => {
    expect(render('<svg><path d="M0 0"/></svg>').empty).toBe(false);
    expect(render("<p>   </p>").empty).toBe(true);
  });

  it("wraps a table in a horizontal scroll container", () => {
    const { root } = render("<table><tr><td>x</td></tr></table>");
    expect(root.querySelector(".yui-artifact__table-wrap > table")).not.toBeNull();
  });

  it("calls a fragment with nothing to show empty", () => {
    expect(render("<script>alert(1)</script><style>p{}</style>").empty).toBe(true);
  });
});

describe("artifact kit parity", () => {
  const section = (heading: string): string => {
    const start = guideText.indexOf(`## ${heading}`);
    const next = guideText.indexOf("\n## ", start + 3);
    return guideText.slice(start, next === -1 ? undefined : next);
  };
  const classes = [
    ...new Set(
      Array.from(section("Classes").matchAll(/`\.([a-zA-Z][\w-]*)`/g), (match) => match[1]!),
    ),
  ];
  const variables = [
    ...new Set(Array.from(section("Variables").matchAll(/`(--[\w-]+)`/g), (match) => match[1]!)),
  ];
  const bareTags = Array.from(
    section("Bare Elements").matchAll(/`([a-z][a-z0-9]*)`/g),
    (match) => match[1]!,
  );
  // Vitest replaces CSS `?raw` imports with an empty module, so the file is read directly.
  const cssText = readFileSync(resolve(__dirname, "../ui/report/artifact-report.css"), "utf8");
  const cssClasses = new Set(
    Array.from(
      cssText.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-zA-Z_-][\w-]*)/g),
      (match) => match[1]!,
    ),
  );

  it("parses the guide's kit counts", () => {
    expect(classes).toHaveLength(12);
    expect(variables).toHaveLength(14);
    expect(bareTags).toHaveLength(9);
  });

  it("keeps every guide class and bare element, and defines every variable", () => {
    for (const name of classes) {
      const { root, stripped } = render(`<div class="${name}">x</div>`);
      expect(stripped, name).toEqual([]);
      expect(root.querySelector(`.${name}`), name).not.toBeNull();
      expect(cssClasses.has(name), name).toBe(true);
    }
    for (const name of variables) {
      expect(cssText.includes(`${name}:`), name).toBe(true);
    }
    const markup: Record<string, string> = {
      h2: "<h2>x</h2>",
      p: "<p>x</p>",
      small: "<small>x</small>",
      strong: "<strong>x</strong>",
      code: "<code>x</code>",
      a: '<a href="https://example.com/">x</a>',
      ul: "<ul><li>x</li></ul>",
      ol: "<ol><li>x</li></ol>",
      table: "<table><tr><td>x</td></tr></table>",
    };
    for (const tag of bareTags) {
      const { root, stripped } = render(markup[tag] ?? `<${tag}>x</${tag}>`);
      expect(stripped, tag).toEqual([]);
      expect(root.textContent, tag).toContain("x");
      if (tag !== "a") expect(root.querySelector(tag), tag).not.toBeNull();
    }
  });

  it("styles no class outside the guide except the window's own", () => {
    expect([...cssClasses].filter((name) => !name.startsWith("yui-")).sort()).toEqual(
      [...classes].sort(),
    );
  });
});

describe("artifactHtmlText", () => {
  it("copies a report as plain text: lines for blocks, tabs for cells, the label for a drawing", () => {
    const { root } = render(
      '<h2>Sleep</h2><p>6.7 hours</p><table><tr><td>Mon</td><td>5 km</td></tr></table><svg aria-label="trend"><text>x</text></svg>',
    );
    expect(artifactHtmlText(root)).toBe("Sleep\n6.7 hours\nMon\t5 km\ntrend");
  });

  it("adds a space only between adjacent inline elements with no text node between", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<p><em>a</em><code>b</code><span>c</span><button>d</button></p>" +
      "<p><strong>Note</strong>: x</p>" +
      "<p><strong>a</strong>b<span>c</span></p>";
    expect(artifactHtmlText(root)).toBe("a b c d\nNote: x\nabc");
  });

  it("copies an svg's text elements when it has no label or a blank one", () => {
    const unlabeled = render('<svg viewBox="0 0 10 10"><text>Q1</text><text>Q2</text></svg>');
    expect(artifactHtmlText(unlabeled.root)).toBe("Q1 Q2");
    const blank = render('<svg aria-label="  "><text>Q1</text><text>Q2</text></svg>');
    expect(artifactHtmlText(blank.root)).toBe("Q1 Q2");
  });

  it("puts no spaces around the tab between table cells", () => {
    const { root } = render(
      "<table>\n  <tr>\n    <td>Mon</td>\n    <td>5 km</td>\n  </tr>\n</table>",
    );
    expect(artifactHtmlText(root)).toBe("Mon\t5 km");
  });

  it("keeps <pre> text verbatim, including blank lines and repeated spaces", () => {
    const { root } = render("<p>Before</p><pre>  a  b\n\n    c</pre><p>After</p>");
    expect(artifactHtmlText(root)).toBe("Before\n  a  b\n\n    c\nAfter");
  });

  it("copies a <br> inside <pre> as a line break and drops the newline that ends the block", () => {
    const { root } = render("<pre>one<br>two\n</pre><p>After</p>");
    expect(artifactHtmlText(root)).toBe("one\ntwo\nAfter");
  });

  it("draws nothing for content the parser reads as a frameset page", () => {
    const { fragment, empty } = sanitizeArtifactHtml("<frameset></frameset>", []);
    expect(fragment.childNodes).toHaveLength(0);
    expect(empty).toBe(true);
  });
});
