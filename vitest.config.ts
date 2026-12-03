import { transformSync } from "@babel/core";
import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig, type Plugin } from "vitest/config";

// unit: node by default; DOM tests opt in per file with // @vitest-environment jsdom.
// vrt: screenshot tests (*.vrt.test.ts) in real WebKit; `pnpm test:vrt`.
// A fixed app version, so a test's expected skill URL is a literal.
const APP_VERSION_DEFINE = { __APP_VERSION__: JSON.stringify("9.9.9") };

// Spike #2272 only: the same flag as vite.config.ts, so `pnpm vitest` sees the compiler too.
// plugin-react's reactCompilerPreset only applies to the client environment, and vitest's unit
// project runs as ssr, so the preset never reaches a test import. Babel here instead.
const REACT_COMPILER = process.env.YUI_REACT_COMPILER === "1";
// The preset's own filter (src/reactCompilerPreset.ts in @vitejs/plugin-react), so the test
// transform compiles the same files the build does.
const COMPILER_CODE_FILTER = /forwardRef|memo|\b(?:[A-Z]|use[A-Z0-9])/;

function reactCompiler(): Plugin {
  return {
    name: "spike-2272-react-compiler",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0]!;
      if (!/\/src\/.*\.(?:ts|tsx)$/.test(file) || /\.test\.tsx?$/.test(file)) return null;
      if (!COMPILER_CODE_FILTER.test(code)) return null;
      const result = transformSync(code, {
        filename: file,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        parserOpts: { plugins: ["jsx", "typescript"], sourceType: "module" },
        plugins: [["babel-plugin-react-compiler", { panicThreshold: "none" }]],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

export default defineConfig({
  test: {
    projects: [
      {
        define: APP_VERSION_DEFINE,
        plugins: [...(REACT_COMPILER ? [reactCompiler()] : [])],
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.ts", "docs/landing/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "src/**/*.vrt.test.ts"],
          mockReset: true,
        },
      },
      {
        define: APP_VERSION_DEFINE,
        test: {
          name: "vrt",
          include: ["src/**/*.vrt.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "webkit" }],
            expect: {
              toMatchScreenshot: { comparatorOptions: { allowedMismatchedPixelRatio: 0.01 } },
            },
          },
        },
      },
    ],
  },
});
