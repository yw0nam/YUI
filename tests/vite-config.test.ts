import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { resolveConfig } from "vite";
import { describe, expect, it } from "vitest";

describe("Window pages", () => {
  const pagesIn = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".html"));

  it("sit beside their entry files, and each one is served at its bare name and built", async () => {
    const config = await resolveConfig({ configFile: resolve("vite.config.ts") }, "build");
    const pages = pagesIn("src/windows").map((name) => resolve(config.root, name));

    expect(pagesIn(".")).toEqual([]);
    expect(resolve(config.root)).toBe(resolve("src/windows"));
    expect(Object.values(config.build.rollupOptions.input ?? {}).sort()).toEqual(pages.sort());
  });

  it("keep the repository's public assets, env files and build output", async () => {
    const config = await resolveConfig({ configFile: resolve("vite.config.ts") }, "build");

    expect(resolve(config.publicDir)).toBe(resolve("public"));
    expect(resolve(String(config.envDir))).toBe(resolve("."));
    expect(resolve(config.root, config.build.outDir)).toBe(resolve("dist"));
    expect(config.build.emptyOutDir).toBe(true);
  });
});
