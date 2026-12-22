import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveConfig } from "vite";
import { describe, expect, it } from "vitest";
import viteConfig from "../vite.config";

describe("Vite development configuration", () => {
  it("does not watch Rust build output or Tauri's gen folder", async () => {
    const config =
      typeof viteConfig === "function"
        ? await viteConfig({ command: "serve", mode: "development" })
        : viteConfig;

    const ignored = config.server?.watch?.ignored;

    expect(ignored).toEqual(expect.arrayContaining(["**/target/**", "**/src-tauri/gen/**"]));
  });
});

describe("Window pages", () => {
  const pagesIn = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".html"));

  it("sit beside their entry files, and each one is served at its bare name and built", async () => {
    const config = await resolveConfig({ configFile: resolve("vite.config.ts") }, "build");
    const pages = pagesIn("src/windows").map((name) => join(config.root, name));

    expect(pagesIn(".")).toEqual([]);
    expect(config.root).toBe(resolve("src/windows"));
    expect(Object.values(config.build.rollupOptions.input ?? {}).sort()).toEqual(pages.sort());
  });

  it("keep the repository's public assets, env files and build output", async () => {
    const config = await resolveConfig({ configFile: resolve("vite.config.ts") }, "build");

    expect(config.publicDir).toBe(resolve("public"));
    expect(config.envDir).toBe(resolve("."));
    expect(resolve(config.root, config.build.outDir)).toBe(resolve("dist"));
  });
});
