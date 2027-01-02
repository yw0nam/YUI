/** Guards single-owner badge alignment and speaker truncation rules in asset-list.css. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const readAssetListCss = (): string => readFileSync(resolve(__dirname, "asset-list.css"), "utf-8");

/** Collects declarations from every top-level rule whose selector list includes `selector`. */
function extractAllDecls(css: string, selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const bodies: string[] = [];
  for (const m of stripped.matchAll(/(?:^|\n)([^{}@]+?)\s*\{([^}]*)\}/g)) {
    const parts = m[1].split(",").map((s) => s.trim());
    if (parts.includes(selector)) bodies.push(m[2]);
  }
  return bodies.join("\n");
}

describe("asset-list.css — single-owner badge and speaker truncation rules", () => {
  it("owns monitor/VRM badge alignment and speaker ellipsis declarations", () => {
    const css = readAssetListCss();
    expect(extractAllDecls(css, ".yui-mon__badge")).toMatch(/margin-left:\s*auto/);
    expect(extractAllDecls(css, ".yui-vrm__badge")).toMatch(/margin-left:\s*auto/);
    expect(extractAllDecls(css, ".yui-spk__body")).toMatch(/overflow:\s*hidden/);
    const spkName = extractAllDecls(css, ".yui-spk__name");
    expect(spkName).toMatch(/overflow:\s*hidden/);
    expect(spkName).toMatch(/text-overflow:\s*ellipsis/);
    expect(spkName).toMatch(/white-space:\s*nowrap/);
    expect(extractAllDecls(css, ".yui-spk__badge")).toMatch(/flex:\s*0 0 auto/);
  });
});
