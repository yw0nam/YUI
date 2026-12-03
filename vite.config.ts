/** Dev port YUI_DEV_PORT|1420, strictPort, host 127.0.0.1, backend proxy plugin. */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { backendProxy } from "./scripts/dev-backend-proxy.mjs";
import { resolveVitePort } from "./scripts/dev-port.mjs";

// Dev static serving: /vrms/* → resources/vrms/, /configs/* → configs/.
// Exposes VRM assets (resources/vrms, gitignored) and runtime config at clean URLs without a publicDir.
// prod (Tauri) serves via bundle.resources + the asset protocol — src/config/asset-url.ts resolves the same logical paths.
const MIME: Record<string, string> = {
  ".vrm": "application/octet-stream",
  ".vrma": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".onnx": "application/octet-stream",
  ".wasm": "application/wasm",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

function serveDir(prefix: string, dir: string): Plugin {
  const root = resolve(process.cwd(), dir);
  return {
    name: `yui-serve:${prefix}`,
    configureServer(server) {
      // connect strips the prefix and passes req.url (e.g. /vrms/x.vrm → /x.vrm).
      server.middlewares.use(prefix, (req, res) => {
        const rel = decodeURIComponent((req.url ?? "/").split("?")[0]);
        const file = normalize(resolve(root, `.${rel}`));
        // Block path traversal + real files only. A prefix is an asset namespace, not a route, so a
        // miss is 404 — falling through would hand back index.html with a 200 and the caller would
        // parse HTML as a VRM/audio/JSON payload.
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
  };
}

// Dev port is YUI_DEV_PORT (when set) else 1420, with strictPort failing fast on conflict —
// the launcher (scripts/*.mjs) picks a free port and syncs it with tauri.conf.json devUrl.
// clearScreen: false → keeps tauri CLI logs from being hidden by vite logs.
const __dirname = fileURLToPath(new URL(".", import.meta.url));

// The app's version, which names the setup skills' tag.
const APP_VERSION_DEFINE = {
  __APP_VERSION__: JSON.stringify(
    JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")).version,
  ),
};

export default defineConfig(() => ({
  clearScreen: false,
  define: APP_VERSION_DEFINE,
  server: {
    port: resolveVitePort(),
    strictPort: true,
    host: "127.0.0.1",
    watch: {
      // Rust rebuilds replace locked DLLs under target/ on Windows; Tauri writes schemas under gen/; worktrees live in .worktrees/.
      ignored: ["**/src-tauri/target/**", "**/src-tauri/gen/**", "**/.worktrees/**"],
    },
  },
  plugins: [
    react(),
    // Spike #2272 only: YUI_REACT_COMPILER=1 turns the compiler on, so one branch builds both ways.
    ...(process.env.YUI_REACT_COMPILER === "1"
      ? [babel({ presets: [reactCompilerPreset()] })]
      : []),
    backendProxy(),
    serveDir("/vrms", "resources/vrms"),
    serveDir("/configs", "configs"),
    serveDir("/vad", "public/vad"),
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        settings: resolve(__dirname, "settings.html"),
        message: resolve(__dirname, "message.html"),
        unified: resolve(__dirname, "unified.html"),
        devtools: resolve(__dirname, "devtools.html"),
        threads: resolve(__dirname, "threads.html"),
        "character-menu": resolve(__dirname, "character-menu.html"),
      },
    },
  },
}));
