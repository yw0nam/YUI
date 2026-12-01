/** tauri-env.test.ts — the client names the operating system it runs on. */

import { afterEach, expect, it, vi } from "vitest";
import * as env from "./tauri-env";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ["MacIntel", "macos"],
  ["Win32", "windows"],
  ["Linux x86_64", "other"],
] as const)("names %s as %s", (platform, os) => {
  vi.stubGlobal("navigator", { platform });

  expect(env.currentOs?.()).toBe(os);
});
