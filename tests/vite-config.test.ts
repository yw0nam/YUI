import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("the dev server", () => {
  let server: ViteDevServer;
  let origin = "";

  beforeAll(async () => {
    server = await createServer({
      configFile: resolve("vite.config.ts"),
      logLevel: "silent",
      server: { port: 0, strictPort: false },
      // Closing the server waits for a running dependency scan of the whole app; none starts here.
      optimizeDeps: { noDiscovery: true },
    });
    await server.listen();
    origin = `http://127.0.0.1:${(server.httpServer?.address() as AddressInfo).port}`;
  }, 30_000);
  afterAll(() => server.close());

  it.each([
    ["/index.html", "main.ts"],
    ["/settings.html", "settings-main.ts"],
    ["/message.html", "message-main.ts"],
    ["/ask.html", "ask-main.ts"],
    ["/artifact.html", "artifact-main.ts"],
    ["/unified.html", "unified-main.ts"],
    ["/devtools.html", "devtools-main.ts"],
    ["/threads.html", "threads-main.ts"],
    ["/character-menu.html", "character-menu-main.ts"],
  ])("serves %s with its window's script", async (page, entry) => {
    const html = await (await fetch(origin + page)).text();
    const srcs = [...html.matchAll(/<script[^>]* src="([^"]+)"/g)].map((m) => m[1]);
    const src = srcs.find((s) => s.split("/").at(-1) === entry);
    expect(src, `scripts of ${page}: ${srcs}`).toBeDefined();

    const script = await fetch(new URL(src as string, origin + page));
    expect(script.headers.get("content-type")).toBe("text/javascript");
  });

  it("serves the public assets at the top level", async () => {
    const icon = await fetch(`${origin}/favicon.png`);
    expect(icon.headers.get("content-type")).toBe("image/png");
  });
});
