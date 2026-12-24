import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";

/** The built pages whose stylesheets hold a rule matching `rule`. */
async function pagesStyledBy(rule: RegExp): Promise<string[]> {
  const configFile = fileURLToPath(new URL("../../vite.config.ts", import.meta.url));
  const built = await build({ configFile, logLevel: "silent", build: { write: false } });
  const assets = (built as Rollup.RollupOutput).output.filter((file) => file.type === "asset");
  const text = new Map(assets.map((asset) => [asset.fileName, String(asset.source)]));
  return [...text.keys()]
    .filter((page) => page.endsWith(".html"))
    .filter((page) =>
      [...text.get(page)!.matchAll(/href="\/([^"]+\.css)"/g)].some(([, css]) =>
        rule.test(text.get(css!)!),
      ),
    )
    .sort();
}

describe("the built settings page", () => {
  it("is the only page the settings window's ground is painted on", async () => {
    expect(await pagesStyledBy(/html\[data-theme\] body\s*\{\s*background/)).toEqual([
      "settings.html",
    ]);
  }, 60_000);
});
